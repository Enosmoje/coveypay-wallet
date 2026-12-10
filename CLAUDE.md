markdown
# CLAUDE.md — ZAR Virtual Card Wallet + Scam Shield (Prototype)

## 1. Project Overview
We are building a clickable fintech web app prototype for **South Africa**. Users hold a **ZAR cash balance** (simulated via partner bank/Instant EFT top-ups) and spend across **local (ZAR) and international (USD) online stores** using **virtual Visa/Mastercard cards**. 

The core differentiator is a built-in **Scam Website Detection ("Scam Shield")** that scans online stores before checkout and automatically recommends or generates a **Single-Use Burnable Virtual Card** with a strict spend cap when risk is detected.

**Goal of this build:** A clean, investor- and banking-partner-ready prototype using simulated ledger balances, live USD/ZAR exchange rates, and real website security/AI checks.

---

## 2. Tech Stack & Conventions
- **Framework:** Next.js 15 (App Router, TypeScript, Server Actions / Route Handlers)
- **Styling:** Tailwind CSS + `shadcn/ui` + `lucide-react` icons
- **Database & Auth:** Supabase (PostgreSQL + Auth + Row Level Security). *Note: Include a fallback "Demo Mode" using local state/SQLite or seeded Supabase demo user so the app works immediately out of the box.*
- **External APIs (with graceful fallbacks if keys are missing):**
  - `EXCHANGERATE_API_KEY` (or open free endpoint `https://er-api.com`) for live `USD -> ZAR` conversion.
  - `GOOGLE_SAFE_BROWSING_API_KEY` for threat lookups.
  - `ANTHROPIC_API_KEY` for AI storefront risk analysis.
- **Money Rule:** NEVER use floating-point numbers for currency in the database or ledger logic. Store all amounts in **integer cents** (`balance_zar_cents`, `amount_usd_cents`) and format to `R 1,250.00` / `$19.99` only in the UI.

---

## 3. Core Features & User Flows

### A. Public Landing Page (`/`) — Discoverability & Onboarding
- Clean, high-trust fintech landing page explaining:
  1. "Hold ZAR, shop globally in USD & ZAR with virtual cards."
  2. "Built-in Scam Shield scans stores before you pay."
  3. "Generate single-use burnable cards for risky sites."
- Includes an interactive **"Try Scam Scanner Free"** preview widget right on the landing page and a **"Launch Wallet Demo"** CTA button.

### B. ZAR Wallet & Ledger (`/dashboard`)
- **ZAR Balance Card:** Displays available ZAR balance (e.g., `R 5,000.00`), daily/monthly spend summary, and SARB cross-border allowance tracker (e.g., `R 1,200 / R 50,000` single-transaction limit indicator).
- **Simulated Top-Up Modal ("Add ZAR"):** Lets the user simulate loading funds via **PayShap**, **Instant EFT (Ozow/Payfast style)**, or **Bank Transfer**. Adds an immutable `DEPOSIT` entry to `ledger_entries` and updates the wallet balance.
- **Live USD -> ZAR Spend Estimator:** Input any USD price (e.g., `$49.99`), fetches live `USD/ZAR` rate + simulated `2.0%` FX fee, and shows exact ZAR cost before checkout.
- **Dual-Currency Transaction Feed:** Shows recent purchases with merchant name, category, status (`APPROVED`, `DECLINED`, `BURNED`), original USD amount, applied FX rate, and final ZAR deducted (e.g., `-$25.00 USD → -R 468.50 ZAR @ R18.74/$`).

### C. Virtual Cards (`/dashboard/cards`)
- **Interactive Virtual Card Component:**
  - Realistic dark/metallic card UI showing cardholder name, masked PAN (`4532 •••• •••• 8841`), expiry, and a **"Reveal Details"** toggle (shows simulated 16-digit PAN + CVV with one-click copy buttons).
  - Controls: **Freeze / Unfreeze Card**, **International (USD) Spend Toggle**, and **Monthly Spend Limit** slider.
- **Single-Use Burnable Card Generator:**
  - Lets users create a temporary virtual card locked to a specific ZAR spend cap (e.g., `R 500.00`).
  - Once used in the Purchase Simulator, its status automatically changes to `BURNED` so it can never be charged again.

### D. Scam Website Detector (`/dashboard/scanner`)
- **URL Input Bar:** User pastes any online store URL (e.g., `https://takealot.com` or `https://nike-factory-sale-za.shop`).
- **Backend Scan Pipeline (`POST /api/scan-store`):**
  1. **URL & SSL Check:** Validates HTTPS and checks for suspicious TLDs or typosquatting patterns.
  2. **Domain Age Lookup (RDAP):** Queries `https://rdap.org<domain>` to calculate domain registration age in days (flag domains `< 60 days` old as high risk).
  3. **Threat Check:** Queries Google Safe Browsing API (if API key present).
  4. **AI Storefront Audit:** Fetches homepage HTML/text (with timeout + user-agent) and sends a structured prompt to Claude (`claude-3-5-haiku-latest` or `claude-sonnet-4-20250514`) to check for fake countdown timers, missing contact/return policies, unrealistic discounts, or cloned branding.
- **Output UI:**
  - **Trust Score (`0–100`)** and verdict badge: **SAFE (Green)**, **CAUTION (Amber)**, or **DANGER (Red)**.
  - Bullet-point breakdown of findings (Domain Age, SSL, Storefront Signals).
  - **Smart Action Button:**
    - If `SAFE`: *"Copy Virtual Card to Pay"*
    - If `CAUTION`: *"Generate Single-Use Burnable Card (Recommended)"*
    - If `DANGER`: *"Card Blocked — High Scam Risk"*

### E. Checkout Simulator Modal ("Test Online Purchase")
- Accessible from the top nav so anyone demoing the app can test spending anywhere.
- Fields: **Merchant Name**, **Store URL (optional — auto-runs Scam Shield)**, **Currency (`ZAR` or `USD`)**, **Amount**, and **Select Virtual Card**.
- Validates: Card is `ACTIVE` (not frozen/burned), International toggle is ON (if USD), amount is within card spend limit, and wallet has sufficient ZAR balance.
- On success: Deducts ZAR, records ledger entry, and burns the card if it was `SINGLE_USE`.

---

## 4. Database Schema (Supabase PostgreSQL)
Create a `supabase/schema.sql` migration file with these tables:
- `wallets`: `id (uuid)`, `user_id (uuid)`, `currency (text default 'ZAR')`, `balance_zar_cents (bigint default 500000)`, `created_at`
- `virtual_cards`: `id (uuid)`, `wallet_id (uuid)`, `label (text)`, `card_type ('STANDARD' | 'SINGLE_USE')`, `pan_last4 (text)`, `simulated_pan (text)`, `simulated_cvv (text)`, `expiry (text)`, `spend_limit_zar_cents (bigint)`, `international_enabled (boolean default true)`, `status ('ACTIVE' | 'FROZEN' | 'BURNED')`, `created_at`
- `ledger_entries`: `id (uuid)`, `wallet_id (uuid)`, `card_id (uuid nullable)`, `type ('DEPOSIT' | 'PURCHASE' | 'REFUND')`, `merchant_name (text)`, `merchant_url (text nullable)`, `original_currency ('ZAR' | 'USD')`, `original_amount_cents (bigint)`, `fx_rate (numeric nullable)`, `zar_amount_cents (bigint)`, `status ('COMPLETED' | 'DECLINED')`, `decline_reason (text nullable)`, `created_at`
- `scam_scans`: `id (uuid)`, `user_id (uuid nullable)`, `url (text)`, `domain (text)`, `domain_age_days (int nullable)`, `risk_score (int)`, `verdict ('SAFE' | 'CAUTION' | 'DANGER')`, `findings (jsonb)`, `created_at`

---

## 5. Build Phases (Execute Step-by-Step)
- **Phase 1:** Scaffold Next.js + Tailwind + shadcn/ui, set up types, currency formatting helpers (`centsToZar`, `centsToUsd`), live FX rate service with caching, and the public Landing Page (`/`).
- **Phase 2:** Build the Wallet Dashboard (`/dashboard`), ZAR Top-Up Simulator, Dual-Currency Ledger Feed, and Virtual Card Manager (`/dashboard/cards`) with Single-Use Burnable Card creation.
- **Phase 3:** Build the Scam Website Detector API (`/api/scan-store` with RDAP domain age + HTML scraper + Claude AI analysis) and `/dashboard/scanner` UI.
- **Phase 4:** Build the **"Test Online Purchase" Checkout Simulator Modal** tying together FX conversion, card rules, scam checks, and auto-burning single-use cards, plus `supabase/schema.sql`.

---

## 6. Design & UX Guidelines
- Aesthetic: Clean, modern neobank style (slate/zinc dark sidebar, crisp white/light-gray cards, emerald green for verified/safe, amber for caution, rose red for blocked/scam).
- Mobile-first responsive layout (many South African users will open the web app on mobile browsers).
- Always show clear disclaimers in the footer: *"Prototype Mode: Simulated ZAR balances & virtual cards for demonstration purposes."*