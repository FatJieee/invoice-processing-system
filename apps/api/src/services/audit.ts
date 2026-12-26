import { auditLogs, type Db } from '@ips/db';

export type AuditEntry = {
  invoiceId: number;
  /** Null when the system did it. */
  actorId: number | null;
  action: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
};

/** Call inside the transaction that makes the change, so that both happen or neither. */
export async function writeAudit(tx: Db, entry: AuditEntry): Promise<void> {
  await tx.insert(auditLogs).values(entry);
}
