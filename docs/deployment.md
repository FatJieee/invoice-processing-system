# Deployment

One free Render web service runs the application; a free Neon database holds the data and the PDFs.
Use made-up data only.

## Before you start

- The code to deploy is on `main` and its CI run has passed.
- At the model provider, set a monthly spending limit.
- Choose a password of at least 10 characters for each of the three users. Do not reuse one.

## 1. Database (Neon)

1. Sign up at https://neon.com and create a project in the Singapore region.
2. Copy its connection string. It starts with `postgresql://` and holds the password: treat it as a secret.

## 2. Service (Render)

1. Sign up at https://render.com and connect the GitHub account that holds the repository.
2. Create a new **Blueprint** from the repository. Render reads `render.yaml`.
3. Type the values it asks for:

| Setting | Value |
|---|---|
| `DATABASE_URL` | the Neon connection string |
| `LLM_API_KEY` | the model provider's key |
| `SEED_PROCESSOR_PASSWORD`, `SEED_MANAGER1_PASSWORD`, `SEED_MANAGER2_PASSWORD` | the three passwords |
| `TRUST_PROXY` | `3`, the number that has worked on Render; checked in step 3 |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | optional; empty keeps notifications unsent |
| `INGEST_API_KEY` | optional; at least 32 random characters turns email intake on |

4. Deploy. The log should end with `API on http://0.0.0.0:...`.

Render asks for these values only when the Blueprint is first created. To add or change one later, use
the service's **Environment** page.

## 3. Check

1. Open the service's address and sign in as `manager1@example.test`.
2. Upload a sample invoice (`pnpm samples` writes them to `data/samples`), wait for it to be read and
   open its PDF.
3. Check that the server sees real visitors' addresses, which the sign-in limit depends on. While
   signed in, open `/api/auth/address` on the service, and compare it with your public address as a
   "what is my IP" site shows it.
   - If they differ (Render may have changed its setup), raise `TRUST_PROXY` by one on the Environment page, let it redeploy and look again.
   - Stop as soon as they match. A higher value than needed lets a visitor pretend to be someone else.

## If the deploy fails

- `pnpm: command not found`: put `corepack enable && ` in front of both the build and the start command.
- `Missing environment variable ...`: add that setting in Render.
- `The password for ... must have at least 10 characters`: change that password.
- `DATABASE_URL is not a valid database address`: copy the connection string again.

## Email intake

n8n stays on your own machine. In the imported workflow, change the delivery address from
`http://127.0.0.1:3000/api/ingest` to the service's address followed by `/api/ingest`, and use the same
`INGEST_API_KEY`. A sleeping service takes about a minute to answer, so send one test email while it is
asleep and check that the invoice arrives.

## Limits

- After 15 minutes without visitors the service sleeps; the next visit waits about a minute, and
  notifications wait until then. Do not ping it to keep it awake: that uses up the database's free
  compute.
- The database holds 1 GB in all. Uploads are refused once the PDFs reach 700 MB, so that the rest keeps
  working.
- Neon's free compute lasts about 400 hours a month. The database cannot pause while the service is
  awake, so constant visitors, bots included, can use it up; the site then stops until the next month.
  Watch the usage in Neon.
- Releases: a push to `main` deploys once CI has passed.
