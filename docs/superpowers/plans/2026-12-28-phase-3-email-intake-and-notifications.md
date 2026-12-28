# Phase 3: Email Intake and Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sending an email with a PDF invoice to the intake mailbox creates an invoice, and a Telegram message arrives when something needs a person.

**Architecture:** n8n on the local machine polls Gmail and posts each PDF to `POST /api/ingest` with a Bearer key. Business events write a row to a `notifications` outbox inside their own transaction; a second worker in the same process sends the rows to Telegram and retries failures.

**Tech Stack:** as before. n8n `2.50.20` run with `npx` (no Docker). Telegram is called with Node's `fetch`. No new application dependencies.

**Spec:** [docs/PRD.md](../../PRD.md) F1, F7; [docs/SDD.md](../../SDD.md) 4, 8, 9.2, 11.

## Global Constraints

- TypeScript `~6.0.3`; CI uses Node 22. n8n needs Node 24 or later (its `engines` field), which the local machine has.
- `/api/ingest` accepts only `Authorization: Bearer <INGEST_API_KEY>`, compared in constant time. It reads no cookie; no other route accepts the key.
- A notification holds only the system number, anomaly codes (or a rejection reason and time) and a link. No amounts, supplier names, bank accounts or invoice text.
- Logs record no keys, tokens, passwords or message bodies. The Telegram URL contains the bot token, so neither the URL nor a fetch error object is ever logged.
- The executor does not read `.env`. The user creates every account and enters every key.
- Tests do not call a real LLM, Telegram or Gmail. All documents and commit messages are in English.
- The server still listens on `127.0.0.1` only.

LLM retries (SDD 5.2) were built in phase 1 and are not repeated here.

## Review Focus

1. The same attachment arrives several times at once: one invoice, one history entry. → Task 3
2. One email has a rejected PDF and one that failed temporarily: it stays unlabelled, is retried, and the rejection is notified only once. → Tasks 3, 4
3. `INGEST_API_KEY` is empty: every request is 401 and nothing is stored. → Task 3
4. Telegram is down for hours: invoices keep processing, rows end as `failed`, the token never appears in logs. → Task 2
5. An attachment named `SCAN.PDF` or typed `application/octet-stream` is still delivered. → Task 4

## Decisions made in this plan (not stated in the spec)

- The review link is `APP_BASE_URL/#/invoices/<id>` (the app uses hash routes; SDD 8 is corrected). Default `http://127.0.0.1:5173`. It opens only on this computer until deployment.
- Without `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, rows stay `pending` and are sent once both are set.
- Retry delays: 1 min, 5 min, 15 min, 1 h, 6 h, or Telegram's `retry_after` if longer; after the fifth retry the row is `failed`.
- An emailed invoice has no uploader; its first history entry is `receive_email` by "System".
- No sender allow list: anyone who knows the address can send a PDF, which costs an LLM call. A dedicated mailbox is used; a `from:` term can be added to the n8n search.
- n8n handles at most 20 emails per round.

## File structure

```
packages/db/            schema.ts (notifications), migrations/0004_*
apps/api/src/
  services/notify.ts        event keys, message text, enqueue
  services/send-queue.ts    send what is due, schedule retries
  notify/telegram.ts        the Telegram call
  routes/ingest.ts          Bearer intake
  config.ts, app.ts, server.ts, services/{ingest,extraction,workflow}.ts
  n8n-workflow.test.ts
n8n/email-intake.json
docs/email-intake-setup.md
```

---

### Task 1: Outbox and events

**Files:** Modify `packages/db/src/schema.ts`, `apps/api/src/services/{extraction,workflow}.ts`, `apps/api/src/config.ts`; Create `apps/api/src/services/notify.ts`, migration `0004_*`; Test `apps/api/src/services/notify.test.ts`

**Interfaces:**
- Produces: table `notifications(id, eventKey unique, type, invoiceId nullable, body, status 'pending'|'sent'|'failed', attempts default 0, nextAttemptAt, sentAt, createdAt)`, index `(status, nextAttemptAt)`
- `type NotifyEvent = { type: 'anomaly' | 'failed'; invoiceId: number } | { type: 'pending'; invoiceId: number; submissionSeq: number } | { type: 'rejected'; messageId: string; attachment: number; reason: RejectReason; receivedAt: Date }`
- `enqueue(tx: Db, event: NotifyEvent, baseUrl: string): Promise<void>` (does nothing if the key exists; reads the anomaly codes itself)
- `Config.appBaseUrl`; `ExtractionDeps.appBaseUrl`; `submit(db, id, version, actor, baseUrl)`

- [ ] **Step 1: Failing tests:**
  - extraction with anomalies queues exactly `anomaly:<id>`; a clean one queues nothing
  - `no_text`, `not_invoice`, a second bad output and a second interruption each queue `failed:<id>`, once
  - submit queues `pending:<id>:1`; withdraw and submit again queues `pending:<id>:2`
  - editing an invoice that still has anomalies queues nothing
  - a submit that is refused queues nothing
  - body for an overcharge equals `INV-000001 needs review: PRICE_MISMATCH\nhttp://127.0.0.1:5173/#/invoices/1`, and contains neither the supplier name, the total nor the account
- [ ] **Step 2:** `pnpm vitest run apps/api/src/services/notify`. Expected: FAIL.
- [ ] **Step 3:** Implement; `pnpm --filter @ips/db generate`. Every `enqueue` runs inside the transaction of its event.
- [ ] **Step 4:** `pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: queue notifications for invoice events`.

### Task 2: Sending to Telegram

**Files:** Create `apps/api/src/notify/telegram.ts`, `apps/api/src/services/send-queue.ts`; Modify `config.ts`, `server.ts`, `.env.example`; Test `send-queue.test.ts`, `telegram.test.ts`

**Interfaces:**
- Consumes: the `notifications` table
- `type SendResult = { ok: true } | { ok: false; code: string; retryAfterSec?: number }`
- `telegramSender(config: { token: string; chatId: string }, fetchImpl = fetch): (text: string) => Promise<SendResult>`: `POST https://api.telegram.org/bot<token>/sendMessage` with `{ chat_id, text }`, 10 s timeout, never throws
- `sendDue(db: Db, send, now: Date): Promise<void>`; `server.ts` calls it every 15 s, never overlapping, only when both settings are present
- `Config.telegram: { token: string; chatId: string } | null`

- [ ] **Step 1: Failing tests:**
  - a success marks `sent` with `sentAt`; a second run sends nothing
  - failures set `nextAttemptAt` 1, 5, 15, 60, 360 minutes ahead; the sixth failure sets `failed`
  - `retryAfterSec: 600` on the first failure waits 10 minutes
  - a row not yet due is left alone; one failing row does not stop the next
  - a 429 body `{ ok: false, parameters: { retry_after: 30 } }` gives `retryAfterSec: 30`
  - a rejected fetch whose message contains the token returns a `code` without it, and nothing printed contains it
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(api): send queued notifications to Telegram with retries`.

### Task 3: Email intake endpoint

**Files:** Create `apps/api/src/routes/ingest.ts`; Modify `services/ingest.ts`, `app.ts`, `config.ts`, `server.ts`, `routes/invoices.ts`, `.env.example`, `apps/web/src/labels.ts`; Test `routes/ingest.test.ts`, `services/ingest.concurrency.test.ts`

**Interfaces:**
- Consumes: `enqueue`
- `type Origin = { source: 'web'; uploadedBy: number | null } | { source: 'email'; sourceKey: string }`
- `ingest(deps, file, origin): Promise<{ ok: true; id: number; created: boolean } | { ok: false; reason: RejectReason }>`
- `POST /api/ingest`, multipart: `file`, `messageId`, `attachmentNumber` (integer from 1). `201` new and `200` existing, both `{ id, displayNo }`; `400 bad_request`; `401`; `413`/`422 { code }`
- `Config.ingestKey: string | null`; a key shorter than 32 characters stops the start-up with a message
- `sourceKey = gmail:<messageId>:<sha256>`, inserted with `ON CONFLICT DO NOTHING`

- [ ] **Step 1: Failing tests:**
  - no header, a wrong key, an empty configured key: 401, no row, no stored file
  - a valid session cookie without the key: 401; the key on `GET /api/invoices`: 401
  - a request without `Origin` but with the key succeeds
  - first post 201, second 200 with the same id; one invoice, one `receive_email` entry, extraction kicked once
  - the same file under another `messageId` creates a second invoice, flagged `DUPLICATE_INVOICE`
  - a text file gives 422 `not_pdf` and queues `rejected:<messageId>:1` once even when posted twice
  - concurrency (PostgreSQL only): 10 simultaneous posts give 1 invoice and one id
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Mount the route before `checkOrigin` and `requireSession`; check the key before multer reads the body. History label: "Received by email".
- [ ] **Step 4:** `pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(api): email intake endpoint`.

### Task 4: n8n workflow

**Files:** Create `n8n/email-intake.json`, `apps/api/src/n8n-workflow.test.ts`, `docs/email-intake-setup.md`; Modify `package.json` (`"n8n": "npx --yes n8n@2.50.20"`)

**Interfaces:**
- Consumes: `POST /api/ingest` at `http://127.0.0.1:3000`
- Nodes: Schedule (every 2 minutes) → Gmail Get Many (search `has:attachment filename:pdf -label:ips-processed`, download attachments, limit 20) → Code "Split attachments" → HTTP Request (multipart, header credential, never fails on status) → Code "Handled emails" → Gmail Add Label `ips-processed`
- "Split attachments" outputs `{ messageId, attachmentNumber }` plus binary `file`; PDF means the type is `application/pdf` or the name ends in `.pdf` in any case
- "Handled emails" outputs a `messageId` only when every attachment got 200, 201, 413 or 422, or the email has no PDF

- [ ] **Step 1:** Install and start n8n (`pnpm n8n`), note its memory use with the app also running. If the machine cannot run both, stop and ask.
- [ ] **Step 2:** The user connects the Gmail test mailbox (setup guide). Run the Gmail node once and record the real shape of its output (attachment property names are not in n8n's documentation).
- [ ] **Step 3: Failing tests** for both Code nodes, run from the JSON with stubbed n8n input of that shape: two PDFs and one image give two items numbered 1 and 2; `SCAN.PDF` and an octet-stream `a.pdf` are included; statuses `[201, 422]` handled; `[201, 500]`, `[401]` and a missing response not handled; an email with no PDF handled. The JSON contains no `credentials` values, no key and no email address.
- [ ] **Step 4:** Write the workflow and export it without credentials. Run the tests: PASS.
- [ ] **Step 5:** Write the setup guide: Gmail label, Google Cloud OAuth client, publish the app to Production then connect (Testing tokens expire after 7 days), n8n header credential, Telegram bot and chat id, the `.env` keys.
- [ ] **Step 6:** Commit `feat: n8n email intake workflow`.

### Task 5: End to end and documents

**Files:** Modify `README.md`, `docs/SDD.md` (link format, decisions above), the Chinese copies under `docs/zh/`

- [ ] **Step 1:** With real accounts (user): email a clean sample, an overcharged one and a non-PDF renamed `.pdf`. Expected: two invoices, messages for the overcharge and the rejection, the emails labelled, no duplicates on the next round.
- [ ] **Step 2:** Stop the app, send an email, wait, start the app. Expected: the invoice arrives.
- [ ] **Step 3:** Update the documents. `pnpm lint && pnpm typecheck && pnpm test && pnpm --filter @ips/web build`: all pass.
- [ ] **Step 4:** Commit `docs: email intake and notifications`.
