-- CoveyPay schema (Supabase / PostgreSQL)
-- Money rule: every amount is BIGINT cents. FX rates are NUMERIC, never float.
-- Demo mode (no Supabase) keeps the same shapes in signed cookies: src/lib/wallet/store.ts

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------- enums
do $$ begin
  create type card_type   as enum ('STANDARD', 'SINGLE_USE');
  create type card_status as enum ('ACTIVE', 'FROZEN', 'BURNED');
  create type ledger_type as enum ('DEPOSIT', 'PURCHASE', 'REFUND');
  create type ledger_status as enum ('COMPLETED', 'DECLINED');
  create type currency_code as enum ('ZAR', 'USD');
  create type scam_verdict as enum ('SAFE', 'CAUTION', 'DANGER');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- wallets
create table if not exists public.wallets (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null unique references auth.users (id) on delete cascade,
  currency           text not null default 'ZAR' check (currency = 'ZAR'),
  balance_zar_cents  bigint not null default 500000 check (balance_zar_cents >= 0),
  created_at         timestamptz not null default now()
);

-- ---------------------------------------------------------------- virtual cards
create table if not exists public.virtual_cards (
  id                     uuid primary key default gen_random_uuid(),
  wallet_id              uuid not null references public.wallets (id) on delete cascade,
  label                  text not null,
  card_type              card_type not null default 'STANDARD',
  network                text not null default 'VISA' check (network in ('VISA', 'MASTERCARD')),
  pan_last4              text not null check (pan_last4 ~ '^\d{4}$'),
  simulated_pan          text not null,          -- prototype only; a real issuer never stores PANs here
  simulated_cvv          text not null,
  expiry                 text not null,          -- MM/YY
  spend_limit_zar_cents  bigint not null check (spend_limit_zar_cents > 0),
  international_enabled  boolean not null default true,
  status                 card_status not null default 'ACTIVE',
  locked_domain          text,
  burned_at              timestamptz,
  created_at             timestamptz not null default now(),
  constraint burned_has_time check (status <> 'BURNED' or burned_at is not null)
);
create index if not exists virtual_cards_wallet_idx on public.virtual_cards (wallet_id);

-- ---------------------------------------------------------------- ledger (append-only)
create table if not exists public.ledger_entries (
  id                     uuid primary key default gen_random_uuid(),
  wallet_id              uuid not null references public.wallets (id) on delete cascade,
  card_id                uuid references public.virtual_cards (id) on delete set null,
  type                   ledger_type not null,
  merchant_name          text not null,
  merchant_url           text,
  category               text,
  original_currency      currency_code not null,
  original_amount_cents  bigint not null check (original_amount_cents > 0),
  fx_rate                numeric(12, 6),         -- ZAR per USD; null for ZAR
  fx_fee_zar_cents       bigint not null default 0,
  zar_amount_cents       bigint not null check (zar_amount_cents >= 0),
  status                 ledger_status not null,
  decline_reason         text,
  scam_verdict           scam_verdict,
  created_at             timestamptz not null default now(),
  constraint usd_has_rate check (original_currency = 'ZAR' or fx_rate is not null)
);
create index if not exists ledger_wallet_time_idx on public.ledger_entries (wallet_id, created_at desc);

-- Ledger is immutable: no updates or deletes, ever (refunds are new rows).
create or replace function public.ledger_is_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'ledger_entries is append-only';
end $$;
drop trigger if exists ledger_no_update on public.ledger_entries;
create trigger ledger_no_update before update or delete on public.ledger_entries
  for each row execute function public.ledger_is_append_only();

-- ---------------------------------------------------------------- scam scans
create table if not exists public.scam_scans (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid references auth.users (id) on delete set null,
  url              text not null,
  domain           text not null,
  domain_age_days  int,
  risk_score       int not null check (risk_score between 0 and 100),
  verdict          scam_verdict not null,
  findings         jsonb not null default '[]',
  created_at       timestamptz not null default now()
);
create index if not exists scam_scans_domain_idx on public.scam_scans (domain, created_at desc);

-- ---------------------------------------------------------------- security
-- Passkeys (fingerprint / Face ID). Only PUBLIC keys are stored; no biometric data.
create table if not exists public.passkey_credentials (
  id            text primary key,                 -- WebAuthn credential ID (base64url)
  user_id       uuid not null references auth.users (id) on delete cascade,
  public_key    bytea not null,
  counter       bigint not null default 0,
  transports    text[],
  device_type   text not null check (device_type in ('singleDevice', 'multiDevice')),
  backed_up     boolean not null default false,
  label         text not null default 'This device',
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);

-- Verification audit trail (pass/fail only: no images, no landmarks).
create table if not exists public.security_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  factor      text not null check (factor in ('PASSKEY', 'FACE_LIVENESS', 'EYE_LIVENESS')),
  passed      boolean not null,
  reasons     jsonb not null default '[]',
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- purchase as one transaction
-- Called by the server (service role) so balance, card and ledger can never disagree.
create or replace function public.record_purchase(
  p_wallet uuid, p_card uuid, p_merchant text, p_url text, p_category text,
  p_currency currency_code, p_original_cents bigint, p_fx_rate numeric, p_fee_cents bigint,
  p_zar_cents bigint, p_verdict scam_verdict
) returns uuid language plpgsql security definer as $$
declare v_card public.virtual_cards; v_id uuid;
begin
  select * into v_card from public.virtual_cards where id = p_card and wallet_id = p_wallet for update;
  if v_card.status <> 'ACTIVE' then raise exception 'card not active'; end if;

  update public.wallets set balance_zar_cents = balance_zar_cents - p_zar_cents
   where id = p_wallet and balance_zar_cents >= p_zar_cents;
  if not found then raise exception 'insufficient balance'; end if;

  insert into public.ledger_entries (wallet_id, card_id, type, merchant_name, merchant_url, category,
    original_currency, original_amount_cents, fx_rate, fx_fee_zar_cents, zar_amount_cents, status, scam_verdict)
  values (p_wallet, p_card, 'PURCHASE', p_merchant, p_url, p_category,
    p_currency, p_original_cents, p_fx_rate, p_fee_cents, p_zar_cents, 'COMPLETED', p_verdict)
  returning id into v_id;

  if v_card.card_type = 'SINGLE_USE' then
    update public.virtual_cards set status = 'BURNED', burned_at = now() where id = p_card;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------- row level security
alter table public.wallets             enable row level security;
alter table public.virtual_cards       enable row level security;
alter table public.ledger_entries      enable row level security;
alter table public.scam_scans          enable row level security;
alter table public.passkey_credentials enable row level security;
alter table public.security_events     enable row level security;

-- Users can READ their own data. All writes go through the server with the service role.
create policy "own wallet"   on public.wallets        for select using (auth.uid() = user_id);
create policy "own cards"    on public.virtual_cards  for select using (wallet_id in (select id from public.wallets where user_id = auth.uid()));
create policy "own ledger"   on public.ledger_entries for select using (wallet_id in (select id from public.wallets where user_id = auth.uid()));
create policy "own scans"    on public.scam_scans     for select using (auth.uid() = user_id);
create policy "own passkeys" on public.passkey_credentials for select using (auth.uid() = user_id);
create policy "own security events" on public.security_events for select using (auth.uid() = user_id);

-- Never expose full simulated card numbers to the browser through the API.
revoke select (simulated_pan, simulated_cvv) on public.virtual_cards from anon, authenticated;
