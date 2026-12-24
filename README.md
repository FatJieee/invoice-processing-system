# Invoice Processing & Approval System

AI reads supplier invoices, code checks them, a person approves them.

Current state: upload, extraction and verification. There is **no login yet**, so the server listens on
`127.0.0.1` only and must not be exposed to a network.

## Setup

Needs Node 22.13 or later and pnpm (`corepack enable`).

```powershell
pnpm install
```

```powershell
Copy-Item .env.example .env
```

Put your DeepSeek API key in `.env` as `LLM_API_KEY`. Then:

```powershell
pnpm db:migrate
```

```powershell
pnpm seed
```

```powershell
pnpm dev
```

Open the address Vite prints (usually http://127.0.0.1:5173).

The local database (PGlite) can be open in one process at a time: stop `pnpm dev` before running
`db:migrate` or `seed` again.

## Sample invoices

```powershell
pnpm samples
```

Upload the files in `data/samples` in order.

| File | Expected result |
|---|---|
| `1-clean.pdf` | Ready |
| `2-overcharge.pdf` | Unit price differs from the PO |
| `3-wrong-account.pdf` | Bank account not registered |
| `4-duplicate.pdf` | Duplicate invoice number |
| `5-scan.pdf` | Needs review: no readable text (the model is not called) |

Invoice text is sent to the model provider. Use made-up data only; see [docs/SDD.md](docs/SDD.md) section 9.4.

## Checks

| Command | What it does |
|---|---|
| `pnpm test` | All tests. Uses in-memory PGlite; concurrency tests are skipped |
| `pnpm typecheck` | Type check |
| `pnpm lint` | Lint |

With `TEST_DATABASE_URL` pointing at a PostgreSQL server, the tests run there and include the
concurrency tests. CI does this.
