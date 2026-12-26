# Phase 2: Sign-in, Review and Approval Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A clerk can sign in, correct an extracted invoice next to its PDF and submit it; a manager can approve or reject it; every change is in the audit log.

**Architecture:** The same single Express process. New session-cookie authentication guards every `/api` route. Each business action is one service function that takes its locks in one fixed order, re-runs verification and writes the audit entry in the same transaction. The React app gains sign-in, list filters and a review screen with a PDF.js viewer.

**Tech Stack:** as in phase 1, plus `pdfjs-dist` in `apps/web`. No other new dependencies.

**Spec:** [docs/PRD.md](../../PRD.md) F4, F5, F6, F8 (list), F10; [docs/SDD.md](../../SDD.md) 2, 7, 9.2, 9.3, 10, 11.

## Global Constraints

- TypeScript `~6.0.3`; Node `>=22.13`; CI uses Node 22.
- Money is integer sen, quantities integer thousandths; user-typed values are parsed with `packages/core`, never with `parseFloat`.
- UI text is English; dates are DD/MM/YYYY; MYR only.
- Every `/api` route except `POST /api/auth/login` returns 401 without a valid session. Roles are enforced in the backend.
- Every write is `version`-checked and writes its audit entry in the same transaction.
- **Lock order, everywhere:** purchase order rows (ascending id) → invoice identity advisory locks (sorted) → invoice rows (ascending id).
- Logs record no passwords, session tokens, keys, full invoice text or bank accounts. The executor does not read `.env`.
- Invoice text is rendered only as React text nodes.
- The server still listens on `127.0.0.1` only.
- Tests do not call a real LLM. All documents and commit messages are in English.

## Review Focus

1. A supplier or invoice number is corrected: invoices flagged as duplicates under the **old** number must be re-checked and unflagged. → Task 2
2. An invoice is rejected: later invoices that were duplicates of it must stop being flagged. → Task 6
3. The clerk edits one invoice while a manager approves another with the same number: no deadlock. → Task 7
4. A failed extraction (`multiple_invoices`, `not_invoice`) with complete-looking data: cannot be submitted before a person has saved it. → Task 6
5. Saving the edit form without changing anything: values stay identical (formatting round trip, `1,234.50`, DD/MM/YYYY). → Task 5

## Decisions made in this plan (not stated in the spec)

- **Missing bank account stays as in PRD F3-14:** not an anomaly, no reason required; the approval panel shows "Bank account not checked" next to the Approve button.
- A failed extraction adds the blocker `NOT_REVIEWED` until someone saves the invoice; saving clears `failure_reason`.
- Re-checking another invoice raises its `version` only when its result actually changed.
- Sessions last 12 hours. Cookie `ips_session`; `Secure` when `NODE_ENV=production`.
- Failed sign-ins: 5 per account and 20 per IP in 15 minutes, held in memory, then 429.
- Write requests need an `Origin` listed in `ALLOWED_ORIGINS` (default: ports 5173 and 3000 on `127.0.0.1` and `localhost`).
- Seed users: `processor@example.test`, `manager1@example.test`, `manager2@example.test`. Passwords (at least 10 characters) come from `SEED_PROCESSOR_PASSWORD`, `SEED_MANAGER1_PASSWORD`, `SEED_MANAGER2_PASSWORD`; a user with no password set is skipped with a message.
- Phase 1 invoices keep `uploaded_by` NULL and have no history.
- The separate database role for the audit log (SDD 2.2) is set up with deployment in phase 4; the triggers are added now.

## File structure

```
packages/db/src/        schema.ts (users, sessions, audit_logs, approval columns), seed.ts
packages/db/migrations/ 0001_* (generated), 0002_audit_triggers.sql (hand written)
packages/core/src/      edit.ts (parse an edit form into InvoiceData)
packages/shared/src/    api.ts (request and response types)
apps/api/src/
  auth/{sessions,middleware,rate-limit}.ts
  routes/{auth,invoices,reference}.ts
  services/{locks,audit,verify-invoice,edit,workflow,approve,read-invoices}.ts
apps/web/src/
  auth.tsx  pages/{Login,List,Detail}.tsx
  review/{PdfViewer,EditForm,Actions,History}.tsx
```

---

### Task 1: Schema, migrations and seed users

**Files:** Modify `packages/db/src/{schema,seed,seed-cli}.ts`, `.env.example`; Create `packages/db/src/password.ts` and the two migrations; Test `packages/db/src/{schema,seed}.test.ts`

**Interfaces:**
- Produces: tables `users(id,email,name,role,passwordHash)`, `sessions(tokenHash,userId,expiresAt)`, `auditLogs(id,invoiceId,actorId,action,before,after,reason,createdAt)`; `invoices` columns `uploadedBy, submittedBy, submissionSeq, decidedBy, decidedAt, decisionReason, supplierManual (boolean, default false)`
- `hashPassword(plain): Promise<string>` (`scrypt$<salt>$<hash>`), `verifyPassword(plain, stored): Promise<boolean>`
- `seed(db, passwords?: { processor?: string; manager1?: string; manager2?: string })`

- [ ] **Step 1: Failing tests:** UPDATE, DELETE and TRUNCATE on `audit_logs` each throw; `approved` without `decided_by` or `submitted_by` is refused; `decided_by = submitted_by` and `decided_by = uploaded_by` are refused; `uploaded_by` NULL is allowed; seeding twice with passwords gives 3 users and `verifyPassword` is true; without passwords gives 0 users; a 9-character password throws; the hash does not contain the password.
- [ ] **Step 2:** Run `pnpm vitest run packages/db`. Expected: FAIL.
- [ ] **Step 3:** Implement. `pnpm --filter @ips/db generate`, then `generate --custom --name audit_triggers` for the trigger function.
- [ ] **Step 4:** Rerun, expected PASS. `pnpm db:migrate` on the existing local database, expected exit 0 with the phase 1 invoices still there.
- [ ] **Step 5:** Commit `feat(db): users, sessions, audit log and approval columns`.

### Task 2: Lock order and re-checking

**Files:** Create `apps/api/src/services/{locks,audit}.ts`; Modify `verify-invoice.ts`, `extraction.ts`; Test `verify-invoice.test.ts`, `extraction.test.ts`

**Interfaces:**
- `type Identity = { supplierId: number; number: string }`
- `lockInvoices(tx, opts: { invoiceId: number; identities: Identity[]; poIds: number[] }): Promise<InvoiceRow[]>` — takes the locks in the global order; the rows are the invoice and every invoice sharing an identity
- `verifyAndStore(tx, invoiceId, opts?: { previous?: Identity | null }): Promise<Verification['status']>` — re-checks every non-final invoice (`ready`, `needs_review`, `pending_approval`) under the current and previous identity, in both directions
- `writeAudit(tx, { invoiceId, actorId: number | null, action, before?, after?, reason? }): Promise<void>`

- [ ] **Step 1: Failing tests:** with `supplierManual=false` a changed supplier name is matched again; with `true` the chosen supplier stays; changing invoice 1's number unflags invoice 2; approving a later invoice flags the earlier one; an unchanged invoice keeps its `version`; extraction success, failure and interruption each write one audit entry with `actorId` NULL.
- [ ] **Step 2:** Run `pnpm vitest run apps/api/src/services`. Expected: FAIL.
- [ ] **Step 3:** Implement. Read identity without locks, lock, re-read; if it changed, throw a retryable conflict.
- [ ] **Step 4:** Rerun, expected PASS (all phase 1 tests included).
- [ ] **Step 5:** Commit `refactor(api): fixed lock order, re-check both ways, audit system changes`.

### Task 3: Sign-in

**Files:** Create `apps/api/src/auth/{sessions,middleware,rate-limit}.ts`, `routes/auth.ts`, `apps/api/test/session.ts`; Modify `app.ts`, `config.ts`, `routes/invoices.ts`, `services/ingest.ts`, existing route tests; Test `routes/auth.test.ts`

**Interfaces:**
- `POST /api/auth/login {email,password}` → 200 `{ id, name, role }` + cookie; 401 `bad_credentials`; 429 `too_many_attempts`
- `POST /api/auth/logout` → 204; `GET /api/auth/me` → 200 user or 401
- `request.user: { id: number; name: string; role: 'processor' | 'manager' }`; `requireRole(role)` → 403 `forbidden`
- `signIn(app, role): Promise<Agent>` test helper (sets `Origin`)
- Upload stores `uploadedBy` and writes an `upload` audit entry

- [ ] **Step 1: Failing tests:** every existing route gives 401 without a cookie; wrong password and unknown email give the identical response; the 6th failure is 429; the database holds only the token hash; an expired session gives 401; logout invalidates the cookie; a POST with a foreign or missing `Origin` gives 403; the cookie is HttpOnly and SameSite=Lax.
- [ ] **Step 2:** Run `pnpm vitest run apps/api/src/routes`. Expected: FAIL.
- [ ] **Step 3:** Implement with `node:crypto`; compare against a dummy hash for unknown accounts.
- [ ] **Step 4:** Rerun, expected PASS.
- [ ] **Step 5:** Commit `feat(api): sessions, roles and origin check`.

### Task 4: PDF, history, filters and reference lookups

**Files:** Modify `routes/invoices.ts`, `services/read-invoices.ts`, `packages/shared/src/api.ts`; Create `routes/reference.ts`; Test `routes/read.test.ts`

**Interfaces:**
- `GET /api/invoices?page&status&supplierId&dateFrom&dateTo&anomalies=yes|no&q`
- `InvoiceDetail` adds `version, checksHash, supplierId, supplierManual, poId, poLineId per line, uploadedBy, submittedBy, decidedBy, decisionReason`
- `GET /api/invoices/:id/file`, `GET /api/invoices/:id/history`
- `GET /api/suppliers` → `{ id, name }[]`; `GET /api/purchase-orders/:id` → `{ id, poNumber, lines }`

- [ ] **Step 1: Failing tests:** each filter alone and two combined; `q` is a case-insensitive substring of the invoice number and `%` matches only a literal `%`; an invalid status or date gives 400; the file response has `Content-Type: application/pdf`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` and the exact bytes; a missing file gives 404; history is oldest first with the actor name or "System".
- [ ] **Step 2–4:** Run `pnpm vitest run apps/api/src/routes`, FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(api): filters, PDF, history and lookups`.

### Task 5: Editing

**Files:** Create `packages/core/src/edit.ts`, `apps/api/src/services/edit.ts`; Modify `routes/invoices.ts`, `packages/shared/src/api.ts`; Test `edit.test.ts` in both packages

**Interfaces:**
- `InvoiceEdit = { version: number; supplierId: number | null; supplierName, invoiceNumber, poNumber, invoiceDate, dueDate, currency, taxAmount, totalAmount: string | null; bankAccounts: string[]; lines: { itemCode, description, quantity, unitPrice, lineTotal: string | null; poLineId: number | null }[] }`
- `parseEdit(edit): { ok: true; data: InvoiceData } | { ok: false; field: string }` (at most 200 lines)
- `PATCH /api/invoices/:id` → 200 detail; 400 `invalid_field` + `field`; 409 `version_conflict` | `status_changed`
- A non-null `supplierId` sets `supplierManual`; a non-null `poLineId` must belong to the invoice's PO and sets `poLineManual`

- [ ] **Step 1: Failing tests:** `"1,234.50"` → 123450 and `"03/04/2026"` → `2026-04-03`; `"12.345"` gives `field: 'lines.0.unitPrice'`; fixing a price turns `needs_review` into `ready`; lines can be added and removed; a stale `version` gives 409 and changes nothing; `pending_approval`, `approved`, `rejected` and `extracting` give 409; a PO line of another PO gives 400; the audit entry has before and after; a scan with `no_text` can be filled in and becomes `ready`; re-saving unchanged values changes no value.
- [ ] **Step 2–4:** Run `pnpm vitest run packages/core apps/api/src/services`, FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(api): edit an invoice and re-verify`.

### Task 6: Submit, withdraw, reject

**Files:** Create `apps/api/src/services/workflow.ts`; Modify `routes/invoices.ts`, `packages/core/src/types.ts`, `verify-invoice.ts`; Test `workflow.test.ts`

**Interfaces:**
- `POST /api/invoices/:id/submit|withdraw {version}`; `/reject {version, reason}` (manager)
- Errors: 409 `not_submittable` (with `blockers`) | `status_changed` | `version_conflict`; 400 `reason_required`; 403 `forbidden`

- [ ] **Step 1: Failing tests:** `ready` and `needs_review` without blockers can be submitted; each blocker, including `NOT_REVIEWED`, refuses; submit sets `submittedBy` and raises `submissionSeq`; withdraw re-verifies to the right status; a manager can withdraw only their own submission; a clerk rejecting gets 403; a blank or whitespace reason gives 400; rejecting the first of two duplicates unflags the second; every action writes one audit entry with its reason.
- [ ] **Step 2–4:** Run `pnpm vitest run apps/api/src/services/workflow.test.ts`, FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(api): submit, withdraw and reject`.

### Task 7: Approval and concurrency

**Files:** Create `apps/api/src/services/approve.ts`; Modify `routes/invoices.ts`; Test `approve.test.ts`, `workflow.concurrency.test.ts`

**Interfaces:**
- `POST /api/invoices/:id/approve {version, checksHash, reason?}` → 200; 403 `forbidden` | `self_approval`; 409 `result_changed` (with new detail) | `already_approved` | `status_changed` | `version_conflict`; 400 `reason_required`
- Steps follow SDD 7.1.

- [ ] **Step 1: Failing tests:** clerk → 403; a manager who uploaded, edited or submitted it → `self_approval`; a clean invoice needs no reason; anomalies without a reason → 400; reference data changed since viewing → `result_changed`, still `pending_approval`, new result saved; a second invoice with an approved number → `already_approved` even with a reason; an approved invoice cannot be edited, withdrawn, rejected or approved again; the audit entry holds the reason and the anomalies.
- [ ] **Step 2: Concurrency tests** (PostgreSQL only, 20 rounds each): two edits of one version → one success, one 409; approve, reject and withdraw at once → exactly one succeeds; two same-number invoices approved at once → one `approved`; edit one invoice while approving its duplicate → no deadlock error.
- [ ] **Step 3–4:** Run `pnpm vitest run apps/api/src/services`, FAIL, implement, PASS.
- [ ] **Step 5:** Commit `feat(api): manager approval`.

### Task 8: Web sign-in and list filters

**Files:** Create `apps/web/src/{auth.tsx,pages/Login.tsx}`; Modify `App.tsx`, `api.ts`, `pages/List.tsx`, `labels.ts`; Test `api.test.ts`

**Interfaces:**
- `send(method, url, body?): Promise<{ ok: true; data } | { ok: false; status; code; field? }>`
- `listQuery(filters): string`; a 401 from any request returns to the sign-in page

- [ ] **Step 1: Failing tests:** `listQuery` omits empty filters and encodes `q`; `send` maps an error body to `code` and `field`; a 401 calls the sign-out handler.
- [ ] **Step 2–4:** Run `pnpm vitest run apps/web`, FAIL, implement (header with name, role and Sign out; filter bar; status names), PASS, and `pnpm --filter @ips/web build`.
- [ ] **Step 5:** Commit `feat(web): sign-in and list filters`.

### Task 9: Review screen

**Files:** Create `apps/web/src/review/{PdfViewer,EditForm,Actions,History}.tsx`, `review/form.ts`; Modify `pages/Detail.tsx`, `styles.css`, `apps/web/package.json`; Test `review/form.test.ts`

**Interfaces:**
- `toForm(detail): InvoiceEdit`; `allowedActions(detail, user): ('edit'|'submit'|'withdraw'|'approve'|'reject')[]`

- [ ] **Step 1: Failing tests:** `toForm` output passes `parseEdit` with identical values; `allowedActions` for every status × role, including a manager's own upload (no approve).
- [ ] **Step 2–4:** Run `pnpm vitest run apps/web`, FAIL, implement, PASS, build. PDF on the left (canvas, all pages, error message if it fails), fields and anomalies on the right; the form marks the invalid field; on 409 show "Someone else changed this invoice" with a Reload button and keep the typed values visible; reason box for approve and reject.
- [ ] **Step 5:** Commit `feat(web): review and approval screen`.

### Task 10: End-to-end check, README, CI

**Files:** Modify `README.md`, `.env.example`

- [ ] **Step 1:** README: the three seed password variables, roles, how to try the approval flow.
- [ ] **Step 2:** With a stub model and test passwords on a temporary database, in the browser: clerk uploads, corrects, submits; clerk cannot approve; manager 1 approves; a second invoice is rejected with a reason; history shows every step; the duplicate cannot be approved.
- [ ] **Step 3:** Run `pnpm test; pnpm typecheck; pnpm lint; pnpm --filter @ips/web build`. Expected: all pass.
- [ ] **Step 4:** Push the branch. Expected: CI passes and the concurrency tests show as run.
- [ ] **Step 5:** The user sets the three passwords in `.env`, runs `pnpm seed`, and tries the flow with the real model.
