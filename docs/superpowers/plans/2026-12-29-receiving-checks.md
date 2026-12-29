# Goods Received and Cumulative Billing Checks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Flag invoices that bill more than was received, or take a purchase order past its value.

**Architecture:** Two new tables hold goods receipts. The API adds received and approved totals to
the purchase order reference; the pure `verify` function in `core` compares them. An approval
re-checks the other open invoices on the same purchase order.

**Tech Stack:** TypeScript, Drizzle, PGlite / PostgreSQL, Express 5, React 19, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-29-receiving-checks-design.md`

## Global Constraints

- Branch `phase4-receiving`. No merge or push without the user's consent.
- UI text, comments, docs and commit messages in English. MYR only.
- Amounts are integer sen, quantities integer thousandths; no floating point.
- `verify` stays a pure function. No new dependencies.
- Do not read `.env`. Samples use made-up data.
- Stop `pnpm dev` and `pnpm n8n` before the full `pnpm test`.

## Review Focus

- A manager has invoice B open while A on the same PO is approved: approving B must be refused,
  never approved on the old result (Task 3).
- An approved line not matched to a PO line counts towards the amount, not a quantity (Task 2).
- Pending, rejected and discarded invoices count towards neither total (Task 2).
- Receipts and approved invoices of another PO never count (Task 2).
- A re-check never touches `approved`, `rejected`, `discarded`, `received` or `extracting` rows (Task 3).

---

### Task 1: Goods receipt tables and seed data

**Files:** Modify `packages/db/src/schema.ts`, `seed-data.ts`, `seed.ts`, `seed.test.ts`; create the
next file in `packages/db/migrations/` with `pnpm --filter @ips/db generate`.

**Interfaces:**
- Produces: `goodsReceipts { id, receiptNo, poId, receivedDate }`,
  `goodsReceiptLines { id, receiptId, poLineId, quantityMilli }`, exported by `@ips/db`, with the
  constraints in SDD 2.1.
- Each seed purchase order gains
  `receipts: { receiptNo, receivedDate, lines: { itemCode, quantityMilli }[] }[]`.

Seed values: PO-2026-0001 `GR-2026-0001` (PAP-A4 100_000, TON-BK 10_000); PO-2026-0002
`GR-2026-0002` (MON-24 3000); PO-2026-0003 none. `receivedDate` `2026-04-01`.

- [ ] Add to the "seeding twice" test: 2 rows in `goodsReceipts`, 3 in `goodsReceiptLines`. Run
      `pnpm vitest run packages/db`; expected FAIL.
- [ ] Add the tables, generate the migration, add the seed data. Upsert by `receiptNo` and by
      `(receiptId, poLineId)`, like the rest of `seed`.
- [ ] Run `pnpm vitest run packages/db`; expected PASS.
- [ ] Commit `feat(db): goods receipts`.

### Task 2: The two checks

**Files:** Modify `packages/core/src/types.ts`, `verify.ts`, `verify.test.ts`;
`apps/api/src/services/verify-invoice.ts`, `verify-invoice.test.ts`.

**Interfaces:**
- `PoLine` gains `receivedMilli: number; approvedMilli: number`.
- `Reference['po']` gains `subtotalSen: number; approvedSen: number`.
- `AnomalyCode` gains `'QTY_EXCEEDS_RECEIVED' | 'PO_OVERBILLED'`; `CheckName` gains
  `'received' | 'poBalance'`.
- `loadPo(tx, poNumber)` keeps returning the order without totals (its other callers need only
  that). New `withTotals(tx, po, invoiceId): Promise<Reference['po']>` adds them, leaving out
  `invoiceId`. SQL sums of `bigint` come back as strings: convert with `Number`.

Rules are the table and "Could not check" list in the spec. Quantity anomaly: per PO line,
`expected` = received, `actual` = approved + this invoice, `lineNo` = the first line on that PO line.
Amount anomaly: `lineNo` null, `expected` = `subtotalSen`, `actual` = `approvedSen` + line amounts.

- [ ] In `verify.test.ts`, give `goodRef` receipts equal to the order, nothing approved, and
      `subtotalSen` 305_000; add `received` and `poBalance` to the clean checks. Add tests:

```ts
// received: exactly equal passes; one over fails
ref: paper receivedMilli 99_000 → { code: 'QTY_EXCEEDS_RECEIVED', lineNo: 1, expected: '99000',
  actual: '100000', diffValue: 1000, diffUnit: 'qty_milli' }
ref: paper approvedMilli 1 → actual '100001'
ref: receivedMilli 0 on both lines → two anomalies
two invoice lines of 60_000 paper, received 100_000 → one anomaly, actual '120000'
// poBalance
ref: approvedSen 1 → { code: 'PO_OVERBILLED', lineNo: null, expected: '305000', actual: '305001',
  diffValue: 1, diffUnit: 'sen' }
// could not check
no po → received, poBalance not_checkable
unmatched line → received not_checkable
currency 'USD' → poBalance not_checkable, no PO_OVERBILLED
lineTotalSen null → poBalance not_checkable
```

- [ ] In `verify-invoice.test.ts`, add (approving by updating status with `insertDeciders`):
      a second PO-2026-0001 invoice after the first is approved has both anomalies; a pending,
      rejected or discarded first invoice gives neither; an approved invoice on another PO gives
      neither; a second receipt for the same line adds up; an approved line with `po_line_id` null
      counts in the amount only; an invoice re-checked does not count itself.
- [ ] Run `pnpm vitest run packages/core apps/api/src/services/verify-invoice.test.ts`; expected FAIL.
- [ ] Implement.
- [ ] Run `pnpm test`; expected PASS. Existing tests that raise a price or quantity on PO-2026-0001,
      or approve a second invoice on it, now also see the new anomalies: update their expected lists
      or give a reason, without weakening what each test proves.
- [ ] Commit `feat: check goods received and purchase order balance`.

### Task 3: Re-check after an approval

**Files:** Modify `apps/api/src/services/locks.ts`, `workflow.ts`, `verify-invoice.ts`,
`approve.ts`, `workflow.test.ts`, `workflow.concurrency.test.ts`.

**Interfaces:**
- `lockInvoices` options gain `openOnPo?: number | null`: also returns, in the same ordered
  `FOR UPDATE` query, invoices with that `po_id` in `ready`, `needs_review` or `pending_approval`.
- `verifyAndStore` options gain `samePo?: boolean`; `lockForAction` gains the same flag.
- `approve` passes it to `lockForAction` (so every row lock is taken in one id-ordered statement)
  and to the `verifyAndStore` after the status change.

- [ ] In `workflow.test.ts` add: two submitted invoices with different numbers on PO-2026-0001;
      approve the first. Then the second is still `pending_approval`, has both anomalies and a higher
      version; approving it with the version and hash from before rejects with code
      `version_conflict`. A `ready` third invoice becomes `needs_review` with a `rechecked` audit
      entry. An `extracting` one and an earlier `rejected` one are unchanged.
- [ ] In `workflow.concurrency.test.ts` add: 20 rounds, fresh database, two submitted invoices with
      different numbers approved at once: exactly one ends `approved`. Give every existing `approve`
      call in this file a reason.
- [ ] Run `pnpm vitest run apps/api/src/services/workflow`; expected FAIL (second is unchanged).
- [ ] Implement.
- [ ] Run `pnpm test`; expected PASS.
- [ ] Commit `feat(api): re-check the purchase order's invoices after an approval`.

### Task 4: Review screen wording

**Files:** Modify `apps/web/src/labels.ts`, `review/problems.ts`, `review/problems.test.ts`,
`review/Summary.tsx`.

| Code | Title | Headings | Difference |
|---|---|---|---|
| `QTY_EXCEEDS_RECEIVED` | More billed than received | Received / Billed in total | `<qty> more than received` |
| `PO_OVERBILLED` | Purchase order over-billed | Purchase order / Billed in total | `<money> over the purchase order` |

Check names, in both `CHECK` and `PASSED`: `received` "Goods received", `poBalance` "Purchase order
balance". `Summary.tsx` marks a line's quantity for `QTY_EXCEEDS_RECEIVED` as for `QTY_MISMATCH`.

- [ ] Add a `problemCard` test for each code asserting title, note and both sides. Run
      `pnpm vitest run apps/web`; expected FAIL.
- [ ] Implement. Run `pnpm vitest run apps/web`; expected PASS.
- [ ] Commit `feat(web): goods received and over-billing problems`.

### Task 5: Sample, documents, check in the browser

**Files:** Modify `scripts/make-sample-invoices.ts`, `README.md`, `docs/SDD.md`.

- [ ] Add `6-not-received.pdf`: Bright Tech Trading, `INV-B-2001`, `PO-2026-0002`, MON-24
      "24-inch Monitor", 5 at RM 520.00, SST 6% RM 156.00, total RM 2,756.00, account
      `8800 1122 3344`.
- [ ] README: add the file (expected: More billed than received); add "Purchase order over-billed"
      to the overcharge row; say that after pulling new code `pnpm seed` is run after
      `pnpm db:migrate`; note that approving `1-clean.pdf` flags the other PO-2026-0001 samples.
- [ ] SDD 6.2: no receipt counts as 0; the re-check after approval.
- [ ] Run `pnpm samples`, then `pnpm typecheck`, `pnpm lint`, `pnpm test`,
      `pnpm --filter @ips/web build`; all exit 0.
- [ ] In a demo instance with fake data, upload samples 1, 2 and 6 and approve sample 1: the two
      new problems read as above and sample 2 is re-flagged.
- [ ] Commit `docs: goods received checks and sample`.
