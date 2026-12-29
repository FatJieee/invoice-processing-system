# Statistics and CSV export: design

Phase 4, part 2. Implements PRD F8 criteria 2 to 5.

## Intent

Let people see how many invoices came in, how often something was wrong and what reading them
costs, and take the list into a spreadsheet.

## Approach

The figures are queried from the database when asked for. Keeping running totals in a table was
considered and dropped: the volume is small and stored totals can drift from the invoices.

## Statistics page

A "Statistics" link in the sidebar opens `#/stats`, for both roles. It has From and To fields
(DD/MM/YYYY), filled with the first day of the current month and today.

**An invoice belongs to the day it entered the system**, in Malaysia time. Both ends are included.

| Figure | Definition |
|---|---|
| Invoices | Invoices received in the range, without discarded ones |
| With problems | Of those that finished verification, the share with at least one anomaly, shown with the two counts |
| Average AI cost | All model cost (retries included) of invoices received in the range ÷ the number of them that called the model; US dollars, 4 decimals |

- Discarded invoices are left out of the first two figures but kept in the cost, which was spent.
- A figure with nothing to divide by shows "No data". No invoices shows 0.
- A date that cannot be read, or From after To, shows a message and no figures.

## CSV export

An "Export CSV" button on the list downloads **every invoice matching the current filters**, not
only the page on screen. As in the list, discarded invoices appear only when that status is chosen.

Columns, one row per invoice: Invoice, Supplier, Supplier invoice number, PO number, Invoice date,
Due date, Received, Status, Currency, Tax, Total, Problems, Decided by, Decision reason.

- No bank accounts.
- Dates DD/MM/YYYY; amounts as plain numbers (1234.50) so that a spreadsheet can add them.
- Problems holds the problem titles separated by "; ", each once, with a count when repeated.
- A supplier invoice number or PO number that Excel would rewrite (leading zero, more than 15
  digits, or looking like a date, exponent or decimal) is prefixed with `'`.
- A text cell starting with `=`, `+`, `-`, `@`, a tab or a return is prefixed with `'`.
- UTF-8 with a byte order mark, so that Excel reads it correctly. CRLF line ends, RFC 4180 quoting.
- No row limit.

## Parts

- **api:** `GET /api/stats?from=&to=` and `GET /api/invoices/export.csv` with the list's filter
  parameters, both behind sign-in. No database change.
- **web:** the statistics page, the sidebar link and the export button.
- **Docs:** README.

## Tests

- api: each figure with known data, including an empty range, the first and last moment of a day in
  Malaysia time, discarded invoices and retries; export filters, more than one page of rows, formula
  escaping, quoting, no bank account in the output, 401 without a session.
- web: date handling and the figures' wording.
