import { createHash } from 'node:crypto';
import { invoices, type Db } from '@ips/db';
import { inspectPdf, type RejectReason } from '../pdf/inspect.js';
import type { FileStorage } from '../storage/local.js';
import { writeAudit } from './audit.js';

export type IngestResult = { ok: true; id: number } | { ok: false; reason: RejectReason };

export async function ingest(
  deps: { db: Db; storage: FileStorage },
  file: { bytes: Uint8Array; filename: string },
  uploadedBy: number | null = null,
): Promise<IngestResult> {
  const inspection = await inspectPdf(file.bytes);
  if (!inspection.ok) return inspection;

  const sha256 = createHash('sha256').update(file.bytes).digest('hex');
  const fileKey = `pdf/${sha256}.pdf`;
  // Stored first: if the insert fails, only an unreferenced file is left behind.
  await deps.storage.put(fileKey, file.bytes);
  const id = await deps.db.transaction(async (tx) => {
    const [row] = await tx
      .insert(invoices)
      .values({
        status: 'received',
        source: 'web',
        originalFilename: file.filename.slice(0, 255),
        fileKey,
        fileSha256: sha256,
        fileSize: file.bytes.length,
        uploadedBy,
      })
      .returning({ id: invoices.id });
    await writeAudit(tx, { invoiceId: row!.id, actorId: uploadedBy, action: 'upload', after: { status: 'received' } });
    return row!.id;
  });
  return { ok: true, id };
}
