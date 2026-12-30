# Invoice Processing & Approval System

AI reads supplier invoices, code checks them, a person approves them.

Current state: upload, extraction, verification, sign-in, correction, manager approval, email intake and
Telegram notifications. It is not
deployed yet: the server listens on `127.0.0.1` only and must not be exposed to a network.

## Setup

Needs Node 22.13 or later and pnpm (`corepack enable`). Email intake also needs Node 24, for n8n.

```powershell
pnpm install
```

```powershell
Copy-Item .env.example .env
```

In `.env`, put your DeepSeek API key in `LLM_API_KEY`, and choose a password of at least 10
characters for each of the three `SEED_..._PASSWORD` values. Then:

```powershell
pnpm db:migrate
```

```powershell
pnpm seed
```

```powershell
pnpm dev
```

Open the address Vite prints (usually http://127.0.0.1:5173) and sign in:

| Email | Role | Password |
|---|---|---|
| `processor@example.test` | Uploads, corrects, submits | `SEED_PROCESSOR_PASSWORD` |
| `manager1@example.test` | Also approves and rejects | `SEED_MANAGER1_PASSWORD` |
| `manager2@example.test` | Also approves and rejects | `SEED_MANAGER2_PASSWORD` |

A manager cannot approve an invoice they uploaded, edited or submitted, which is why there are two.
`pnpm seed` creates only the users whose password is set; running it again with a new value changes that password. A changed password also signs that user out.

The local database (PGlite) can be open in one process at a time: stop `pnpm dev` before running
`db:migrate` or `seed` again. After pulling new code, run `pnpm db:migrate` and then `pnpm seed` first.

## Email intake and notifications

Invoices can also arrive by email: n8n on this computer delivers each PDF attachment to the app, and a
Telegram message is sent when an invoice needs a person. Both are off until set up; see
[docs/email-intake-setup.md](docs/email-intake-setup.md).

## Statistics and export

The Statistics page shows, for the invoices that entered the system between two dates (Malaysian
days), how many there were, the share with problems and the average model cost.

"Export CSV" on the list downloads every invoice matching the current filters, one per row, without
bank accounts.

## Evaluation

`pnpm eval` generates 60 made-up invoices with known answers, reads them with the model set in
`.env`, and writes accuracy, problem detection and cost to `docs/evaluation/<model>.md`. It calls the
real model and costs money: a full run on `deepseek-flash` came to about US$0.02 at peak prices, and
`deepseek-v4-pro` is estimated at under US$0.10. The first report is in
[docs/evaluation/deepseek-flash.md](docs/evaluation/deepseek-flash.md).

- `pnpm eval --limit 3` reads only three, to check the setup for very little. The report is shown, not
  saved to `docs/`.
- `pnpm eval --model deepseek-v4-pro` uses another model.

Each run keeps its invoices, their ground truth and the model's raw answers in `data/eval/`.

## Deployment

The application can run on free plans of Render and Neon, with PDFs kept in the database. See
[docs/deployment.md](docs/deployment.md).

## Looking at the local database

Stop `pnpm dev`, then run `pnpm db:studio` and open https://local.drizzle.studio. Money is stored in
sen and quantities in thousandths. Changes made there skip the checks and the audit log.

## Sample invoices

```powershell
pnpm samples
```

Upload the files in `data/samples` in order.

| File | Expected result |
|---|---|
| `1-clean.pdf` | Ready |
| `2-overcharge.pdf` | Unit price differs from the PO; purchase order over-billed |
| `3-wrong-account.pdf` | Bank account not registered |
| `4-duplicate.pdf` | Duplicate invoice number |
| `5-scan.pdf` | Needs review: no readable text (the model is not called) |
| `6-not-received.pdf` | More billed than received |

Approving `1-clean.pdf` uses up what was received on its purchase order, so the other invoices on
that order are then flagged too.

Invoice text is sent to the model provider. Use made-up data only; see [docs/SDD.md](docs/SDD.md) section 9.4.

## Checks

| Command | What it does |
|---|---|
| `pnpm test` | All tests. Uses in-memory PGlite; concurrency tests are skipped |
| `pnpm typecheck` | Type check |
| `pnpm lint` | Lint |

With `TEST_DATABASE_URL` pointing at a PostgreSQL server, the tests run there and include the
concurrency tests. CI does this.
