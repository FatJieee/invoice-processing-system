# Statistics and CSV Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A statistics page and a CSV download of the filtered invoice list.

**Architecture:** A read-only service queries the figures and builds the CSV on request. The export
reuses the list's filter condition. No database change.

**Tech Stack:** TypeScript, Express 5, Drizzle, React 19, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-29-statistics-export-design.md`

## Global Constraints

- Branch `phase4-statistics`. No merge or push without the user's consent.
- UI text, comments, docs and commit messages in English. Dates DD/MM/YYYY. Malaysia time (UTC+8).
- Amounts in RM; model cost in US dollars with 4 decimals.
- No bank accounts in any output. No new dependencies. Do not read `.env`.
- Stop `pnpm dev` and `pnpm n8n` before the full `pnpm test`.

## Review Focus

- An invoice received at 00:30 Malaysia time belongs to that day, not the UTC day before (Task 1).
- A supplier name holding a comma, a quote or a line break stays in one cell (Task 2).
- A name starting with `=` is not run as a formula, while amounts stay numbers (Task 2).
- An export after the session has expired shows the sign-in page, not a junk file (Task 4).
- From left blank or unreadable on the statistics page shows a message, not old figures (Task 3).

---

### Task 1: Statistics endpoint

**Files:** Create `apps/api/src/services/reports.ts`, `apps/api/src/routes/reports.ts`,
`apps/api/src/routes/reports.test.ts`; modify `apps/api/src/app.ts`, `packages/shared/src/api.ts`.

**Interfaces:**
- `type Stats = { invoices: number; verified: number; withProblems: number; costedInvoices: number; costMicroUsd: number }` in `@ips/shared`.
- `getStats(db: Db, from: string, to: string): Promise<Stats>`; `from` and `to` are ISO dates.
- `reportRoutes(db: Db): Router`, mounted at `/api` after `requireSession`: `GET /stats?from&to`.
  400 `bad_request` when a date is missing or invalid, or `from` > `to`.

The range is `created_at >= from 00:00+08:00` and `< (to + 1 day) 00:00+08:00`. `invoices`,
`verified` (`checks` not null) and `withProblems` leave out `discarded`; `costedInvoices` and
`costMicroUsd` (from `llm_calls`) do not.

- [ ] Write tests: empty range gives all zeros; rows created at `2026-11-30T16:00:00Z` and
      `2026-12-01T15:59:59Z` are in `from=to=2026-12-01` and `2026-12-01T16:00:00Z` is not; a
      discarded invoice is left out of the counts but its cost is kept; two calls for one invoice
      add up and count once; an unverified invoice is counted in `invoices` only; 400 cases; 401
      without a session.
- [ ] Run `pnpm vitest run apps/api/src/routes/reports.test.ts`; expected FAIL.
- [ ] Implement. Run again; expected PASS.
- [ ] Commit `feat(api): invoice statistics`.

### Task 2: CSV export endpoint

**Files:** Create `apps/api/src/services/csv.ts`, `csv.test.ts`; modify `services/reports.ts`,
`services/read-invoices.ts` (export `condition`), `routes/invoices.ts` (before `/:id`),
`routes/reports.test.ts`; create `packages/shared/src/labels.ts`; modify
`packages/shared/src/index.ts`, `apps/web/src/labels.ts`.

**Interfaces:**
- `STATUS` and `ANOMALY` move to `@ips/shared`; `apps/web/src/labels.ts` re-exports them.
- `toCsv(rows: (string | number | null)[][]): string`: byte order mark, CRLF after every row,
  RFC 4180 quoting; a string starting with `=`, `+`, `-`, `@`, tab or return gets a leading `'`;
  numbers are written as they are; null is empty.
- `exportCsv(db: Db, filters: ListFilters): Promise<string>`, newest first, no row limit. Select
  anomalies with a subquery, not a list of ids.
- `GET /api/invoices/export.csv` takes the list's parameters; `Content-Type: text/csv; charset=utf-8`,
  `Content-Disposition: attachment; filename="invoices.csv"`, `Cache-Control: private, no-store`.

Header: `Invoice,Supplier,Supplier invoice number,PO number,Invoice date,Due date,Received,Status,Currency,Tax,Total,Problems,Decided by,Decision reason`.
Tax and Total are numbers with two decimals (pass them as strings built from sen only after
escaping, or as numbers formatted by `toCsv`'s caller so they are never prefixed). Problems:
`ANOMALY` titles joined by `; `.

- [ ] Write tests: `toCsv` quoting and escaping for each leading character, `-5.00` as an amount
      left unprefixed; endpoint: header, one row per invoice, the status, supplier, date, anomaly and
      search filters, discarded only when chosen, 25 invoices give 25 rows, no bank account anywhere,
      DD/MM/YYYY, 401.
- [ ] Run `pnpm vitest run apps/api/src/services/csv.test.ts apps/api/src/routes/reports.test.ts`; expected FAIL.
- [ ] Implement. Run `pnpm test`; expected PASS.
- [ ] Commit `feat(api): CSV export of the invoice list`.

### Task 3: Statistics page

**Files:** Create `apps/web/src/stats/figures.ts`, `figures.test.ts`, `apps/web/src/pages/Stats.tsx`;
modify `App.tsx`, `components/Sidebar.tsx`, `components/Icon.tsx`, `styles/list.css`.

**Interfaces:**
- `currentMonth(now: Date): { from: string; to: string }` — DD/MM/YYYY, Malaysia time.
- `statsQuery(from: string, to: string): { query: string } | { error: string }` using `parseDateText`;
  errors: `Enter both dates as DD/MM/YYYY.` and `From is after To.`
- `figures(stats: Stats): { label: string; value: string; note: string }[]` — Invoices, With
  problems (`25%`, note `1 of 4 checked`), Average AI cost (`US$0.0031`, note `over 3 invoices`);
  `No data` with an empty note when the divisor is 0.

Route `#/stats`; sidebar link "Statistics" marked current there.

- [ ] Write tests for the three functions, including 16:30 UTC on 30 November giving December, the
      zero divisors and both error messages. Run `pnpm vitest run apps/web`; expected FAIL.
- [ ] Implement. Run `pnpm vitest run apps/web`; expected PASS.
- [ ] Commit `feat(web): statistics page`.

### Task 4: Export button, documents, check in the browser

**Files:** Modify `apps/web/src/pages/List.tsx`, `api.ts`, `README.md`.

- [ ] Add `download(url: string, filename: string): Promise<Sent<null>>` to `api.ts`: fetch, on 401
      announce as `send` does, otherwise save the blob. Test it with a stubbed `fetch` for 401 and a
      network failure (RED, then GREEN).
- [ ] "Export CSV" button beside "Upload invoice", using `listQuery(apiFilters(filters), 1)`; a
      failure shows `Export failed.` in the status line.
- [ ] README: a short section on the statistics page and the export.
- [ ] Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm --filter @ips/web build`; all exit 0.
- [ ] In a demo instance with fake data, check the page's figures and open a downloaded file.
- [ ] Commit `feat(web): export button`.
