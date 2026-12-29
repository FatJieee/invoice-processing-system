# Goods received and cumulative billing checks: design

Phase 4, part 1. Implements PRD F3 criteria 15 and 16 and SDD 6.2. Statistics and CSV export,
evaluation and deployment are separate parts, designed later.

## Intent

Stop paying for goods that have not arrived, and stop a purchase order being billed beyond its
value across several invoices.

## Scope

**In:** goods receipt data, two new anomalies and checks, re-checking after an approval, seed and
sample data, the labels on the review screen.

**Out:** screens to record receipts, reading delivery orders, showing a purchase order's running
balance.

## Rules

| Anomaly | Reported when | Expected / actual | Unit |
|---|---|---|---|
| `QTY_EXCEEDS_RECEIVED` | approved quantity + this invoice's quantity for a PO line > quantity received for that line | received / cumulative invoiced | quantity |
| `PO_OVERBILLED` | approved line amounts + this invoice's line amounts (before tax) > the PO's `subtotal_sen` | PO amount / cumulative billed | sen |

- **No receipt means nothing was received** (quantity 0), so the invoice is flagged.
- Several receipts for one line are added up. Several lines of one invoice for the same PO line
  are added up.
- Only `approved` invoices count towards the total, plus the invoice being checked.
- Quantities count by the PO line stored on each approved invoice line. Amounts count every line of
  every approved invoice on that PO, matched to a PO line or not.
- Both are anomalies, not submission blockers: a manager may approve with a reason.

**Could not check** (not a pass):

| Check | When |
|---|---|
| `received` | no PO, no lines, an unmatched line, or a missing quantity |
| `poBalance` | no PO, no lines, a missing line amount, or a currency other than MYR |

A failure found on one line stays a failure even if another line cannot be checked.
`QTY_MISMATCH` (above the ordered quantity) is unchanged and can appear together with
`QTY_EXCEEDS_RECEIVED`.

## Re-checking after an approval

Approaches considered:

| Approach | Trade-off |
|---|---|
| **Re-check the other open invoices on the same PO right after an approval (chosen)** | The list is always current. Someone editing one of those invoices gets a version conflict |
| Re-check only when each is submitted or approved | Less change, but an over-billed invoice looks clean until then |

- "Open" means `ready`, `needs_review` or `pending_approval`. Invoices still `received` or
  `extracting` are checked when extraction finishes; final ones never change.
- A `pending_approval` invoice stays pending and shows the new result.
- The existing rules apply: the version moves only if the result changed, a `rechecked` audit entry
  is written when the status changes, and no notification is sent.
- Only an approval changes the totals, so reject, withdraw and discard need nothing new.
- It runs inside the approval transaction, under the lock order already used
  (purchase orders, identities, invoice rows).

## Parts

- **Database:** `goods_receipts` and `goods_receipt_lines` as in SDD 2.1, with a migration.
- **core:** each PO line in the reference gains `receivedMilli` and `approvedMilli`; the PO gains
  `subtotalSen` and `approvedSen`. `verify` stays a pure function and gains the checks `received`
  and `poBalance`.
- **api:** loads those totals, leaving out the invoice being checked, and re-checks the PO's open
  invoices on approval.
- **web:** titles, comparison headings and difference wording for the two anomalies, and names for
  the two checks. UI text in English.
- **Docs:** SDD 6.2 records the "no receipt" rule and the re-check.

## Seed and sample data

| PO | Ordered | Received | Shows |
|---|---|---|---|
| PO-2026-0001 | 100 paper, 10 toner | all | a clean invoice stays clean |
| PO-2026-0002 | 5 monitors | 3 | partly received |
| PO-2026-0003 | 3 services | none | no receipt |

- Seeding again creates no duplicates.
- `pnpm samples` adds an invoice for 5 monitors (more than received). Uploading a second PO-2026-0001
  invoice after approving the first shows over-billing. The existing overcharge sample will also be
  flagged `PO_OVERBILLED`, correctly.

## Existing data

Invoices already approved count towards the totals. Open invoices have no result for the new
checks until they are next checked; approving one re-checks it, so the manager is shown the new
result before anything is approved.

## Tests

- core: for each new anomaly, a reported and a not-reported case (including exactly equal), and the
  "could not check" cases.
- api: two invoices on one PO, approve one, the other is re-flagged; two receipts add up; an invoice
  does not count itself.
- Concurrency (CI, PostgreSQL): two invoices on one PO approved at once, only one passes unchanged
  (SDD 11, case 4).

## Left to the implementer

File layout, query shape and the exact wording on the review screen.
