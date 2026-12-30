# SDD: Invoice Processing & Approval System

| Item | Value |
|---|---|
| Version | 0.2 (confirmed) |
| Date | 2026-12-24 |
| Based on | [PRD.md](PRD.md) 0.3 |

## 1. Architecture

```
Gmail ──(polling)── n8n (local) ──Bearer──┐
                                          ▼
Browser (React) ──session cookie──>  Express 5, single process
                                     ├─ API and frontend static files (same origin)
                                     ├─ extraction worker
                                     └─ notification worker
                                          │
                  PostgreSQL / PGlite ────┼─ PDF storage (local directory / database)
                                          ├─ LLM API
                                          └─ Telegram
```

The workers run in the same process as the API. All task state lives in the database, so restarting the process loses no tasks.

```
apps/api          routes, authentication, workers
apps/web          React
packages/core     verification rules, amount and date parsing, state machine (pure functions, no I/O)
packages/db       Drizzle schema, migrations, seed
packages/shared   schemas and types for the API and extraction results
n8n/              exported workflow (no credentials)
eval/             invoice generation and evaluation scripts
```

### 1.1 Main trade-offs

| Question | Choice | Options not chosen, and why |
|---|---|---|
| Background tasks | The invoice table itself is the queue | Processing inside the request: lost on restart, slow uploads. Redis or a queue library: one more dependency, not usable with local PGlite |
| Concurrency control | Version number + row locks + unique indexes, READ COMMITTED isolation | SERIALIZABLE everywhere: retries needed in every place, conflict causes hard to explain |
| LLM input | PDF text extracted by the backend (rows and columns rebuilt from coordinates) | Sending page images to the model: possibly better layout understanding, but costs more and amounts to OCR |
| Web sign-in | Server-side sessions | JWT: sign-out and invalidation are more troublesome |

## 2. Data model

Conventions: primary keys are auto-increment `bigint`; times are `timestamptz` (stored in UTC, shown in Malaysia time); amount columns end in `_sen`, quantity columns end in `_milli` (thousandths of a unit), both `bigint`.

### 2.1 Reference data

| Table | Main columns | Constraints and indexes |
|---|---|---|
| `users` | email, name, role, password_hash | unique(email); check role ∈ processor, manager |
| `sessions` | token_hash, user_id, expires_at | PK(token_hash); index(user_id) |
| `suppliers` | code, name, name_normalized | unique(code); unique(name_normalized) |
| `supplier_aliases` | supplier_id, alias_normalized | unique(alias_normalized) |
| `supplier_bank_accounts` | supplier_id, account_normalized | unique(supplier_id, account_normalized) |
| `purchase_orders` | po_number, supplier_id, subtotal_sen | unique(po_number); check subtotal_sen > 0 |
| `po_lines` | po_id, line_no, item_code, description, quantity_milli, unit_price_sen | unique(po_id, line_no); unique(po_id, item_code); check > 0 |
| `goods_receipts` | receipt_no, po_id, received_date | unique(receipt_no); index(po_id) |
| `goods_receipt_lines` | receipt_id, po_line_id, quantity_milli | unique(receipt_id, po_line_id); check > 0 |

### 2.2 Invoices

**`invoices`**

| Group | Columns |
|---|---|
| State | status, version, checks (jsonb), checks_hash |
| Origin | source (web/email), source_key, uploaded_by, original_filename, file_key, file_sha256, file_size |
| Extracted values | supplier_name_raw, supplier_id, invoice_number, invoice_number_normalized, po_number, po_id, invoice_date, due_date, currency, tax_sen, total_sen, bank_accounts (text[]), bank_accounts_read (text[], what the PDF showed; edits never change it) |
| Processing | attempt_token, lease_until, extraction_attempts, failure_reason |
| Approval | submitted_by, submission_seq, decided_by, decided_at, decision_reason |

Constraints and indexes:

| Name | Definition | Purpose |
|---|---|---|
| status check | status must be one of the 6 statuses in the PRD | |
| Email idempotency | unique(source_key) (NULL for web uploads) | One invoice per email attachment |
| Unique approval | unique(supplier_id, invoice_number_normalized) **where status = 'approved'** | A number can be approved only once |
| Approval completeness | when status = 'approved', supplier_id, invoice_number_normalized, total_sen, decided_by and submitted_by are all non-null | NULL is not compared for uniqueness, so it must be forbidden |
| No self-approval | when status = 'approved', decided_by ≠ submitted_by and ≠ uploaded_by | Database backstop; "people who edited it" are checked in the transaction |
| Duplicate lookup index | index(supplier_id, invoice_number_normalized) | |
| Queue index | index(status, lease_until) where status in ('received','extracting') | |
| List indexes | index(status, id desc), index(supplier_id), index(invoice_date), index(po_id) | |

| Table | Main columns | Constraints and indexes |
|---|---|---|
| `invoice_lines` | invoice_id, line_no, item_code, description, quantity_milli, unit_price_sen, line_total_sen, po_line_id, po_line_manual | unique(invoice_id, line_no) |
| `invoice_anomalies` | invoice_id, code, line_no, expected, actual, diff_value, diff_unit (sen/qty_milli) | index(invoice_id); index(code). Holds only the current result; history is in the audit log |
| `audit_logs` | invoice_id, actor_id (NULL = system), action, before, after (jsonb), reason, created_at | index(invoice_id, id). Append-only |
| `llm_calls` | invoice_id, purpose, model, input_tokens, output_tokens, cache_tokens, cost_micro_usd, outcome, latency_ms | index(invoice_id); index(created_at) |
| `notifications` | event_key, type, invoice_id (nullable), body, status, attempts, next_attempt_at, sent_at | unique(event_key); index(status, next_attempt_at) |

**The audit log is append-only:** triggers refuse UPDATE, DELETE and TRUNCATE on `audit_logs`; the production application uses its own database role that has only INSERT and SELECT on this table, and migrations use another role.

## 3. Amounts, quantities and dates

- Ringgit is stored and calculated as integer sen; floating point never appears anywhere.
- The LLM returns **strings** exactly as on the invoice (such as `"RM 1,234.50"`, `"2.5"`, `"03/04/2026"`), and `core` parses them. A value that cannot be parsed without loss (such as an amount with more than 2 decimals) is treated as an extraction validation failure.
- Line amount = (quantity_milli × unit_price_sen + 500) ÷ 1000, truncated, computed with `BigInt`, which rounds to the sen.
- A single amount has an upper limit (1 trillion sen), so it stays within the safe integer range when sent to the frontend.
- Dates are parsed from DD/MM/YYYY, DD-MM-YYYY or forms with English month names, and stored as `date`. A date that does not exist is a parse failure.
- LLM cost is stored as integer millionths of a US dollar; unit prices come from configuration.

## 4. Intake

All sources go through the same function:

1. Limit the size to 10 MB; check the `%PDF` header.
2. Parse with `pdfjs-dist` (script execution disabled, with a timeout): reject if encrypted, damaged, over 10 pages or over 100,000 characters of text.
3. Compute SHA-256 and write to storage as `pdf/<sha256>.pdf`. Storage is content-addressed, so writing again is harmless, and a failed database insert only leaves an unreferenced file.
4. Insert the invoice (`received`) and the audit log entry, then wake the worker.

### 4.1 Email idempotency

`source_key = gmail:<messageId>:<sha256>`, with the hash computed by the backend. `INSERT ... ON CONFLICT (source_key) DO NOTHING`; if nothing was inserted, look up and return the existing record. Concurrent requests are settled by the unique index; there is no "check then insert".

| Response | Meaning | n8n action |
|---|---|---|
| 201 / 200 | Created / already exists, same invoice ID | Treat as success |
| 413 / 422 | Permanently rejected; the backend writes a notification (event_key includes the messageId and attachment number) | Treat as handled |
| 401 / 5xx / timeout | Temporary or configuration error | Do not label; retry on the next round |

### 4.2 n8n workflow

Scheduled (every 2 minutes) → Gmail query `has:attachment filename:pdf -label:ips-processed` → POST each PDF attachment to the backend → after all attachments of an email have succeeded or been permanently rejected, apply the `ips-processed` label. Emails without a PDF attachment are labelled too. n8n `2.50.20` is started with `pnpm n8n`, which binds it to `127.0.0.1` and allows the two install scripts it needs.

- A label is used instead of "time of the last query", so emails that arrived while the machine was off are still found afterwards.
- n8n holds no business rules; it is configured only with the backend address and the Bearer key. A dedicated mailbox for receiving invoices is recommended.
- The request timeout is 120 seconds, to cover a cold start of the production service.
- If the Google OAuth app stays in "Testing" status, community reports say the authorization expires after about 7 days ([n8n community discussion](https://community.n8n.io/t/oauth-credentials-that-expire-quietly-google-testing-mode/330669), not verified against official documentation). Verify at the start of phase 3; publish as Production and reconnect if necessary.

## 5. Extraction

### 5.1 Claiming tasks and recovering after restart

The worker scans at startup, after an upload and every 60 seconds, and claims a task with a single conditional update:

- Condition: `status = 'received'`, or `status = 'extracting'` with `lease_until < now()`.
- Writes: `status = 'extracting'`, a new `attempt_token`, `lease_until = now() + 5 minutes`, `extraction_attempts + 1`.
- The lease is renewed before every LLM call; a single call times out after 60 seconds.
- Writing the result back must match `attempt_token`; results from an expired worker are discarded.
- One interruption is rerun automatically; another one sets `needs_review` with the reason "Processing was interrupted".

### 5.2 Flow

1. Extract text page by page. Any page without text → `needs_review` ("No readable text"), and the LLM is not called.
2. Call the `InvoiceExtractor` interface. It has two implementations: the cloud LLM and a fake used in tests.
3. Validate against the schema and parse amounts, quantities and dates.
4. Save the extracted values, run verification, and decide `ready` or `needs_review`.

| Failure type | Handling |
|---|---|
| Schema or parse failure, blank response, truncated output, filtered content | Retry once; a second failure goes to manual handling |
| Network error, timeout, 429, 5xx | Retry 3 times with backoff; then manual handling |

The SDK's own retries are turned off (`maxRetries = 0`); the application controls them so that every call is recorded in `llm_calls`.

### 5.3 Extraction schema

`supplierName`, `invoiceNumber`, `poNumber`, `invoiceDate`, `dueDate`, `currency`, `taxAmount`, `totalAmount`: string or null.
`bankAccounts`: **every** account that appears on the invoice (array).
`lines[]`: `itemCode`, `description`, `quantity`, `unitPrice`, `lineTotal`.
`isInvoice`, `containsMultipleInvoices`: booleans, used to route to manual handling.

The schema is defined and checked only inside the application; the model interface does not guarantee that output matches it.

### 5.4 Model configuration (DeepSeek)

- Settings: `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, and unit prices per model. An OpenAI-compatible interface is used; switching to a compatible provider only changes configuration, while an incompatible one needs a new implementation.
- The default model is `deepseek-flash`; the evaluation also runs `deepseek-v4-pro` before the default is decided.
- Output uses `response_format: {"type": "json_object"}`. The official [JSON Output](https://api-docs.deepseek.com/guides/json_mode) page documents only this method, so the prompt must contain the word "json" and an output example, with a large enough `max_tokens`. The same page says blank content is sometimes returned; treat that as a retryable failure.
- Thinking mode is turned off (`thinking: {"type": "disabled"}`; it is on by default) to lower cost and latency; turn it on only if accuracy is not good enough in the evaluation. See [Thinking Mode](https://api-docs.deepseek.com/guides/thinking_mode).
- Prices (per million tokens, US dollars, [official pricing page](https://api-docs.deepseek.com/quick_start/pricing), checked 2026-12-24):

| Model | Input, cache hit | Input, cache miss | Output |
|---|---|---|---|
| `deepseek-flash` (peak) | 0.006 | 0.30 | 1.20 |
| `deepseek-v4-pro` (peak) | 0.044 | 1.32 | 3.96 |

- Off-peak is half of the table above. Peak is Monday to Friday, UTC 01:00–04:00 and 06:00–10:00 (Malaysia time 09:00–12:00 and 14:00–18:00), except Chinese public holidays.
- `llm_calls` picks the unit price by call time and records cache-hit and cache-miss tokens separately. No Chinese holiday calendar is maintained; holidays are charged as peak, so cost can only be overestimated.
- Rough cost estimate (assuming about 3,000 input and 1,500 output tokens per invoice at peak price; not measured): flash about US$0.003 per invoice, v4-pro about US$0.01.

## 6. Verification

A pure function in `core`: it takes the invoice's current values and a snapshot of the reference data, and returns the anomaly list, the submission blockers, and the result of each check (pass / fail / could not check).

**Normalization**

| Field | Rule |
|---|---|
| Supplier name | NFKC, lower case, remove punctuation, collapse spaces; exact match against the name or an alias |
| Invoice number | Trim leading and trailing spaces, lower case |
| Bank account | Remove spaces and hyphens |

**Submission blockers** (separate from anomalies): supplier not matched to a registered record, invoice number / total / lines missing, currency other than MYR, zero or negative values present.
`ready` = no anomalies and no blockers; otherwise `needs_review`.

**Accounts:** any account in `bankAccounts` that is not in the registered list is a BANK_ACCOUNT_MISMATCH.

### 6.1 Duplicate invoices

- Duplicate invoices are saved as usual. Duplicate lookup: same supplier and number, not `rejected` or `discarded`, and (smaller ID or already approved).
- The check and the write are in the same transaction, which first takes `pg_advisory_xact_lock` on (supplier_id, invoice number), so that two invoices extracted at the same time are not both left unflagged.
- When an earlier invoice finishes extraction later, the same transaction re-verifies the invoices with the same number and a larger ID, so that "the later one is flagged".
- The database restricts only **approval** to be unique, not the existence of several.

### 6.2 Cumulative totals (phase 4)

- Quantity: sum approved invoices + this one per po_line, and compare with the total received.
- Amount: line amounts (before tax) of approved invoices + this one, compared with the purchase order's `subtotal_sen`.
- A line with no goods receipt has received 0, so anything billed on it is reported.
- After an approval, the other `ready`, `needs_review` and `pending_approval` invoices on that purchase order are checked again in the same transaction.

## 7. Status and concurrency

| Action | From → to | Who |
|---|---|---|
| Claim extraction | received → extracting | System |
| Extraction finished | extracting → ready / needs_review | System |
| Edit | ready / needs_review → ready / needs_review | Clerk, manager |
| Submit | ready / needs_review → pending_approval | Clerk, manager |
| Withdraw | pending_approval → ready / needs_review | Clerk; a manager only for ones they submitted |
| Approve | pending_approval → approved | A manager who did not upload, edit or submit it |
| Reject | pending_approval → rejected | Manager |
| Discard (reason required) | ready / needs_review → discarded | Clerk, manager |

Every write request carries `version`; the conditional update matches `id`, `version` and the allowed status, and on success sets `version + 1`. Affecting 0 rows returns 409. Each action and its audit log entry are in the same transaction.

### 7.1 Approval transaction

The lock order is always **purchase order → invoice**, to avoid deadlocks:

1. Read the invoice's `po_id` and `SELECT ... FOR UPDATE` that purchase order row.
2. Lock the invoice row `FOR UPDATE`, in the same id-ordered statement as the other open invoices on that purchase order; confirm that `po_id` has not changed, the status is `pending_approval` and `version` matches.
3. Confirm from the audit log that the actor did not upload, edit or submit it.
4. Re-verify. Under READ COMMITTED, queries made after taking the lock see invoices that earlier transactions approved.
5. If the result's `checks_hash` differs from what the manager saw: save the new result and commit, do not approve, and return 409 with the new anomalies.
6. Require a non-empty reason when there are anomalies.
7. Update to `approved`. A unique index conflict returns 409 "This invoice number has already been approved".
8. Re-check the other open invoices on the purchase order (6.2).

| Scenario | How it is guaranteed |
|---|---|
| Two people edit at once | version; the later one gets 409 |
| Two people approve / reject / withdraw at once | Row lock + status condition; only one succeeds |
| Two invoices on the same purchase order approved at once | The purchase order row lock serializes them; the second sees the first |
| Two with the same number approved at once | Partial unique index (works even without a purchase order) |

Invoices with no matched purchase order skip step 1; they do not take part in cumulative totals.

## 8. Notifications

`notifications` rows (an outbox) are written inside the business transaction; the notification worker calls `sendNotification()` afterwards, retries 5 times with backoff on failure and then marks the row `failed`. A failed send does not affect the invoice.

| Event | event_key |
|---|---|
| The first extraction ends in needs_review | `anomaly:<invoiceId>` |
| Submitted for approval | `pending:<invoiceId>:<submission_seq>` |
| Rejected by a manager | `declined:<invoiceId>` |
| Processing failed (including no readable text) | `failed:<invoiceId>` |
| Email attachment rejected | `rejected:<messageId>:<attachment number>` |

The content is built only from the system number, the anomaly codes and `APP_BASE_URL/#/invoices/<id>` (the app uses hash routes), sent as plain text. For a rejected attachment it is the reason and the time received.
`event_key` ensures the same event is queued only once; if the process crashes right after a successful send and before marking it, that message is sent once more.

## 9. Security

### 9.1 Untrusted invoice content and prompt injection

| Measure | Description |
|---|---|
| The model has no permissions | It is given no tools; its output can only be fields in the schema |
| Decisions are made in code | Status, anomalies and approval never read a judgment from the LLM |
| Instructions separated from data | The system instruction states that the invoice text is only data to extract from; the text goes in a separate message block |
| Output is re-validated | Schema, format parsing, length limits |
| Accounts are not left to the model | Code reads them from the PDF text as well; a reported account that is not printed sends the invoice to a person |
| Display and export | React escapes by default, no links are rendered; CSV is protected against formula injection; Telegram carries no invoice text |

**Remaining risk:** a PDF can contain text invisible to the eye, making extracted values differ from what the page shows. Mitigations: extract every account, side-by-side comparison on the review screen, and such samples in the evaluation set. It cannot be fully ruled out. The code finds only accounts of 10 to 17 digits beside words such as "account", "bank" or "pay"; one presented some other way relies on the model and the reviewer.

### 9.2 Identity and access

- **Web users:** passwords are salted and hashed with Node's built-in `scrypt`; a random session token is kept in an HttpOnly, Secure, SameSite=Lax cookie and only its hash is stored in the database; write requests check Origin; failed sign-ins are rate limited by IP, and by account and IP together, so that a stranger cannot lock a user out. Changing a password ends that user's sessions.
- **n8n:** a separate route `/api/ingest` that accepts only `Authorization: Bearer <INGEST_API_KEY>`, compared in constant time. This route does not read cookies, and no other route accepts this key.
- Roles are checked in the backend on every endpoint.
- Secrets are kept only in environment variables; logs record no keys, passwords, session tokens, full invoice text or bank accounts.
- Phase 1 has no sign-in; the service listens only on `127.0.0.1`.

### 9.3 PDF storage and access

- The storage interface has two implementations: a local directory (development) and a database table (hosted, where no disk is kept).
- Files can only be read through `GET /api/invoices/:id/file`, relayed by the backend after checking the session; no public or pre-signed links are issued.
- Response headers: `Content-Type: application/pdf`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, `Content-Security-Policy: frame-ancestors 'none'`.
- Every other response carries a content security policy that allows only the site's own files, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and, over HTTPS, `Strict-Transport-Security`. API responses are `no-store`.
- The frontend renders with PDF.js and does not execute scripts inside the PDF.

### 9.4 Data sent to the LLM

The full invoice text (including bank accounts) is sent to DeepSeek. Its [privacy policy](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html) states that data is stored in China and lists user input as usable for training; the [open platform terms](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html) show no explicit exclusion for API input. Only mock data is used at present. **The provider must be re-evaluated before processing real invoices.**

## 10. API

| Method and path | Description |
|---|---|
| `POST /api/ingest` | n8n intake (Bearer) |
| `POST /api/auth/login`, `/logout`; `GET /api/auth/me` | Sign-in |
| `POST /api/invoices` | Web upload |
| `GET /api/invoices`, `GET /api/invoices/:id` | List, details |
| `GET /api/invoices/:id/file`, `/history` | PDF, audit log |
| `PATCH /api/invoices/:id` | Edit |
| `POST /api/invoices/:id/submit`, `/withdraw`, `/approve`, `/reject` | Approval actions |
| `GET /api/stats`, `GET /api/invoices/export.csv` | Statistics, export |
| `GET /api/suppliers`, `GET /api/purchase-orders/:id` | Lookups for manual assignment |

Error codes: 400 invalid input, 401 not authenticated, 403 not permitted, 404, 409 status or version conflict, 413 too large, 422 file or business rule rejection.

## 11. Testing

| Level | Content | Database |
|---|---|---|
| Unit | Verification rules (positive and negative case per anomaly), amount / date parsing, rounding, state machine, normalization | None |
| Integration | API, permissions, extraction flow (**fake LLM**), recovery (controlling time so leases expire), injection samples, append-only triggers | PGlite locally; PostgreSQL in CI |
| Concurrency | See below | **PostgreSQL in CI only** |

PGlite has a single connection and cannot produce real concurrency, so concurrency tests are skipped locally.

Concurrency cases (several connections, barriers to interleave transactions, each repeated many times):

1. The same email attachment 10 times concurrently → 1 invoice.
2. Two people edit the same version → one success, one conflict.
3. Two managers approve / reject the same invoice at once → one succeeds.
4. Two invoices on the same purchase order approved at once → the second sees the cumulative excess.
5. Two with the same number approved at once → only one `approved`.
6. Two with the same number extracted at once → exactly the later one is flagged.

Tests do not call a real LLM, Telegram or Gmail. CI (GitHub Actions) runs type checking, lint, migrations and all tests from phase 1.

## 12. Evaluation

- A script generates PDFs from at least 5 templates, together with the ground truth (field values and expected anomalies), with a fixed random seed.
- A fixed 30% held-out set is set aside and not read while tuning the prompt.
- Metrics are defined in PRD section 8; the report is summarized separately by tuning / held-out set and by model.
- Run manually with `pnpm eval`; needs a real API key. The generator is in `eval/`, reports in `docs/evaluation/`.

## 13. Deployment

| Part | Plan | Known limits |
|---|---|---|
| Application | Render free web service | Sleeps after 15 minutes without traffic, about 1 minute to wake; local disk is not kept ([Render docs](https://render.com/docs/free)) |
| Database | Neon Free | 1 GB storage per project, 100 CU-hours per month, pauses after 5 idle minutes ([Neon plans](https://neon.com/docs/introduction/plans)) |
| PDF | A table in the same database | Shares the 1 GB; object storage was passed over because it needs a payment method |
| LLM | Pay as you go | Not covered by free tiers; setting a spending limit in the console is recommended |

- Render's free Postgres expires after 30 days, so Neon is used for the database.
- While asleep, pending notifications and tasks stay in the database and continue after waking.
- The steps are in `docs/deployment.md`.
- Deployment runs migrations before starting; production account passwords are passed to the seed through environment variables and are not committed.

## 14. Delivery by phase

| Phase | Parts of this document |
|---|---|
| 1 | 2 (except users, sessions, audit_logs, notifications), 3, 4, 5, 6.1, CI |
| 2 | users, sessions, audit_logs, 7, 9.2, 9.3, review screen and list |
| 3 | 4.1, 4.2, notifications, 8, completed retries |
| 4 | 6.2, statistics and export, 12, 13 |
