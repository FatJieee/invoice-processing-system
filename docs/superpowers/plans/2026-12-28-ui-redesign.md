# UI Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the web app into the approved sidebar workspace, with problems shown as expected against actual.

**Architecture:** Front end only. Decisions that can be wrong (date text, problem cards, who may approve, history rows, previous/next) are pure functions with tests; components only draw them. List state moves up into `App` so it survives opening an invoice.

**Tech Stack:** React 19, TypeScript, Vite, Vitest (node environment, no DOM tests), pdfjs-dist.

**Spec:** `docs/superpowers/specs/2026-12-28-ui-redesign-design.md`. It has the colours, sizes, order of sections and wording rules; read it before any task.

## Global Constraints

- Changes under `apps/web` only (plus the lockfile). No API, business rule or database change; if one seems needed, stop and ask.
- Interface text, comments and commit messages in English. Dates DD/MM/YYYY. MYR only.
- Invoice text is rendered as plain text; no `dangerouslySetInnerHTML`.
- One new dependency only: `@fontsource-variable/plus-jakarta-sans`. Icons are inline SVG.
- Light only, designed for 1280px and wider.
- Every warning and action the current screens have stays available.
- Work on branch `ui-redesign`. No merge or push without permission.
- Do not read `.env`. Demonstrate with made-up data in a separate instance (in-memory PGlite, fake extractor, another port); leave the running app and its database alone.
- After each task: `pnpm vitest run apps/web`, `pnpm --filter @ips/web typecheck` and `pnpm lint` pass.

## Review Focus

- An impossible or half-typed date in a filter (`31/02/2026`, `3/4/26`): the field is marked and the list is not filtered by it.
- A problem with one value or none (PO number missing, missing due date) or a negative difference: a readable card, never `null`, `NaN` or an empty half.
- Every pending invoice involves this manager, or a detail request fails: no "Next for your approval" card, no error page.
- Unsaved typing and a click on Previous or Next: both are disabled until saved or cancelled.
- Enlarging a PDF of several pages: every page is drawn (a cloned canvas is blank), including a click before rendering has finished.

---

### Task 1: Theme, sidebar and shell

**Files:**
- Create: `src/components/Icon.tsx`, `src/components/Sidebar.tsx`, `src/styles/base.css`, `src/styles/shell.css`
- Modify: `src/App.tsx`, `src/main.tsx`, `src/pages/List.tsx`, `package.json` (all under `apps/web`)
- Delete at the end of task 6: `src/styles.css` (import it until then)

**Interfaces:**
- Produces: `Icon({ name, size? }: { name: IconName; size?: number })`, `IconName` covering `invoice | review | ready | pending | approved | rejected | discarded | signout | upload | search | back | tick | edit | send | undo`
- Produces: `Sidebar({ user, status, version, onStatus(status: string), onSignOut })`
- Produces in `App`: `filters: Filters`, `page: number` and their setters passed to `List`; `version: number` with `changed(): void` to refresh counts

- [ ] **Step 1:** `pnpm --filter @ips/web add @fontsource-variable/plus-jakarta-sans`; import it in `main.tsx`; `font-family: 'Plus Jakarta Sans Variable', system-ui, sans-serif`.
- [ ] **Step 2:** `base.css`: the spec's section 4 tokens as custom properties, `color-scheme: light`, buttons, inputs, panel, badge per status, visible `:focus-visible`.
- [ ] **Step 3:** `Sidebar`: seven links (`''` All invoices, `needs_review`, `ready`, `pending_approval`, `approved`, `rejected`, `discarded`), each count from `useResource<InvoiceList>` on `/api/invoices?<listQuery with that status>&v=<version>`, polling while `inProgress`. User card at the bottom with initials and Sign out.
- [ ] **Step 4:** Move filters and page from `List` to `App`; remove the status select; a sidebar click sets the status, page 1, keeps other filters and goes to `#/`. Upload calls `changed()`.
- [ ] **Step 5:** Checks pass. Commit `feat(web): sidebar workspace and green theme`.

### Task 2: List page

**Files:**
- Create: `src/list/dates.ts`, `src/list/next.ts`, `src/list/NextApproval.tsx`, `src/list/dates.test.ts`, `src/list/next.test.ts`, `src/styles/list.css`
- Modify: `src/pages/List.tsx`

**Interfaces:**
- Produces: `parseDateText(text: string): string | null | 'invalid'` (ISO date; `null` for blank)
- Produces: `apiFilters(filters: Filters): Filters` (date texts to ISO; invalid or blank to `''`)
- Produces: `pickNext(ids: number[], load: (id: number) => Promise<InvoiceDetail | null>, userId: number): Promise<InvoiceDetail | null>`
- Produces: `List` reports the ids on the shown page with `onIds(ids: number[])`

- [ ] **Step 1: Failing tests**

```ts
// dates.test.ts
expect(parseDateText('03/04/2026')).toBe('2026-04-03');
expect(parseDateText('3/4/2026')).toBe('2026-04-03');
expect(parseDateText('  ')).toBeNull();
for (const bad of ['31/02/2026', '3/4/26', '2026-04-03', '03/04']) expect(parseDateText(bad)).toBe('invalid');
expect(apiFilters({ ...NO_FILTERS, dateFrom: '03/04/2026', dateTo: '31/02/2026' }))
  .toEqual({ ...NO_FILTERS, dateFrom: '2026-04-03' });

// next.test.ts: `detail(id, involved)` returns a pending invoice
const load = async (id: number) => (id === 1 ? null : detail(id, id === 2 ? [7] : [1]));
expect((await pickNext([1, 2, 3], load, 7))?.id).toBe(3);
expect(await pickNext([1, 2], load, 7)).toBeNull();
expect(await pickNext([], load, 7)).toBeNull();
```

- [ ] **Step 2:** Run, see them fail. Implement both (`pickNext` loads one at a time, stops at the first eligible: `pending_approval` and `involvedUserIds` without the user). Run, see them pass.
- [ ] **Step 3:** Page layout per spec section 6: upload button that clicks a visually hidden file input; filters with text date fields (`aria-invalid` when `'invalid'`); supplier with initials; whole row opens the invoice, our number stays a link. `NextApproval` only for managers with status `''`; its count is the `total` of the pending list.
- [ ] **Step 4:** Checks pass. Commit `feat(web): list page with next approval`.

### Task 3: History

**Files:**
- Modify: `src/review/changes.ts`, `src/review/changes.test.ts`, `src/review/History.tsx`
- Create: `src/styles/invoice.css`

**Interfaces:**
- Produces: `type ChangeRow = { field: string; from: string | null; to: string | null }`
- Produces: `describeChanges(before, after, suppliers): ChangeRow[]`
- `History` keeps its props

- [ ] **Step 1:** Rewrite the two tests for rows, same inputs. Expected values include `{ field: 'Status', from: 'Needs review', to: 'Ready' }`, `{ field: 'Total', from: 'RM 9.99', to: 'RM 3,233.00' }`, `{ field: 'Line 1 PO line', from: null, to: 'changed' }`, `{ field: 'Line 2 added', from: null, to: 'A Paper, 1 × RM 1.00 = RM 1.00' }`, `{ field: 'Line 1 removed', from: 'A Paper, 1 × RM 1.00 = RM 1.00', to: null }`. Run, see them fail.
- [ ] **Step 2:** Change the function; run, see them pass.
- [ ] **Step 3:** `History` per spec section 7: newest first, icon per action, edit rows with the old value in `<del>`, reason, four entries then **Show all N entries** / **Show fewer**.
- [ ] **Step 4:** Checks pass. Commit `feat(web): history timeline`.

### Task 4: Problems, checks and the invoice layout

**Files:**
- Create: `src/review/problems.ts`, `src/review/problems.test.ts`, `src/review/Problems.tsx`, `src/review/Checks.tsx`, `src/review/Summary.tsx`
- Modify: `src/pages/Detail.tsx`, `src/review/EditForm.tsx`, `src/labels.ts`

**Interfaces:**
- Produces: `type Side = { heading: string; value: string }`; `type Problem = { title: string; note: string | null; expected: Side | null; actual: Side | null }`
- Produces: `problemCard(anomaly: Anomaly, currency: string | null): Problem`
- Produces: `checkSummary(checks: Record<string, string> | null): { passed: string[]; notChecked: string[] }`
- Produces: `Summary({ invoice, suppliers, poLines, onEdit?: () => void })`, the read-only Details and Lines

| Anomaly | Expected heading | Actual heading | Note |
|---|---|---|---|
| PRICE_MISMATCH | Purchase order | Invoice | `Line 1, RM 1.00 more each` / `less each` |
| QTY_MISMATCH | Purchase order | Invoice | `Line 1, 3 more than ordered` |
| LINE_TOTAL_MISMATCH, TOTAL_MISMATCH | Calculated | Invoice | `Line 1, RM 5.00 more` (no line part for the total) |
| BANK_ACCOUNT_MISMATCH | Registered account | Account on invoice | `Check with the supplier` |
| SUPPLIER_MISMATCH | Purchase order | Invoice | none |
| UNSUPPORTED_CURRENCY | Required | Invoice | none |
| MISSING_FIELD | none | none | the field's name: Invoice date, Due date, Tax |
| SUPPLIER_UNKNOWN, PO_NOT_FOUND, PO_LINE_UNMATCHED, DUPLICATE_INVOICE | none | On invoice, or none when the value is null | line number if there is one |

Titles come from `ANOMALY`. Digit-only accounts are grouped in fours, each of a comma-separated list; anything else is shown as printed.

- [ ] **Step 1: Failing tests**

```ts
const a = (change: Partial<Anomaly>): Anomaly =>
  ({ code: 'PRICE_MISMATCH', lineNo: 1, expected: null, actual: null, diffValue: null, diffUnit: null, ...change });

expect(problemCard(a({ expected: '1250', actual: '1350', diffValue: 100, diffUnit: 'sen' }), 'MYR')).toEqual({
  title: 'Unit price differs from the PO', note: 'Line 1, RM 1.00 more each',
  expected: { heading: 'Purchase order', value: 'RM 12.50' }, actual: { heading: 'Invoice', value: 'RM 13.50' },
});
expect(problemCard(a({ expected: '1250', actual: '1150', diffValue: -100, diffUnit: 'sen' }), null).note)
  .toBe('Line 1, RM 1.00 less each');
expect(problemCard(a({ code: 'BANK_ACCOUNT_MISMATCH', lineNo: null, expected: '512345678901, 700055667788', actual: '7777-8888' }), null))
  .toMatchObject({ expected: { value: '5123 4567 8901, 7000 5566 7788' }, actual: { value: '7777-8888' } });
expect(problemCard(a({ code: 'PO_NOT_FOUND', lineNo: null }), null))
  .toMatchObject({ note: null, expected: null, actual: null });
expect(problemCard(a({ code: 'MISSING_FIELD', lineNo: null, expected: 'dueDate' }), null))
  .toMatchObject({ note: 'Due date', expected: null, actual: null });
expect(checkSummary({ total: 'pass', duplicate: 'pass', price: 'fail', bankAccount: 'not_checkable' }))
  .toEqual({ passed: ['Total', 'Not a duplicate'], notChecked: ['Bank account'] });
expect(checkSummary(null)).toEqual({ passed: [], notChecked: [] });
```

- [ ] **Step 2:** Run, see them fail, implement, see them pass. `notChecked` in `labels.ts` keeps working; `checkSummary` may use it.
- [ ] **Step 3:** Lay out header and the two columns per spec section 7 with `Problems`, `Checks`, `Summary`. Editing: a local `editing` flag; open when the flag is set or `blockers` includes `NOT_REVIEWED`, only if `allowedActions(...).edit`. **Cancel editing** clears flag and draft. Restyle `EditForm` without removing any input.
- [ ] **Step 4:** Checks pass. Commit `feat(web): invoice page with problem cards`.

### Task 5: Action bar, Back, Previous and Next

**Files:**
- Create: `src/review/navigate.ts`, `src/review/navigate.test.ts`, `src/components/Notice.tsx`
- Modify: `src/review/Actions.tsx`, `src/pages/Detail.tsx`, `src/App.tsx`

**Interfaces:**
- Consumes: `ids` from `List.onIds`
- Produces: `neighbours(ids: number[], id: number, unsaved: boolean): { previous: number | null; next: number | null } | null` (`null`: id not in the list, hide both)
- Produces: `doneMessage(action: string): string | null`
- `Detail` gains `ids`, `onDone(message: string)`, `onChanged()`

- [ ] **Step 1: Failing tests**

```ts
expect(neighbours([9, 8, 7], 8, false)).toEqual({ previous: 9, next: 7 });
expect(neighbours([9, 8, 7], 9, false)).toEqual({ previous: null, next: 7 });
expect(neighbours([9, 8, 7], 8, true)).toEqual({ previous: null, next: null });
expect(neighbours([9, 8], 3, false)).toBeNull();
expect(['submit', 'approve', 'reject', 'discard'].map(doneMessage))
  .toEqual(['Submitted for approval.', 'Approved.', 'Rejected.', 'Discarded.']);
expect(doneMessage('withdraw')).toBeNull();
```

- [ ] **Step 2:** Run, see them fail, implement, see them pass.
- [ ] **Step 3:** `Actions` becomes the fixed bottom bar, rendered only when it has a button or a message; Save and check again submits the edit form through its `form` attribute. Page gets bottom padding so nothing hides behind it. Back button with arrow. After a successful action with a message: go to `#/`, show `Notice` (`role="status"`), refresh counts. Refusals behave as today.
- [ ] **Step 4:** Checks pass. Commit `feat(web): action bar and invoice navigation`.

### Task 6: PDF panel and enlarging

**Files:**
- Modify: `src/review/PdfViewer.tsx`, `src/styles/invoice.css`
- Delete: `src/styles.css` once nothing needs it

**Interfaces:**
- `PdfViewer({ url })` unchanged

- [ ] **Step 1:** Panel stretches to the right column's height, `min-height: 640px`; pages scroll in an absolutely positioned inner box so the PDF never sets the row height.
- [ ] **Step 2:** Clicking a page, or Enter on the focused page box, opens a native `<dialog>` with `showModal()` (Escape and focus return come with it). Draw each page into a new canvas with `drawImage`. A click that is not on a canvas closes it. Nothing happens while no page is drawn yet.
- [ ] **Step 3:** In the demo instance, with a three-page made-up PDF: all pages enlarged; click on a page keeps it; click outside and Escape close it; right column and panel end at the same height.
- [ ] **Step 4:** Checks pass. Commit `feat(web): enlarge the PDF`.

### Task 7: Sign-in page and final check

**Files:**
- Modify: `src/pages/Login.tsx`, `src/styles/shell.css`, `README.md` only if a described step changed

- [ ] **Step 1:** Centred panel with "Invoice Desk", same fields and messages. Commit `feat(web): sign-in page`.
- [ ] **Step 2:** In the demo instance at 1280px and 1366px, as processor and manager: upload, edit, submit, withdraw, approve, reject, discard; filters; a failed extraction; a refused action; no console errors. Compare with spec sections 5 to 9.
- [ ] **Step 3:** Ask the user to stop `pnpm dev` and `pnpm n8n`, then `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm --filter @ips/web build`. All pass.
