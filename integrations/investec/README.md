# CoveyPay Safety on an Investec Programmable Card

Card code that connects an Investec programmable card to the
[CoveyPay Safety API](https://coveypay.co.za/developers):

| Investec hook | What it does with CoveyPay |
|---|---|
| `beforeTransaction` | Asks `POST /duress/authorize`. In safety mode only the decoy balance can be spent; bigger payments are declined and guardians are alerted silently. Outside safety mode it always approves. |
| `afterTransaction` | Sends the payment to `POST /transactions` (unusual-spending checks: LARGE, BURST, NIGHT, DECLINES). Guardians are alerted when something looks forced. |
| `afterDecline` | Same, as a declined payment (repeated declines are a warning sign). |

**Never blocks a real payment by accident.** Investec gives `beforeTransaction`
about 2 seconds. The code stops waiting after 1.5 s (`coveypayTimeoutMs`) and
approves if CoveyPay is slow, down or misconfigured.

## Set up (10 minutes)

1. **Get a CoveyPay sandbox key** at <https://coveypay.co.za/developers#sandbox> (free, instant).
2. **Register the cardholder and a guardian** with the key, e.g. in the "Try it" console on that page:
   - `POST /v1/customers` → `{"ref":"investec-card-1","first_name":"Thandi"}`
   - `POST /v1/customers/investec-card-1/contacts` → `{"name":"Sipho","relation":"Brother"}`, then open the `invite_url` on the guardian's phone and turn on notifications.
3. **Open the Investec online IDE**: Investec Online → Investec Developer → Programmable Card → choose the card.
4. Paste [`main.js`](main.js) into **main.js** and [`env.json`](env.json) into **env.json**, with your sandbox key and the customer `ref` from step 2.
5. **Simulate** a transaction in the IDE. `log.json` shows lines such as
   `CoveyPay: APPROVE in 180 ms`.
6. **Try safety mode**: `POST /v1/customers/investec-card-1/duress` with `{"action":"start"}`, simulate R2,500 (declined, "Insufficient funds"), then R300 (approved from the decoy), then `{"action":"end"}`.
7. When it behaves as expected, **Save and deploy** the code to the card.

## Settings (`env.json`)

| Key | Meaning |
|---|---|
| `coveypayApiKey` | `cps_test_…` (sandbox) or `cps_live_…` (live, after approval). Keep it in env.json only. |
| `coveypayCustomerRef` | Your reference for this cardholder in CoveyPay. One card = one customer. |
| `coveypayApiUrl` | Leave as `https://coveypay.co.za/api/partner/v1`. |
| `coveypayTimeoutMs` | How long `beforeTransaction` waits before approving anyway. Default 1500. |

## How safety mode starts

The bank's own app is the natural place for a Safety PIN: the cardholder signs
in with a second PIN, the app calls `POST /duress {"action":"start"}`, and
everything shows as normal while guardians are alerted. Investec's app has no
Safety PIN today, so in this sandbox build safety mode is started with the API
call above (curl, the developer console, or a phone shortcut). A native duress
signal from the Investec app is the next step to discuss with Investec.

## Notes

- **Money:** Investec sends cents; CoveyPay works in cents. Foreign-currency
  payments are declined only while safety mode is on, otherwise untouched, and
  aren't sent for spending checks.
- **Data:** CoveyPay receives the amount, merchant name and city, and time. No
  card numbers, account numbers or ID numbers.
- **Retries:** every call has an `Idempotency-Key`, so a retried call can't
  spend the decoy twice or count a payment twice.

## Test locally

`node integrations/investec/test/simulate.mjs http://localhost:3100` runs the
code the way Investec's card VM does (only `process.env`, `fetch` and timers)
against a CoveyPay server: normal payments, safety mode, foreign currency,
spending checks, duplicates, and CoveyPay down, slow or misconfigured.
