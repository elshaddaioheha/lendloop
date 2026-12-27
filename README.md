# LendLoop

**Borrow what you need. Lend what you don't.**

A neighborhood tool-lending board. Neighbors list tools, ask to borrow them for a date range, and get automated notifications and overdue reminders through n8n.

Built with Next.js (App Router), Clerk, Convex, n8n and TypeScript.

## What it does

- **Public page:** the tagline, a read-only list of tools (name and category only, no owner details) and a sign-in button.
- **Signed-in users:** list, edit and delete their own tools; browse all tools with availability and a category filter; request a tool for a date range; approve or decline requests on their own tools; mark a loan as returned. Views: All tools, My listings, My requests, Incoming requests.
- **Admins:** remove any listing, see all loans, and mark a lender as a Trusted Lender.
- **Automation (n8n):** a webhook workflow notifies the right person when a request is created, approved, declined, cancelled or returned; a daily workflow reminds borrowers about overdue loans and writes the result back to Convex. Each loan shows its recent automation activity ("Overdue reminder sent 2 days ago").

## Architecture

```
Browser (Next.js App Router, client components)
   │  Clerk session ──► Clerk JWT ("convex" template)
   ▼
Convex
   ├─ queries / mutations     every one starts with requireUser / requireAdmin
   ├─ scheduler ──► automation.sendLoanEvent (action)
   │                  └─ signed POST ──────────────────────────► n8n: loan event notification
   └─ HTTP actions (convex/http.ts)                                     │
        ├─ POST /n8n/overdue-loans      ◄── signed ── n8n: daily overdue reminders
        └─ POST /n8n/automation-events  ◄── signed ── both workflows write back
                                                     n8n: error handler ◄── any failed run
```

| Path | What lives there |
| --- | --- |
| `app/` | Pages: `/`, `/tools`, `/my/listings`, `/my/requests`, `/my/incoming`, `/admin` |
| `components/`, `lib/` | Small UI pieces and formatting helpers |
| `proxy.ts` | Clerk route protection (UI convenience only) |
| `convex/schema.ts` | `users`, `tools`, `loans`, `automationEvents` |
| `convex/lib/auth.ts` | `requireUser`, `requireAdmin` |
| `convex/tools.ts`, `loans.ts`, `admin.ts` | Business logic and access control |
| `convex/automation.ts` | Outgoing webhook with retries, idempotent event recording, overdue query |
| `convex/http.ts` | Signed endpoints for n8n |
| `convex/lib/signing.ts` | HMAC-SHA256 sign/verify with a timestamp window |
| `n8n/workflows/` | Exported workflow JSON (no secrets inside) |
| `convex/lendloop.test.ts` | Access-control, idempotency and signature tests |

### Loan lifecycle

`pending` → `approved` → `returned`, or `pending` → `declined` / `cancelled`. Approving checks that no other approved loan overlaps the dates. A tool shows as "On loan" while it has an approved loan that has started.

## Local setup

Prerequisites: Node 20+, Docker, a Clerk account, a Convex account, and a tunnel (for example `cloudflared` or `ngrok`) so Convex's cloud can reach your local n8n.

### 1. App, Clerk and Convex

```bash
npm install
npx convex dev            # creates a dev deployment, writes .env.local, keeps running
```

In Clerk: create an application, then **Configure → JWT templates → New → Convex** (keep the name `convex`). Copy the issuer URL.

```bash
cp .env.local.example .env.local   # then add your Clerk keys (keep the Convex lines convex dev wrote)
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
npm run dev                        # http://localhost:3000
```

Sign in once, then make yourself an admin (internal function, callable only from the CLI or dashboard):

```bash
npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
```

### 2. n8n

```bash
cp n8n/.env.example n8n/.env       # fill in the values (openssl rand -hex 32 for each secret)
docker compose up -d
docker compose exec n8n n8n import:workflow --separate --input=/workflows
for id in lendloopErrors01 lendloopNotify01 lendloopOverdue1; do
  docker compose exec n8n n8n publish:workflow --id=$id
done
docker compose restart n8n
```

Open http://localhost:5678 and create the owner account. All three workflows should show as active. The notification and overdue workflows already name **LendLoop: error handler** as their error workflow, and the error handler has to be active for n8n to call it.

Expose n8n and tell Convex where it is, with the same secrets as `n8n/.env`:

```bash
cloudflared tunnel --url http://localhost:5678      # or: ngrok http 5678
npx convex env set N8N_REQUEST_WEBHOOK_URL https://<tunnel-host>/webhook/lendloop-loan-event
npx convex env set CONVEX_TO_N8N_SECRET <same as n8n/.env>
npx convex env set N8N_TO_CONVEX_SECRET <same as n8n/.env>
```

Notifications are mocked: they go to `docker compose logs -f n8n` as `[lendloop] notify …` and `[lendloop] remind …` lines. To run the overdue check now, open the overdue workflow and run it from the **Run now (manual)** trigger.

### 3. Tests

```bash
npm test          # convex-test + vitest, no deployment needed
npm run typecheck
npm run build
```

`convex/lendloop.test.ts` covers ownership checks on tools and loans, admin-only functions, server-side validation, overlap rules, the public page's field list, signature rejection (missing, wrong key, stale timestamp), and idempotent write-backs.

The n8n workflows were run on n8n 2.49.9 against a local stand-in for the two Convex HTTP endpoints that uses the same signing rules:

- a loan event with a wrong signature got 401; a correct one got 202, logged the notification and wrote back a signed event;
- the overdue run reminded once, and a second run the same day found nothing to send;
- with the endpoint down, the write-back retried, the run failed, and the error handler ran.

## Environment variables

| Name | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex client URL (written by `convex dev`) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk frontend key |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk server key, used by `proxy.ts` |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex env | Issuer of the Clerk `convex` JWT template |
| `N8N_REQUEST_WEBHOOK_URL` | Convex env | n8n webhook for loan events. If unset, events are skipped with a log line |
| `CONVEX_TO_N8N_SECRET` | Convex env + `n8n/.env` | HMAC key for Convex → n8n |
| `N8N_TO_CONVEX_SECRET` | Convex env + `n8n/.env` | HMAC key for n8n → Convex |
| `CONVEX_SITE_URL` | `n8n/.env` | Convex HTTP actions base URL (`.convex.site`) |
| `N8N_ENCRYPTION_KEY` | `n8n/.env` | Encrypts n8n credentials at rest |

## Security and data-minimization decisions

**Access control is enforced in Convex, not the UI.** Every public query and mutation begins with `requireUser` or `requireAdmin`, and ownership is checked against the stored row (`tool.ownerId`, `loan.ownerId`, `loan.borrowerId`), never against anything the client sends. "Not found" and "not yours" return the same error so ids can't be probed. `proxy.ts` only stops signed-out visitors from loading app pages.

**Roles live in Convex.** The admin role is a field on the user row, changed only by an internal mutation, so no browser call can grant it. Trusted Lender is a separate flag that only admins can set.

**Input is validated on the server:** enum categories and conditions, trimmed text with length limits, real `YYYY-MM-DD` dates, no past start dates, a 30-day cap, overlap checks on request and approval, and caps on listings per user and pending requests per borrower.

**Signed integration in both directions.** Each request carries `x-lendloop-timestamp` and `x-lendloop-signature: sha256=HMAC(secret, "<timestamp>.<raw body>")`. The receiver recomputes it over the raw bytes, compares in constant time and rejects anything older than five minutes. Each direction has its own secret, so a leaked key can't be used both ways. HTTP bodies over 10 KB are rejected.

**Secrets stay out of code and exports.** Convex reads them from its environment; n8n reads them from the container environment (`$env`). The exported workflow JSON contains no keys. `.env.local` and `n8n/.env` are git-ignored.

**Idempotent write-backs.** Every automation result is recorded under an idempotency key (`notification:<event>:<loanId>`, `overdue_reminder:<loanId>:<day>`). A retried write-back returns `duplicate: true` and changes nothing. The overdue endpoint skips loans whose reminder for today is already recorded, so a rerun doesn't remind twice.

**Failures are visible.** Convex retries the outgoing webhook with backoff (30 s, 1, 2, 4 min); after the fifth failure it records `webhook_delivery_failed` on the loan, which shows in the app. n8n's HTTP and send nodes retry three times, and any failed run goes to the error workflow, which logs a summary with the execution URL.

**Data minimization.**
- Users: a display name and email from Clerk, plus role and Trusted Lender. No phone, address or avatar.
- The public page gets tool name and category only.
- Signed-in users see a lender's display name, never an email. Admin views don't show emails either.
- Webhook payloads carry only the recipient's name and email, the tool name and the dates, never the other party's details.
- The overdue endpoint returns only loans needing a reminder, with the borrower's name and email.
- The webhook verification node drops headers and passes on only the fields later nodes use.

## Running this in production

What I would change before real users:

- **Hosting:** Next.js on Vercel or AWS (Amplify or a container on ECS); Convex production deployment; n8n on n8n Cloud or a managed container with Postgres for its database instead of SQLite, behind HTTPS, without the tunnel.
- **Secrets:** move them to AWS Secrets Manager (or the platform's secret store), rotate on a schedule, and support two active keys during rotation.
- **Real notifications:** replace the mock nodes with an email provider through an n8n credential, with unsubscribe and bounce handling.
- **Observability:** Sentry for the Next.js app and Convex functions, Convex log streaming to Datadog, alerts from the error workflow to Slack or PagerDuty, and an alert when the daily run doesn't happen.
- **Audit trail:** an append-only `auditLog` table for admin actions (removals, role and Trusted Lender changes), and CloudTrail for infrastructure changes.
- **Abuse limits:** rate limiting on mutations and HTTP endpoints (for example the Convex rate-limiter component), and reports or moderation for listings.
- **Webhooks:** an outbox table instead of fire-and-forget scheduling, so every event has a stored delivery status; a replay-nonce store on top of the timestamp window.
- **Roles:** manage admins through Clerk organizations or an admin UI with its own audit log, rather than the CLI.
- **Dates and time zones:** store each user's time zone and compute "overdue" in it rather than UTC.
- **Headers:** add a Content Security Policy that allows only Clerk and Convex origins.
- **CI:** run typecheck, tests and `next build` on every pull request, and deploy Convex from CI with `npx convex deploy`.
- **Data retention:** delete or anonymize old loans and automation events after a set period, and handle account deletion through Clerk webhooks.
