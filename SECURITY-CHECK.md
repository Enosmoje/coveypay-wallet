# CoveyPay: checking for bugs and vulnerabilities on your PC

This folder is the full CoveyPay project as of 19 Dec 2026, with its Git history.
It contains **no passwords or API keys**: those live only in Vercel and Supabase. Keep it that way:
never put real keys in a file you share.

## 1. What you need

- **Node.js 22** (LTS) from https://nodejs.org. Check with `node -v`.
- **Git** from https://git-scm.com (for the history scan).
- Optional, for deeper scans: **Python 3** (for Semgrep) or **Docker**.

Open a terminal (Windows: PowerShell) in this folder for all the commands below.

## 2. Install and build (finds broken code)

```
npm ci
npm run typecheck
npm run lint
npm run build
```

All four should finish without errors. `lint` shows 3 expected warnings in `integrations/investec/main.js`
(`beforeTransaction`, `afterTransaction`, `afterDecline` "never used"): Investec's card system calls those by name. `typecheck` finds type mistakes, `lint` finds common bugs,
`build` proves the site compiles the way Vercel builds it.

## 3. Run it locally (no database needed)

```
copy .env.example .env.local      (Mac/Linux: cp .env.example .env.local)
npm run dev
```

Open http://localhost:3000. With the values in `.env.local` left blank, the app runs in **demo mode**:
data is kept in memory, nothing reaches the real database, and no messages are sent. Good for
clicking through and trying to break things.

## 4. Known-vulnerability check (libraries)

```
npm audit
```

**Expected result (checked 19 Dec 2026): 2 findings, both from the same place.** PostCSS, a CSS tool
bundled inside Next.js 15, has known issues (high and moderate). They affect processing of
*untrusted CSS files*; CoveyPay only processes its own CSS at build time, so the real risk is low.
The fix is upgrading to Next.js 16, a major upgrade that needs its own testing. Don't run
`npm audit fix --force` blindly: it does that upgrade without testing.

## 5. Secret scan (leaked keys in code or history)

Install **gitleaks** (https://github.com/gitleaks/gitleaks/releases, or `winget install gitleaks`), then:

```
gitleaks detect --source . -v
```

Expected: no real secrets. You may see `cps_test_PASTE_YOUR_SANDBOX_KEY_HERE` (a placeholder) and
`cps_test_wrongwrong…` (a deliberately fake key in a test).

## 6. Code security scan (static analysis)

With Python: `pip install semgrep`, or with Docker: `docker run --rm -v "${PWD}:/src" semgrep/semgrep`. Then:

```
semgrep scan --config auto
```

Semgrep flags risky patterns (injection, unsafe redirects, weak crypto). Expect some noise:
check each finding against the code before treating it as a bug.

Also useful: **OSV-Scanner** (https://github.com/google/osv-scanner): `osv-scanner scan -r .`

## 7. Built-in tests you can run

These test the running app, so start it first in its own terminal and leave it running:

```
npm run build
npx next start -p 3100
```

(Mac/Linux, for the webhook test only: `WEBHOOK_ALLOW_INSECURE=1 CRON_SECRET=testsecret_testsecret_testsecret_1234 npx next start -p 3100`.
Windows PowerShell: `$env:WEBHOOK_ALLOW_INSECURE="1"; $env:CRON_SECRET="testsecret_testsecret_testsecret_1234"; npx next start -p 3100`.)

Then, in a second terminal:

| Test | Command | Expected |
|---|---|---|
| Safety API (keys, customers, guardians, duress, spending, limits) | `python tests/partner_api_test.py` | 44 passed |
| Incidents, webhooks, check-in | start `python tests/webhook_receiver.py` in a third terminal, then `python tests/incidents_webhooks_test.py` | 37 passed |
| Investec card code | `node integrations/investec/test/simulate.mjs http://localhost:3100` | all checks pass |

Restart the app between full runs: sandbox sign-ups are limited per network, so a second run
without a restart fails early with "429 Too Many Requests" (that's the limit working).
`WEBHOOK_ALLOW_INSECURE=1` lets webhooks reach your own computer for testing; it is never set on the live site.

## 8. Where to look by hand (the security-sensitive parts)

| Area | Files | What to check |
|---|---|---|
| Sign-in, sessions, lock | `src/lib/security/*`, `src/middleware.ts`, `src/app/api/auth/*` | Session cookies, passkey (fingerprint/Face ID) checks, step-up before sensitive actions |
| Money and wallet | `src/lib/wallet/*`, `src/app/api/wallet`, `src/app/api/pay`, `src/app/api/receive` | Amounts in whole cents only, no negative amounts, balance checks |
| Safety PIN / duress | `src/lib/safety/*`, `src/app/api/safety` | Safety mode looks normal to an attacker; can't be turned off under duress |
| Partner Safety API | `src/lib/partner/*`, `src/app/api/partner/*` | Keys stored only as hashes, one partner can't see another's data, rate limits |
| Webhooks | `src/lib/partner/webhooks.ts` | Only public HTTPS addresses (SSRF), signatures, retries |
| Store scanner | `src/lib/scam/safeFetch.ts`, `src/lib/scam/scan.ts` | Fetching user-supplied URLs without reaching private networks |
| Guardian links | `src/app/api/guardian`, `src/app/guardian/*` | Tokens are long, random and stored as hashes |
| Email in / admin | `src/lib/contact/*`, `src/app/api/inbound`, `src/lib/admin/*`, `src/app/admin/*` | Webhook signature check, admin needs allow-list + recent passkey |
| Scheduled jobs | `src/lib/cron.ts`, `src/app/api/cron/*` | Secret header compared safely |
| Database | `supabase/*.sql` | Row Level Security on every table, no access for anon users |

## 9. Known limitations (already found; not yet fixed)

1. **PostCSS inside Next.js 15** (see step 4).
2. **Webhook address check:** the address is checked for private networks just before sending, but
   the send looks it up again, so a fast DNS change could slip through (DNS rebinding). Fix: connect to
   the already-checked IP address.
3. **Webhook signing secrets are stored as plain text** in the database (they must be readable to sign).
   They're protected by Row Level Security and the server-only key; encrypting them with a server
   key would add a layer.
4. **Database location:** Supabase runs in Stockholm (EU). Partners may require South African hosting.
5. **Google Safe Browsing** is licensed for non-commercial use; switch to Google Web Risk before charging.

## 10. If you find something

Note the file, the steps to reproduce, and what you expected. Don't test against the live site
(coveypay.co.za) with real attacks: use the local copy from step 3.
