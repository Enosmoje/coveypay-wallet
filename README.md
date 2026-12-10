# CoveyPay: ZAR Virtual Card Wallet + Scam Shield (prototype)

Clickable fintech prototype for South Africa: hold rands, pay local (ZAR) and US (USD) stores with virtual cards, and scan every store for scams before you pay. Everything runs on **free** services and works with **zero configuration** (demo mode).

| Page | What it does |
|---|---|
| `/` | Landing page with a live **Try Scam Scanner Free** widget and **Launch Wallet Demo** |
| `/dashboard` | ZAR balance, today/month spend, **SARB R2m allowance tracker**, Add ZAR (PayShap / Instant EFT / bank transfer), **live USD→ZAR estimator**, dual-currency transaction feed |
| `/dashboard/cards` | Metallic virtual cards, reveal PAN/CVV (needs fingerprint or face), freeze, USD toggle, monthly limit slider, **single-use burnable cards** (optionally locked to one store) |
| `/dashboard/scanner` | **Scam Shield**: trust score 0-100, SAFE / CAUTION / DANGER, findings, smart action button |
| `/dashboard/security` | Fingerprint / Face ID (passkeys), live face scan, eye scan, iris demo |
| **Test purchase** (top bar) | Checkout simulator tying it all together |

## Payment rules (checkout simulator)

In order: card burned → frozen → USD toggle off → Scam Shield **DANGER** (blocked) → **CAUTION** store needs a single-use card → store lock → card cap / monthly limit → SARB allowance → balance. Then **step-up**: USD payments, R 2,000+ and CAUTION stores need a fingerprint / Face ID or face scan within the last 15 min. Single-use cards **burn** after one approved payment. Every attempt (including declines) lands in the ledger.

Money is always **integer cents**; FX uses an integer micro-rate and BigInt maths (`src/lib/wallet/rules.ts`). FX fee: 2%.

## Scam Shield pipeline (`POST /api/scan-store`)

1. **Address & SSL:** HTTPS, raw IPs, look-alike characters, risky TLDs (.shop, .store, .top…), hyphen stuffing, brand impersonation & typosquats (`nike-factory-sale-za.shop`, `takea1ot.com`), bargain words.
2. **Domain age (RDAP):** `rdap.org`; < 60 days is high risk.
3. **Google Safe Browsing:** when `GOOGLE_SAFE_BROWSING_API_KEY` is set (free).
4. **Storefront audit (free, rule-based):** countdown/pressure tactics, 70%+ discounts, missing contact / returns / privacy pages, EFT/crypto-only payment, cloned branding in the title.
5. **Optional Claude audit:** when `ANTHROPIC_API_KEY` is set (paid, optional).

Server-side page fetching is SSRF-protected (DNS check, no private IPs, redirect re-checks, size + time limits) and rate-limited.

## Security module

| Check | How | Cost |
|---|---|---|
| Fingerprint / Face ID | Passkeys (WebAuthn, SimpleWebAuthn). Only a public key reaches the server. | Free |
| Face liveness | MediaPipe in the browser; server picks 3 random moves, signs the challenge, checks order and timing. | Free |
| Eye liveness | Blink twice, then follow a dot with eyes only (head turns are coached and don't count). | Free |
| Iris scan | **Simulated demo animation**; webcams can't identify irises. | Free |

## Run locally

```bash
npm install
npm run dev     # http://localhost:3000
```

Camera and passkeys need HTTPS or `localhost`.

## Deploy free (Vercel Hobby)

1. vercel.com → Add New → Project → **Import** `coveypay-wallet` → Deploy.
2. Settings → Environment Variables → add `SESSION_SECRET` (32+ random characters) → Redeploy.

Optional free keys: `GOOGLE_SAFE_BROWSING_API_KEY` (Google Cloud console), `EXCHANGERATE_API_KEY` (exchangerate-api.com, otherwise the free open endpoint is used). See `.env.example`.

## Accounts (Supabase) and demo mode

Two ways to use the app, side by side:

- **Demo mode** (no sign-in): each browser gets its own R 5,000 wallet in compressed, HMAC-signed, httpOnly cookies (`src/lib/wallet/store.ts`). Nobody can edit their own balance. **Reset demo** starts over.
- **Accounts** (sign in at `/login`, email + password via Supabase Auth): the wallet lives in Postgres (`src/lib/wallet/dbStore.ts`) and follows you across devices.

How accounts are kept safe:
- The browser never touches the tables: every table has RLS on and **no** grants for `anon` / `authenticated`. Only the Next.js server reads and writes, using the service-role key.
- Every change is saved by one SQL function, `save_wallet_state()`, in a single transaction with a **version check**, so two tabs can't double-spend.
- `ledger_entries` is **append-only** (a trigger blocks updates).
- Burned cards can't be un-burned, even by a buggy save.

Schema: `supabase/schema.sql` (already applied to the CoveyPay Supabase project).

Env vars: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key) and `SUPABASE_SERVICE_ROLE_KEY` (secret key, server only). Accounts switch on only when all three are set; `/api/health` shows the status.

In Supabase → Authentication → URL Configuration, set **Site URL** to your Vercel address and add `https://<your-site>/**` to **Redirect URLs** so email confirmation links come back to the app.

## Install as an app + notifications

- **Installable (PWA):** `src/app/manifest.ts`, icons in `public/icons`, service worker `public/sw.js` (offline page; never caches API/money data). Android/desktop Chrome get an **Install app** button; iPhone gets Share → Add to Home Screen instructions.
- **Push notifications (Web Push, free):** turn on per device in **Security → Notifications**. Sent for approval requests (to your *other* devices), receipts, declines, Scam Shield blocks, top-ups and card security alerts (unfreeze, replace, details viewed, new fingerprint device). Accounts store devices in `push_subscriptions`; the demo uses a signed cookie.
- **Approve from another device:** the "Approve R X at Y?" notification opens `/dashboard/approve`; the device you're shopping on updates by itself.
- iPhone: notifications only work from the installed app (iOS 16.4+).

## Honest limits (read before showing a bank)

- Card numbers are **simulated** (Luhn-valid test-style numbers); no real card network is involved.
- Browser-side liveness stops replays and photos, but a production KYC flow should use a certified provider (e.g. Smile ID, iProov). Face liveness proves a live person, not *which* person; identity comes from the passkey.
- Scam Shield is a risk score, not a guarantee. `.co.za` domain ages aren't always available over RDAP.
- Exchange rates from the free endpoint update daily ([Rates by Exchange Rate API](https://www.exchangerate-api.com)).

Prototype Mode: Simulated ZAR balances & virtual cards for demonstration purposes.
