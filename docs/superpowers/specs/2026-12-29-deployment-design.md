# Deployment: design

Phase 4, part 4. Implements SDD 13.

## Intent

The system can be used at a public web address, at no monthly cost apart from model calls, with
made-up data only.

## Approaches

| Approach | Trade-off |
|---|---|
| Render, Neon and Cloudflare R2 | PDFs in object storage as first planned; R2 needs a payment method |
| **Render and Neon, PDFs in the database (chosen)** | Two accounts and no card for storage; the database holds 1 GB in all |
| A small rented server | Never sleeps and can run email intake; costs money and needs upkeep |

The user chose the second because they do not want to add a card to Cloudflare.

## Design

- **One service.** The Render free web service serves the API and the built web pages. Neon Free holds
  the data. Both in the Singapore region if offered.
- **PDFs.** With `STORAGE_DIR=db`, files are kept in a new table, apart from the invoice rows, so that
  lists do not load them. Local use keeps writing to a folder. Files already on a developer's machine
  are not moved; the online system starts empty.
- **Reachable.** The server listens on the address given by `HOST`; without it, only on the machine
  itself, as now.
- **Behind a proxy.** The sign-in limit counts by the visitor's address, not the proxy's, and by
  account and address together, so one person's wrong passwords cannot lock anyone else out.
- **Database sleeps.** Neon drops idle connections when it pauses. The server must survive that and
  reconnect.
- **Start.** Each start applies migrations, loads the sample suppliers, orders and receipts, sets the
  account passwords from the settings, then serves. All of these are safe to repeat.
- **Settings.** `render.yaml` describes the service. Secrets (database address, model key, account
  passwords, Telegram) are typed into Render by the user and never committed.
- **Releases.** A push to `main` deploys, after CI passes.

## Access and cost

The address is public but there is no public demo account: only people the user gives a password can
sign in, since uploads spend the user's model credit. The user sets a spending limit at the model
provider. Passwords have at least 10 characters.

## Limits

- After 15 minutes without visitors the service sleeps; the next visit waits about a minute, and
  notifications wait until then. No pinging to keep it awake: that would use up the database's free
  compute.
- 1 GB holds the data and the PDFs together. Uploads are refused at 700 MB of PDFs.
- No backups beyond what Neon's free plan gives. The data is made up.
- Email intake: n8n stays on the user's machine and is pointed at the public address. A sleeping
  service may make its first delivery time out; this is checked when it is set up.

## Who does what

The work here: code, `render.yaml`, step-by-step instructions, and checks of the live site's pages
that need no password. The user: creates the Render and Neon accounts, connects the repository,
types the secrets, and signs in to try it.

## Documents

SDD 13 and the PRD's storage line change to say PDFs are kept in the database; the README gets the
deployment steps.

## Tests

Database storage (put, get, the same file twice, an unknown key), the settings (`HOST`,
`STORAGE_DIR=db`, proxy), the sign-in limit behind a proxy, and surviving a dropped database
connection. A local production-mode start against PostgreSQL is not possible on this machine; CI runs
the storage tests there.

## To confirm while planning

Render's current blueprint settings for the free plan, regions, how it runs pnpm, and how many proxy
hops it adds.
