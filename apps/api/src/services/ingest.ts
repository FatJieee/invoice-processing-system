import { createHash } from 'node:crypto';
import { invoices, type Db } from '@ips/db';
import { eq } from 'drizzle-orm';
import { inspectPdf, type RejectReason } from '../pdf/inspect.js';
import type { FileStorage } from '../storage/local.js';
import { writeAudit } from './audit.js';

export type IngestResult = { ok: true; id: number; created: boolean } | { ok: false; reason: RejectReason };

/** Where a file came from. An email attachment has a key, so that delivering it again adds nothing. */
export type Origin = { source: 'web'; uploadedBy: number | null } | { source: 'email'; sourceKey: string };

export async function ingest(
  deps: { db: Db; storage: FileStorage },
  file: { bytes: Uint8Array; filename: string },
  origin: Origin = { source: 'web', uploadedBy: null },
): Promise<IngestResult> {
  const inspection = await inspectPdf(file.bytes);
  if (!inspection.ok) return inspection;

  const sha256 = createHash('sha256').update(file.bytes).digest('hex');
  const fileKey = `pdf/${sha256}.pdf`;
  // Stored first: if the insert fails, only an unreferenced file is left behind.
  await deps.storage.put(fileKey, file.bytes);
  const uploadedBy = origin.source === 'web' ? origin.uploadedBy : null;
  const sourceKey = origin.source === 'email' ? origin.sourceKey : null;
  const saved = await deps.db.transaction(async (tx) => {
    const [row] = await tx
      .insert(invoices)
      .values({
        status: 'received',
        source: origin.source,
        sourceKey,
        originalFilename: file.filename.slice(0, 255),
        fileKey,
        fileSha256: sha256,
        fileSize: file.bytes.length,
        uploadedBy,
      })
      // The unique index settles deliveries that arrive together; there is no check beforehand.
      .onConflictDoNothing({ target: invoices.sourceKey })
      .returning({ id: invoices.id });
    if (!row) {
      const [existing] = await tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.sourceKey, sourceKey!));
      return { id: existing!.id, created: false };
    }
    const action = origin.source === 'email' ? 'receive_email' : 'upload';
    await writeAudit(tx, { invoiceId: row.id, actorId: uploadedBy, action, after: { status: 'received' } });
    return { id: row.id, created: true };
  });
  return { ok: true, ...saved };
}
