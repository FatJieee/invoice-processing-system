# Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** The system runs on a Render free web service with Neon, with PDFs kept in the database.

**Architecture:** One service serves the API and the built web pages. A second `FileStorage` keeps
files in a table. `render.yaml` describes the service and its start applies migrations and seed data.

**Tech Stack:** existing; Drizzle `customType` for `bytea`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-29-deployment-design.md`

## Global Constraints

- Branch `phase4-deployment`. No merge or push without the user's consent.
- Never read `.env`. No secret or real account in any committed file.
- Local use behaves as before when the new settings are absent.
- Code, comments, documents and commit messages in English; nothing calls this a learning or portfolio project.
- Stop `pnpm dev` and `pnpm n8n` before the full `pnpm test`.

## Review Focus

- One visitor's wrong passwords never lock out another, and a forged `X-Forwarded-For` does not get
  round the limit (Task 2).
- A database that drops idle connections does not end the process (Task 2).
- A restart changes nothing a user did: invoices, decisions and files stay (Tasks 1, 3).
- A start with a missing setting fails with its name, not with a half-working site (Task 2).
- No setting's value, above all the database address, is written to the log (Task 2).

---

### Task 1: Files in the database

**Files:** Modify `packages/db/src/schema.ts`; create the migration with
`pnpm --filter @ips/db generate`; create `apps/api/src/storage/database.ts`, `database.test.ts`;
move `SAFE_KEY` checking into `apps/api/src/storage/key.ts` for both.

**Interfaces:**
- Table `files`: `key text primary key`, `bytes bytea not null`, `createdAt timestamptz default now`.
- `databaseStorage(db: Db): FileStorage`.

- [ ] Tests: what is put is got back byte for byte, including zero bytes; the same key twice keeps the
      first and does not fail; an unknown key rejects; a key with `..` is refused. Run
      `pnpm vitest run apps/api/src/storage`; expected FAIL.
- [ ] Implement; expected PASS.
- [ ] Commit `feat(api): keep files in the database`.

### Task 2: Settings for a hosted server

**Files:** Modify `apps/api/src/config.ts`, `server.ts`, `app.ts`, `listen.ts`,
`packages/db/src/client.ts`; tests beside each.

**Interfaces:**
- `Config.storageDir: string | null` (null when `STORAGE_DIR=db`), `Config.host: string`
  (`HOST`, default `127.0.0.1`), `Config.trustProxy: number` (`TRUST_PROXY`, default 0; anything but a
  whole number of 0 or more is refused).
- `allowedOrigins` and `appBaseUrl` fall back to `RENDER_EXTERNAL_URL` when their own settings are empty.
- `AppDeps.trustProxy?: number` sets Express `trust proxy`; `listen(app, port, host)`.
- `createPool(url: string): pg.Pool` with an `error` listener that logs the error's name only.

- [ ] Tests: each setting and default; with one trusted proxy, 20 failures from one forwarded address
      leave another able to sign in; with none, the header is ignored; a pool `error` event does not
      throw. Run `pnpm vitest run apps/api packages/db`; expected FAIL.
- [ ] Implement; `server.ts` chooses `databaseStorage` when `storageDir` is null. Expected PASS.
- [ ] Commit `feat(api): settings for a hosted server`.

### Task 3: Render description and instructions

**Files:** Create `render.yaml`, `.node-version` (`22`), `docs/deployment.md`, `scripts/render.test.ts`;
modify `apps/api/package.json` (`"start": "tsx src/server.ts"`), `vitest.config.ts` (include
`scripts/**/*.test.ts`), `.env.example`, `README.md`, `docs/SDD.md` section 13, `docs/PRD.md` storage
line.

**Interfaces:** `render.yaml` has one service: `type: web`, `runtime: node`, `plan: free`,
`region: singapore`, `autoDeployTrigger: checksPass`, `healthCheckPath: /`,
`buildCommand: pnpm install --frozen-lockfile --prod=false && pnpm --filter @ips/web build`,
`startCommand: pnpm db:migrate && pnpm seed && pnpm --filter @ips/api start`; variables
`NODE_ENV=production`, `HOST=0.0.0.0`, `STORAGE_DIR=db`, `TRUST_PROXY=1`, `LLM_PROVIDER`,
`LLM_BASE_URL`, `LLM_MODEL`; `sync: false` for `DATABASE_URL`, `LLM_API_KEY`, the three
`SEED_*_PASSWORD`, the two `TELEGRAM_*` and `INGEST_API_KEY`.

- [ ] Test: every name `loadConfig` requires and the three seed passwords are in `render.yaml`, and no
      secret has a `value`. Expected FAIL, then PASS.
- [ ] `docs/deployment.md`: create Neon (Singapore) and copy the connection string; create the Render
      Blueprint from the repository; type the secrets; set a spending limit at the model provider;
      check the first deploy, signing in, uploading a sample, and that wrong passwords on one network
      do not block another; what to do if the build cannot find pnpm or the check fails.
- [ ] Start the server once with `STORAGE_DIR=db`, `HOST`, `TRUST_PROXY` against an in-memory database
      and fake extractor; upload a sample and open its PDF in the browser.
- [ ] Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm --filter @ips/web build`; all exit 0.
- [ ] Commit `feat: deploy to Render`.

## After the plan

Render deploys `main`, so merge and push need the user's consent first. Then the user follows
`docs/deployment.md`. Two things are only known on the first deploy: that Render runs the build with
pnpm, and how many proxies it puts in front (`TRUST_PROXY`).
