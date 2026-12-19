# Review of the 19 Dec 2026 scan (ai-vuln-scanner)

Scan of the local copy: 0 critical, 1 high, 18 medium, 27 low. Every finding was checked against the
code. **3 were real and are fixed; the rest are false alarms or intended behaviour**, explained below
so the next scan is easy to compare.

## Fixed

| Finding | What was wrong | Fix |
|---|---|---|
| postcss@8.4.31: 4 known vulnerabilities (medium) | Old PostCSS bundled inside Next.js 15 | `overrides` in `package.json` forces postcss 8.5.35. `npm audit`: 0 vulnerabilities. |
| User-controlled URL fetched by the server, SSRF (medium) in `src/lib/scam/safeFetch.ts` | The private-network check ran *before* the request, and the request looked the name up again, so a fast DNS change could slip through (DNS rebinding). Webhooks had the same gap. | New `src/lib/net/publicRequest.ts` does the check *inside the connection's own DNS lookup*, so the address checked is the address connected to. Used by the store scanner and webhooks. Blocks 127/8, 10/8, 172.16/12, 192.168/16, 169.254/16 (cloud metadata), 100.64/10, 0/8, IPv6 local ranges and names like localhost. |
| Math.random() used for something security-sensitive (medium) in `IrisScanDemo.tsx` | Only a visual demo pattern, but no reason not to use proper randomness | `crypto.getRandomValues` |

Small improvements made alongside:
- `src/app/api/auth/passkey/[action]/route.ts`: a failed "new device added" alert is now logged instead of ignored.
- `src/app/dashboard/security/SecurityCenter.tsx`: checks the server's answer before using it.
- `src/lib/partner/spec.ts`: the example webhook secret now reads `whsec_<shown once: store it securely>` so it can't be mistaken for a real one.
- `integrations/investec/main.js`: comment explaining the deliberately un-awaited request.

## False alarms (no change needed)

| Finding | Why it's not a problem |
|---|---|
| HIGH: hardcoded JWT/session secret, `spec.ts:398` | It was a shortened example in the API docs (`whsec_k3Jq…`), not a key. Now clearly a placeholder. |
| "API route changes data with no visible auth check": admin/investec, admin/messages | Both call `adminAccess()` (allow-listed email plus a recent fingerprint/Face ID check) and check the request comes from the site itself. The scanner doesn't see checks in helper functions. |
| … cron/checkins, cron/webhooks | Protected by a 32+ character secret header, compared in constant time (`src/lib/cron.ts`). Wrong secret: 404. |
| … guardian | Requires the guardian's secret link token (stored only as a hash), plus rate limits. |
| … contact, partner/signup, scan-store | Public by design (contact form, free sandbox sign-up, free store scanner), each rate-limited; the contact form also has a hidden spam trap and a minimum fill time. |
| … pay/[code], pos | Public by design: a pay link or till code is meant to be used by someone without an account (like a PayShap request). Prototype money only; with real money, payments would come from bank rails. |
| … push | Calls `lockedResponse()`: the app must be unlocked. |
| Client component reads a server-only secret, `DevConsole.tsx:134` | That line is inside a code sample *shown to developers* (a string), telling them to keep the key on their server. |
| Hardcoded secret, `login/page.tsx:137` | The word `current-password` (a browser autofill hint). |
| Promise used without await, `investec/main.js:44` | Deliberate: the request races a timeout so a slow CoveyPay never holds up a card payment. Tested ("CoveyPay slow: approved at the 1.5 s cut-off"). |
| User input in a Supabase `.or()`, `webhooks.ts` | The value is a timestamp made on the server, never user input. |
| JSON.parse without try/catch, `scam/scan.ts:350` | It is inside a try/catch (the whole AI-audit function); a bad answer falls back to the rule-based checks. |
| Circular imports (contact admin/store, partner safety/check-in) | Type-only import in one direction, and a lazy `import()` in the other; nothing runs at load time. |
| Array index as React key (6) | The lists are built once from fixed text and never reordered, which is the case where index keys are fine. |
| Empty catch blocks (14) | Mostly saving small preferences in the browser, which fails in private browsing; ignoring that is intended. The one that mattered (passkey alert) now logs. |
| fetch without checking `res.ok` (3) | In the test script, and in the liveness check where any non-success answer already counts as "not verified". |

## Still open (known, not from this scan)

1. Webhook signing secrets are stored as plain text in the database (needed to sign); protected by Row Level Security and the server-only key. Could add encryption with a server key.
2. Database in Stockholm; partners may require South African hosting.
3. Google Safe Browsing is licensed for non-commercial use; switch to Google Web Risk before charging.

## Fixed after the scan (19 Dec 2026)

- **Rate limits are shared by all server instances.** They used to be kept in each instance's memory, so
  on Vercel a "10 a minute" limit was really 10 per instance. Counts now live in the database
  (`rate_hit` in `supabase/rate_limits.sql`, atomic, sliding window). IP addresses are stored only as
  keyed hashes. If the database can't be reached, each instance falls back to its own memory limit.
- **Face-check (liveness) results can't be replayed on another instance.** The "already used" check moved
  from per-instance memory to the database (`use_token_once`).

## Added: honeypots and tripwires (19 Dec 2026)

Adapted from the honeypot / shadow-block migrations used on other sites (`supabase/security_traps.sql`,
`src/lib/security/traps.ts`). **Your next scan will flag these on purpose**: they are decoys.

- **Database decoys** reachable with the public sign-in key: functions `admin_export_users`,
  `get_all_wallets`, `get_all_payments`, `export_database`, `list_api_keys`, and a fake credentials
  view `api_credentials`. Calling any of them logs the caller and blocks their IP (and signed-in
  account). Expected scanner/advisor notes: "security definer function executable by anon" and
  "security definer view". That is the point; they only write a log row.
- **Canary key**: reading the view itself can't be logged (the database API runs reads read-only), so the
  real wire is the key it hands out: the fake credentials view returns a `cps_live_…` key kept in Supabase Vault (not in
  this code). Anyone who *uses* it on the Safety API trips a second wire. The app only knows its SHA-256
  (`HONEYTOKEN_KEY_SHA256`).
- **Decoy API routes**: `/api/admin/export-users`, `/api/internal/keys`, `/api/debug/env`, listed in
  robots.txt as a lure. Expected scanner note: "route with no auth check".
- **Shadow block** (enforced by the app, since the app uses the service role): a blocked caller gets a
  1–2 s delay and "Something went wrong. Please try again in a moment." IPs: 24 hours, public endpoints
  only (mobile networks share IPs). Accounts: until an admin lifts it, on signed-in endpoints.
- **Never blocked**: Safety PIN / duress, guardian alerts, check-in, the partner Safety API, sign-in.
- **Alerts**: a digest email to `CONTACT_TO_EMAIL` at most every 15 minutes for database trips, the
  canary key and signed-in accounts (anonymous decoy-route hits from internet scanners are logged only).
- **Admin**: `/admin/security` lists trips and blocks, with Unblock buttons. Events are kept 90 days.

## Second scan (19 Dec 2026, 12:36): 0 critical, 0 high, 14 medium, 18 low

Down from 1 high, 18 medium, 27 low. What's left, and what was done:

| Finding | Result |
|---|---|
| postcss@8.4.31 (medium) | **False alarm.** The installed version is 8.5.35 (`npm ls postcss`, `npm audit`: 0). The scanner reads the line in `package-lock.json` where Next.js *asks* for 8.4.31; only Next.js 16 asks for a fixed version. Next.js was still updated 15.5.29 → 15.5.31 (latest 15.x patch). |
| Supabase `.or()` string (medium) | **Removed**: the retry query is now two plain queries. |
| Circular imports (2, low) | **Removed**: shared contact types moved to `src/lib/contact/types.ts`; the check-in sweep gets the partner handlers from the cron route instead of importing them. |
| Empty catch blocks (5, low) | **Fixed where it mattered**: copy/share failures now tell the person (a cancelled share menu isn't an error); the lock screen now stays locked with "Couldn't reach CoveyPay" if its status check fails, instead of looking unlocked (the server enforced the PIN either way). |
| JSON.parse in `scan.ts`, fetch without `res.ok` in the liveness check (low) | **Hardened** (own try/catch; `res.ok` checked). |
| Array index keys in the store scanner (2, low) | **Fixed**: keyed by finding. The other 4 are fixed text split once, where index keys are correct. |
| "No auth check" on 8 routes, `DevConsole` code sample, `current-password`, Investec `fetch` without await, SSRF pattern in `safeFetch.ts` | **False alarms**, unchanged; see the first table above. |

## Third scan (19 Dec 2026, 13:07): 0 critical, 1 high, 11 medium, 5 low

| Finding | Result |
|---|---|
| HIGH: hardcoded secret, `src/lib/rateLimit.ts:34` | **Real (but not a leak), fixed.** The salt for hashing IPs in the rate-limit table fell back to other secrets (`CRON_SECRET`, the service key) and finally to a fixed word. Now it has its own value, `RATE_LIMIT_SALT` on Vercel, with no fallback: without it, limits are counted per instance and no IPs are stored. |
| postcss | Gone (a clean `npm ci` folder). |
| Everything else | Same false alarms as above. The decoy routes appear in the route map (`/api/admin/export-users`, `/api/internal/keys`, `/api/debug/env`) as intended. `/api/admin/security` is protected by `adminAccess()` like the other admin routes. |

## Where the admin lock is (checked 19 Dec 2026)

The scanner flagged the admin routes as "no auth check" because the lock is in a helper, not in `middleware.ts` (that file only refreshes the sign-in session; it blocks nothing).

- Lock: `adminAccess()` in `src/lib/admin/auth.ts`: signed in, email in `ADMIN_EMAILS`, and a recent fingerprint/face check. `ADMIN_DEMO=1` works only with no database and is not set on Vercel.
- Called at the top of: `src/app/api/admin/investec/route.ts:15`, `src/app/api/admin/messages/[id]/route.ts:17`, `src/app/api/admin/security/route.ts:12`.
- Live test without signing in: all three answer 401 (also with a faked Origin header); `/admin/security` sends you to the login page.
- Not admin routes: `/api/guardian` (secret link token, 20+ characters, stored hashed, rate-limited), `/api/push` (your own session; refused while locked), `/api/pos`, `/api/scan-store`, `/api/partner/signup`, `/api/pay/[code]` (public on purpose).

## Fourth scan (19 Dec 2026, 13:45): 0 critical, 0 high, 2 medium, 5 low

The scanner now recognises the helper ("9 routes … call an imported auth helper"). What's left is expected:
- DevConsole `process.env.COVEYPAY_SAFETY_KEY`: inside the copy-paste code example shown to partners, not code that runs.
- `integrations/investec/main.js:45`: the fetch is raced against a timeout on purpose and awaited on the next line.
- Index keys: static text split into pieces that never reorder, and the fixed iris-scan bars.
- `simulate.mjs`: a test script against its own mock server.

## Open item before real money

`/api/pay/[code]` credits the link owner's (simulated) wallet as soon as the form is sent. In a live version, credit only once the bank or PayShap confirms the payment arrived, or anyone could fake incoming payments.
