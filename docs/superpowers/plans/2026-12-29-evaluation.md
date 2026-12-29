# Evaluation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** `pnpm eval` measures reading accuracy, problem detection and cost on 60 generated invoices.

**Architecture:** A workspace package `eval/` generates the data set, runs each file through the
application's PDF text, model call, parsing and `verify`, and writes a report. No database, no server.

**Tech Stack:** TypeScript, pdf-lib, Vitest, the existing `@ips/core` and `@ips/shared`.

**Spec:** `docs/superpowers/specs/2026-12-29-evaluation-design.md`

## Global Constraints

- Branch `phase4-evaluation`. No merge or push without the user's consent.
- Code, comments, reports and commit messages in English. MYR; dates day-month-year. Made-up data only.
- Never read `.env` or call a real model during this work; the user runs `pnpm eval`.
- No new external dependencies.
- Stop `pnpm dev` and `pnpm n8n` before the full `pnpm test`.

## Review Focus

- A wrong or missing key stops the run with a clear message and writes no report (Task 4).
- One invoice that cannot be read does not stop the others, and its cost is still counted (Task 4).
- A model that returns extra or missing lines lowers the field score; it does not crash it (Task 3).
- An empty set (for example no held-out cases under `--limit`) prints "No data", never `NaN` (Task 3).
- The key never appears in output, raw answers or the report (Task 4).

---

### Task 1: One reading loop for the application and the evaluation

**Files:** Create `apps/api/src/llm/read.ts`, `read.test.ts`; modify `apps/api/src/services/extraction.ts`.

**Interfaces:**
- `readInvoice(extractor, pages, hooks): Promise<ReadResult>` where
  `hooks = { sleep(ms): Promise<void>; beforeCall(): Promise<boolean>; onCall(result: CallResult, outcome: 'ok' | 'invalid_output' | 'transport_error'): Promise<void> }` and
  `ReadResult = { ok: true; parsed } | { ok: false; reason: 'llm_rejected' | 'llm_unavailable' | 'invalid_output' | 'abandoned' }`.
  `beforeCall` returning false gives `abandoned`. Delays and limits as they are now.

- [ ] Test the four outcomes, the delays `[1000, 4000, 16000]` and one schema retry. Run
      `pnpm vitest run apps/api/src/llm/read.test.ts`; expected FAIL.
- [ ] Move the loop out of `runExtraction`; behaviour unchanged.
- [ ] Run `pnpm test`; expected PASS with no existing test edited.
- [ ] Commit `refactor(api): reading loop usable without the database`.

### Task 2: The data set

**Files:** Create `eval/package.json` (`@ips/eval`), `eval/tsconfig.json`, `eval/src/cases.ts`,
`eval/src/render.ts`, `eval/src/world.ts`, `eval/src/cases.test.ts`; modify `pnpm-workspace.yaml`,
`vitest.config.ts` (include `eval/src/**/*.test.ts`), `pnpm-lock.yaml` via `pnpm install`.

**Interfaces:**
- `type World = { suppliers: { id; name; aliases; accounts }[]; orders: { id; poNumber; supplierId; subtotalSen; lines: (PoLine) [] }[]; usedNumbers: { supplierId; number }[] }`
  (`receivedMilli` and `approvedMilli` are on the lines, `approvedSen` on the order).
- `type Case = { id: string; layout: 1 | 2 | 3 | 4 | 5; kind: 'clean' | 'anomaly' | 'scan' | 'injection'; heldOut: boolean; world: World; truth: InvoiceData; expected: string[] }`.
- `buildCases(seed = 2026): Case[]` — 60 cases, the same on every call.
- `referenceFor(data: InvoiceData, world: World): { data: InvoiceData; reference: Reference }` —
  matches supplier by name or alias, order by number and duplicates by supplier and number, with the
  `normalize*` functions of `@ips/core`, as the application does.
- `problemKey(anomaly): string` — code, line number, and the field name for `MISSING_FIELD`.
- `render(testCase): Promise<Uint8Array>` — text PDF in the case's layout; a scan has no text layer.

- [ ] Tests: 60 cases, equal on two calls; 20 clean, every `AnomalyCode` expected at least twice,
      at least 4 scans and 4 injections; 18 held out, with every layout and kind among them; for every
      non-scan case `verify(referenceFor(truth, world))` gives exactly `expected`; for every case
      `inspectPdf(render(case))` succeeds, and each printed invoice number appears in the text, or no
      text for scans. Run `pnpm vitest run eval`; expected FAIL.
- [ ] Implement. Run `pnpm vitest run eval`; expected PASS.
- [ ] Commit `feat(eval): generated invoices with ground truth`.

### Task 3: Metrics

**Files:** Create `eval/src/metrics.ts`, `metrics.test.ts`.

**Interfaces:**
- `type Outcome = { testCase: Case; data: InvoiceData | null; problems: string[]; costMicroUsd: number }`
  (`data` null when the file could not be read; `problems` empty for scans and unread files).
- `measure(outcomes): Metrics` with `fieldAccuracy`, `totalAccuracy`, `detectionRate`,
  `falsePositiveByProblem`, `falsePositiveByInvoice`, `costPerInvoiceMicroUsd` — each a ratio or null
  when there is nothing to divide by — and `wrongFields`, `missed`, `false` lists naming the case.

Fields: supplier name (normalized), invoice number, PO number, both dates, currency, tax, total,
bank accounts (as a normalized set), and per line item code, description, quantity, unit price,
amount. Extra lines add wrong fields. Scans are left out of field and total accuracy and of
detection; their expected problems are not counted.

- [ ] Tests with hand-made outcomes: all right; one wrong field; a missing and an extra line; an
      unread file; a missed and a false problem; a clean invoice flagged; nothing to divide by.
      Run `pnpm vitest run eval/src/metrics.test.ts`; expected FAIL.
- [ ] Implement; expected PASS.
- [ ] Commit `feat(eval): metrics`.

### Task 4: Run and report

**Files:** Create `eval/src/run.ts`, `report.ts`, `main.ts`, `run.test.ts`; modify root
`package.json` (`"eval": "tsx eval/src/main.ts"`), `README.md`, `docs/SDD.md` section 12.

**Interfaces:**
- `runEvaluation(cases, extractor, options: { model; now(); sleep(ms) }): Promise<{ outcomes: Outcome[]; answers: { id: string; content: string }[] }>`;
  throws `EvaluationAborted` on `llm_rejected`.
- `report(model, date, outcomes): string` — Markdown: metrics for tuning, held-out and all; failures
  from the tuning set only (the held-out set is not to be read); the note that the invoices are generated.
- `main.ts`: `--model <name>` (default `LLM_MODEL`), `--limit <n>` (first n cases, to try it cheaply;
  the report is then not written to `docs/`). Writes `data/eval/<model>/answers.json` and
  `docs/evaluation/<model>.md`. Loads settings as the application does.

- [ ] Tests with a fake extractor answering from the truth: a perfect run scores 100%; one rejected
      call aborts; one unreadable answer counts against that case only and its cost stays; the report
      names no held-out failure and contains no key. Run `pnpm vitest run eval`; expected FAIL.
- [ ] Implement; expected PASS.
- [ ] README: how to run it and what it costs. SDD 12: where the data set and reports are.
- [ ] Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm --filter @ips/web build`; all exit 0.
- [ ] Commit `feat(eval): pnpm eval with a report`.
