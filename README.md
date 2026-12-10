# CoveyPay: ZAR Virtual Card Wallet + Scam Shield (prototype)

Clickable fintech prototype for South Africa. **Built so far: the Security module** (`/security`):

| Check | How it works | Cost |
|---|---|---|
| **Fingerprint / Face ID** | Passkeys (WebAuthn) via [SimpleWebAuthn](https://simplewebauthn.dev). The phone's secure chip checks the finger/face; the server only stores a public key. | Free |
| **Face liveness** | [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) runs in the browser. The server picks 3 random moves (blink, turn, smile, open mouth); timing and order are checked server-side. | Free |
| **Eye liveness** | Blink twice, then follow a dot left/right/centre with your eyes (iris position measured inside each eye, head must stay still). | Free |
| **Iris scan demo** | Zooms onto your real iris and plays a scan animation. **Simulated, for investor demos only**; webcams can't capture iris texture for identification. | Free |

No video or biometric data leaves the device (important under POPIA, which treats biometrics as special personal information).

## Run it

```bash
npm install          # also copies the MediaPipe wasm runtime into /public
npm run dev          # http://localhost:3000/security
```

Camera and passkeys need **HTTPS** (or `localhost`). To test on your phone, deploy (below), or use a tunnel such as `npx localtunnel --port 3000`.

## Deploy free (Vercel Hobby)

1. Push this repo to GitHub.
2. Go to vercel.com → *Add New Project* → import the repo → Deploy.
3. In *Settings → Environment Variables*, add `SESSION_SECRET` (any random string of 32+ characters, e.g. `openssl rand -base64 48`).

Passkeys are tied to the domain, so ones created on `localhost` won't work on the deployed site. Register again there.

## Environment variables

See `.env.example`. Everything is optional in demo mode.

## How the security pieces fit together

```
src/lib/security/signed.ts      HMAC-signed tokens (cookies + liveness challenges, no DB needed)
src/lib/security/session.ts     demo user, stored passkeys, "step-up" freshness (15 min)
src/app/api/auth/passkey/*      register-options / register-verify / login-options / login-verify
src/app/api/auth/liveness       issue random challenge, verify result (single-use, session-bound)
src/app/api/auth/status         which factors are currently verified
src/lib/vision/                 MediaPipe loader, face signals (yaw, gaze, blink...), step detection
src/components/security/        PasskeyPanel, LivenessScanner (face + eye), IrisScanDemo
```

The wallet will call `getSecurityState()` + `isFresh()` before risky payments (USD spend, CAUTION stores, large amounts).

## Honest limits (read before showing to a bank)

- **Liveness runs in the browser**, so a skilled attacker could fake the results sent to the server. The random, signed, single-use challenge stops replayed videos and casual photo attacks, but a production KYC flow should use a certified liveness provider (e.g. Smile ID, iProov, FaceTec) that checks frames server-side.
- **Face liveness is not face *matching***: it proves a live person is present, not *which* person. Identity binding comes from the passkey (and, in production, from KYC against Home Affairs via a provider).
- Demo mode keeps passkeys in a signed cookie (max 4 per browser). Move them to the `passkey_credentials` table in `supabase/schema.sql` for real users.
- The face model (~3.6 MB) downloads from Google's free model bucket on first scan. To self-host, put `face_landmarker.task` in `public/mediapipe/`.

## Next phases

1. Landing page, FX service, money helpers (done: `src/lib/money.ts`)
2. Wallet dashboard, ZAR top-up, ledger, virtual cards, single-use burnable cards
3. Scam Shield store scanner (RDAP domain age, Safe Browsing, free rule-based audit + optional Claude AI)
4. Checkout simulator with step-up biometrics + Supabase schema
