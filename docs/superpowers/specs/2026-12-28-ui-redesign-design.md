# UI redesign: design

| Item | Value |
|---|---|
| Date | 2026-12-28 |
| Scope | `apps/web` only |
| Status | Waiting for approval |

## 1. Intent

The web app works but looks like raw browser controls: problems do not stand out, it is hard to see
what needs attention, actions sit at the bottom of long pages, and date and file controls follow the
browser language. The redesign should make a walk through the app smooth, clear and uncluttered, in
the style of accounting software.

**Goals**

1. A manager sees what to approve, what is wrong with it, and the action, without hunting.
2. A problem reads as "what it should be" against "what the invoice says".
3. All interface text is English and every date is DD/MM/YYYY, whatever the browser language.

**Non-goals:** mobile layout, dark mode, changes to business rules, API behaviour or the database,
statistics and export (phase 4), highlighting values on the PDF.

**Anti-goals:** hiding or weakening a warning the current screens show; decoration that competes with
the problems list.

## 2. Constraints

- TypeScript, React 19, hash routes. Only MYR. PRD F4 holds: PDF on the left, fields and problems on
  the right.
- No API or database change. Everything below is built from the existing endpoints. If something turns
  out to need one, stop and ask.
- Text from invoices is rendered as plain text. The PDF is still drawn as pictures only.

## 3. Approaches

| Layout | Trade-off |
|---|---|
| A. Top bar, status tabs, fixed action bar | Calmest; less presence |
| **B. Sidebar workspace (chosen)** | Status is always visible; needs more width |
| C. Grouped queue with progress steps | Easy to narrate; weak for searching |

B was chosen and refined through several mockups. It took the checks list and Previous/Next from C.

## 4. Look

| Token | Value |
|---|---|
| Page / panel / sidebar | `#f4f5f4` / `#ffffff` / `#ffffff` |
| Text / muted / border | `#1c231e` / `#5f6961` / `#e1e5e1` |
| Primary / hover / selected | `#1f7a1a` / `#165c12` / `#e7f3e5` |
| Problem | `#c0352b` on `#fdecea` |
| Warning (needs review, not checked) | `#8f5b00` on `#fff2d4` |
| Pending / passed | `#215c9c` on `#e7f0fa` / `#1b7243` on `#e4f4ea` |
| PDF surround | `#e6e9e6` |

- Font: Plus Jakarta Sans, bundled with the app (new dependency
  `@fontsource-variable/plus-jakarta-sans`; no request to a font service). Tabular figures.
- Panels 14px radius, buttons and inputs 8px. No gradients; shadows only on the action bar and the paper.
- Icons are a few inline SVGs. No icon package.
- Light only: remove `color-scheme: light dark`. Laid out for windows 1280px and wider; narrower
  windows may scroll sideways.
- The app is shown as **Invoice Desk**.

## 5. Shell

A 264px sidebar that stays in place: logo and name; one link with icon and count for each of All
invoices, Needs review, Ready, Pending approval, Approved, Rejected, Discarded; at the bottom a card
with initials, name, role and a Sign out button.

- "All invoices" keeps today's meaning: everything except discarded.
- Counts are the `total` of one list request per link, refreshed on navigation and after an action,
  and while anything is being read.
- Received and Extracting have no link; they appear under All invoices and in no other place.

## 6. List page

From top to bottom:

1. Title (the chosen status) and **Upload invoice**, a button that opens the file picker. Uploading,
   success and refusal messages show under it.
2. **Next for your approval** (managers, on All invoices, only when there is one): supplier, total,
   number of problems, how many are pending, **Review now**. It offers the newest pending invoice this
   manager may approve. The list does not say who may approve, so the card reads the detail of pending
   invoices in order until one has no involvement by this user.
3. Filters in one row: search, supplier, date from and to (text fields, DD/MM/YYYY; an unreadable date
   is marked and not applied), problems, and Clear. The status filter is replaced by the sidebar;
   changing status keeps the other filters and returns to page 1.
4. Table: supplier with initials and their invoice number; our number; problem count; status; total.
   The whole row opens the invoice, and our number stays a real link for the keyboard.
5. Pager, loading, error, "No invoices yet" and "No invoices match", as today.

## 7. Invoice page

**Header:** a Back to list button with an arrow; Previous and Next; supplier, status, our number and
theirs; total in large type.

Back returns to the same status, filters and page. Previous and Next move through that page of the
list, and are hidden when the invoice was opened directly by address.

**Two columns of equal height:** the PDF on the left, everything else on the right.

Right column, in order. A part with nothing to show is left out.

1. Messages: reading in progress, extraction failure, refusal after an action (with Reload on a
   version conflict), decision or discard reason.
2. **Problems**, one card each, titled with the existing wording. With both values: two halves,
   expected and actual. With one value: that value. Bank accounts are grouped in fours; several
   registered accounts are all listed. A short line under the title gives the line number and, for
   amounts and quantities, the difference ("more" or "less"). Missing-field problems name the field.
3. **Cannot be submitted:** the blockers.
4. **Checks:** "N checks passed" as a two-column ticked list. Checks that could not run are listed
   apart in the warning colour as "Not checked". Failed checks are already shown as problems.
5. **Details:** read-only, with **Edit fields** when the invoice can be edited. PO number, dates, tax,
   total, bank accounts, and supplier and currency (including "matched by hand to …").
6. **Lines:** read-only table with the PO line number and "(by hand)"; values named by a problem are red.

**Editing** replaces Details and Lines with inputs covering every field the current form has: supplier
choice and printed name, all fields, several bank accounts, lines with PO line choice, add and remove.
It opens by itself when the invoice still needs a first save (`NOT_REVIEWED`). Unsaved values survive
background reloads as today. The invalid field is marked. Cancel editing discards them.

**Action bar**, fixed to the bottom of the window, only when there is an action: the same buttons and
rules as today (Save and check again, Submit for approval, Withdraw, Approve, Reject, Discard with its
confirmation and reason). It holds the reason field, its "required" wording, "Bank account not
checked", "Save your changes first" and the note that another manager has to approve.

**History**, full width below both columns, newest first: date and time, an icon, the action, who, and
the reason. Edits show a small table of field, old value (struck through) and new value. The latest
four show; **Show all N entries** opens the rest.

After Submit for approval, Approve, Reject or Discard succeeds, the app returns to the list with a
short confirmation. Withdraw and Save stay on the invoice.

## 8. PDF

- The panel is as tall as the right column, with a sensible minimum. Pages scroll inside it.
- Clicking the pages opens them enlarged over the screen. Clicking anywhere outside the pages, or
  pressing Escape, closes it; clicking a page does not. It is reachable by keyboard, and focus returns
  to where it was.
- The failure message with its link stays.

## 9. Sign-in page

Not mocked. A centred panel in the same style with the app name, the two fields and the button.
Messages unchanged.

## 10. Checking the work

- Unit tests for the new logic: date field parsing, turning anomalies into cards, changes as
  field/old/new, which pending invoice is offered. Existing tests, type check and lint pass.
- Walk through upload, edit, submit, approve, reject, withdraw and discard in the browser, as clerk
  and manager, with made-up data.

## 11. Left to the builder

File layout of components and styles, exact spacing, and empty-state wording.
