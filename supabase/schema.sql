-- CoveyPay schema (Supabase / PostgreSQL). Safe to run more than once.
-- Money rule: every amount is BIGINT cents. FX rates are NUMERIC, never float.
-- The browser never talks to these tables: the Next.js server does, with the
-- service-role key, and saves each change atomically via save_wallet_state().

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------- wallets
create table if not exists public.wallets (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null unique references auth.users (id) on delete cascade,
  owner_name         text not null default 'CoveyPay user',
  currency           text not null default 'ZAR' check (currency = 'ZAR'),
  balance_zar_cents  bigint not null default 500000 check (balance_zar_cents >= 0),
  counters           jsonb not null default '{}'::jsonb,   -- day / month / SARB-year spend
  settings           jsonb not null default '{}'::jsonb,   -- e.g. { "confirmOnline": true }
  used_request_ids   text[] not null default '{}',         -- paid confirmations / till codes
  version            int not null default 0,               -- optimistic locking
  created_at         timestamptz not null default now()
);

-- ---------------------------------------------------------------- virtual cards
create table if not exists public.virtual_cards (
  id                     uuid primary key,
  wallet_id              uuid not null references public.wallets (id) on delete cascade,
  label                  text not null,
  card_type              text not null check (card_type in ('STANDARD', 'SINGLE_USE')),
  network                text not null check (network in ('VISA', 'MASTERCARD')),
  pan_last4              text not null check (pan_last4 ~ '^\d{4}$'),
  simulated_pan          text not null,          -- prototype only; a real issuer never stores PANs here
  simulated_cvv          text not null,
  expiry                 text not null,          -- MM/YY
  spend_limit_zar_cents  bigint not null check (spend_limit_zar_cents > 0),
  international_enabled  boolean not null default true,
  status                 text not null check (status in ('ACTIVE', 'FROZEN', 'BURNED')),
  spent_month_cents      bigint not null default 0,
  spent_month_key        text not null,
  locked_domain          text,
  burned_at              timestamptz,
  archived_at            timestamptz,            -- burned cards can be archived (hidden from the card list)
  created_at             timestamptz not null default now(),
  constraint burned_has_time check (status <> 'BURNED' or burned_at is not null),
  constraint archive_only_burned check (archived_at is null or status = 'BURNED')
);
create index if not exists virtual_cards_wallet_idx on public.virtual_cards (wallet_id, created_at);

-- ---------------------------------------------------------------- ledger (append-only)
create table if not exists public.ledger_entries (
  id                     uuid primary key,
  wallet_id              uuid not null references public.wallets (id) on delete cascade,
  card_id                uuid references public.virtual_cards (id) on delete set null,
  type                   text not null check (type in ('DEPOSIT', 'PURCHASE', 'REFUND')),
  merchant_name          text not null,
  merchant_url           text,
  category               text,
  method                 text check (method in ('PAYSHAP', 'INSTANT_EFT', 'BANK_TRANSFER')),
  channel                text check (channel in ('ONLINE', 'IN_STORE')),
  original_currency      text not null check (original_currency in ('ZAR', 'USD')),
  original_amount_cents  bigint not null check (original_amount_cents > 0),
  fx_rate                numeric(12, 6),          -- ZAR per USD; null for ZAR
  fx_fee_zar_cents       bigint not null default 0,
  zar_amount_cents       bigint not null check (zar_amount_cents >= 0),
  status                 text not null check (status in ('COMPLETED', 'DECLINED')),
  decline_reason         text,
  scam_verdict           text check (scam_verdict in ('SAFE', 'CAUTION', 'DANGER')),
  card_burned            boolean not null default false,
  request_id             text,                    -- approval request answered by this row (cross-device approvals)
  created_at             timestamptz not null default now(),
  constraint usd_has_rate check (original_currency = 'ZAR' or fx_rate is not null)
);
create index if not exists ledger_wallet_time_idx on public.ledger_entries (wallet_id, created_at desc);

-- Ledger rows can never be changed (a refund is a new row). Deleting an account cascades.
create or replace function public.ledger_is_append_only() returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'ledger_entries is append-only';
end $$;
drop trigger if exists ledger_no_update on public.ledger_entries;
create trigger ledger_no_update before update on public.ledger_entries
  for each row execute function public.ledger_is_append_only();

-- ---------------------------------------------------------------- scam scans
create table if not exists public.scam_scans (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid references auth.users (id) on delete set null,
  url              text not null,
  domain           text not null,
  domain_age_days  int,
  risk_score       int not null check (risk_score between 0 and 100),
  verdict          text not null check (verdict in ('SAFE', 'CAUTION', 'DANGER')),
  findings         jsonb not null default '[]',
  created_at       timestamptz not null default now()
);
create index if not exists scam_scans_domain_idx on public.scam_scans (domain, created_at desc);

-- ---------------------------------------------------------------- security (for later phases)
create table if not exists public.passkey_credentials (
  id            text primary key,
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

-- Devices that receive push notifications (Web Push subscriptions).
create table if not exists public.push_subscriptions (
  endpoint    text primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  p256dh      text not null,
  auth        text not null,
  label       text not null default 'This device',
  created_at  timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ---------------------------------------------------------------- atomic save
-- Saves balance, cards and new ledger rows in ONE transaction, and only if
-- nobody else changed the wallet since it was read (version check).
create or replace function public.save_wallet_state(
  p_wallet_id uuid,
  p_expected_version int,
  p_balance bigint,
  p_counters jsonb,
  p_settings jsonb,
  p_used text[],
  p_cards jsonb,
  p_ledger jsonb
) returns int
language plpgsql
security definer
set search_path = public
as $$
declare v int;
begin
  update wallets
     set balance_zar_cents = p_balance, counters = p_counters, settings = p_settings,
         used_request_ids = p_used, version = version + 1
   where id = p_wallet_id and version = p_expected_version
  returning version into v;
  if v is null then
    raise exception 'stale_wallet' using errcode = '40001';
  end if;

  -- Live cards: insert or update everything.
  insert into virtual_cards as vc (id, wallet_id, label, card_type, network, pan_last4, simulated_pan, simulated_cvv,
    expiry, spend_limit_zar_cents, international_enabled, status, spent_month_cents, spent_month_key,
    locked_domain, burned_at, archived_at, created_at)
  select c.id, p_wallet_id, c.label, c.card_type, c.network, c.pan_last4, c.simulated_pan, c.simulated_cvv,
    c.expiry, c.spend_limit_zar_cents, c.international_enabled, c.status, c.spent_month_cents, c.spent_month_key,
    c.locked_domain, c.burned_at, c.archived_at, c.created_at
  from jsonb_to_recordset(p_cards) as c(id uuid, label text, card_type text, network text, pan_last4 text,
    simulated_pan text, simulated_cvv text, expiry text, spend_limit_zar_cents bigint, international_enabled boolean,
    status text, spent_month_cents bigint, spent_month_key text, locked_domain text, burned_at timestamptz,
    archived_at timestamptz, created_at timestamptz)
  on conflict (id) do update set
    label = excluded.label, spend_limit_zar_cents = excluded.spend_limit_zar_cents,
    international_enabled = excluded.international_enabled, status = excluded.status,
    spent_month_cents = excluded.spent_month_cents, spent_month_key = excluded.spent_month_key,
    burned_at = excluded.burned_at, archived_at = excluded.archived_at
  where vc.wallet_id = p_wallet_id and vc.status <> 'BURNED';  -- a burned card can never come back to life

  -- Burned cards: the only thing that may still change is archiving.
  update virtual_cards vc set archived_at = c.archived_at
  from jsonb_to_recordset(p_cards) as c(id uuid, archived_at timestamptz)
  where vc.id = c.id and vc.wallet_id = p_wallet_id and vc.status = 'BURNED'
    and vc.archived_at is distinct from c.archived_at;

  insert into ledger_entries (id, wallet_id, card_id, type, merchant_name, merchant_url, category, method, channel,
    original_currency, original_amount_cents, fx_rate, fx_fee_zar_cents, zar_amount_cents, status, decline_reason,
    scam_verdict, card_burned, request_id, created_at)
  select l.id, p_wallet_id, l.card_id, l.type, l.merchant_name, l.merchant_url, l.category, l.method, l.channel,
    l.original_currency, l.original_amount_cents, l.fx_rate, l.fx_fee_zar_cents, l.zar_amount_cents, l.status,
    l.decline_reason, l.scam_verdict, coalesce(l.card_burned, false), l.request_id, l.created_at
  from jsonb_to_recordset(p_ledger) as l(id uuid, card_id uuid, type text, merchant_name text, merchant_url text,
    category text, method text, channel text, original_currency text, original_amount_cents bigint, fx_rate numeric,
    fx_fee_zar_cents bigint, zar_amount_cents bigint, status text, decline_reason text, scam_verdict text,
    card_burned boolean, request_id text, created_at timestamptz)
  on conflict (id) do nothing;

  return v;
end $$;

-- ---------------------------------------------------------------- lock it down
-- Row level security on, and no direct table access for browser roles at all.
alter table public.wallets             enable row level security;
alter table public.virtual_cards       enable row level security;
alter table public.ledger_entries      enable row level security;
alter table public.scam_scans          enable row level security;
alter table public.passkey_credentials enable row level security;
alter table public.push_subscriptions  enable row level security;

revoke all on public.wallets, public.virtual_cards, public.ledger_entries, public.scam_scans, public.passkey_credentials,
  public.push_subscriptions
  from anon, authenticated;
revoke execute on function public.save_wallet_state(uuid, int, bigint, jsonb, jsonb, text[], jsonb, jsonb)
  from public, anon, authenticated;
revoke execute on function public.ledger_is_append_only() from public, anon, authenticated;
grant execute on function public.save_wallet_state(uuid, int, bigint, jsonb, jsonb, text[], jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Safety contacts (guardians) and the alerts they receive (Safety PIN,
-- unusual spending). Server-only via the service role; no browser access.
-- The Safety PIN itself lives (hashed) in wallets.settings.safety.
-- ---------------------------------------------------------------------------
create table if not exists public.safety_contacts (
  id uuid primary key default gen_random_uuid(),
  owner_key text not null check (char_length(owner_key) between 8 and 64),
  owner_name text not null check (char_length(owner_name) between 1 and 60),
  name text not null check (char_length(name) between 1 and 60),
  relation text check (relation is null or char_length(relation) <= 40),
  phone text check (phone is null or phone ~ '^\+\d{10,15}$'),
  token_hash text not null unique check (char_length(token_hash) = 64),
  push_subs jsonb not null default '[]'::jsonb check (jsonb_typeof(push_subs) = 'array'),
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists safety_contacts_owner_idx on public.safety_contacts (owner_key);

create table if not exists public.safety_alerts (
  id uuid primary key default gen_random_uuid(),
  owner_key text not null check (char_length(owner_key) between 8 and 64),
  kind text not null check (kind in ('DURESS', 'ANOMALY', 'SAFE', 'TEST', 'PIN_LOCK')),
  title text not null check (char_length(title) <= 120),
  body text not null check (char_length(body) <= 600),
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  accuracy_m integer check (accuracy_m is null or accuracy_m >= 0),
  created_at timestamptz not null default now()
);
create index if not exists safety_alerts_owner_idx on public.safety_alerts (owner_key, created_at desc);

alter table public.safety_contacts enable row level security;
alter table public.safety_alerts enable row level security;
revoke all on public.safety_contacts from anon, authenticated;
revoke all on public.safety_alerts from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Money in from other people: each wallet's pay code (link / QR / PayShap ID /
-- EFT reference) and payments waiting to be credited to the recipient's wallet.
-- ---------------------------------------------------------------------------
create table if not exists public.receive_links (
  code text primary key check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  owner_key text not null unique check (char_length(owner_key) between 8 and 64),
  display_name text not null check (char_length(display_name) between 1 and 60),
  created_at timestamptz not null default now()
);

create table if not exists public.incoming_payments (
  id uuid primary key default gen_random_uuid(),
  recipient_key text not null check (char_length(recipient_key) between 8 and 64),
  amount_cents bigint not null check (amount_cents between 100 and 5000000),
  payer_name text not null check (char_length(payer_name) between 2 and 40),
  reference text check (reference is null or char_length(reference) <= 40),
  method text not null check (method in ('PAYSHAP', 'INSTANT_EFT')),
  status text not null default 'PENDING' check (status in ('PENDING', 'CLAIMED')),
  created_at timestamptz not null default now(),
  claimed_at timestamptz
);
create index if not exists incoming_payments_pending_idx on public.incoming_payments (recipient_key, status, created_at);

alter table public.receive_links enable row level security;
alter table public.incoming_payments enable row level security;
revoke all on public.receive_links from anon, authenticated;
revoke all on public.incoming_payments from anon, authenticated;

-- Wallet-to-wallet transfers (migration wallet_to_wallet_transfers)
alter table public.ledger_entries drop constraint if exists ledger_entries_method_check;
alter table public.ledger_entries add constraint ledger_entries_method_check
  check (method in ('PAYSHAP', 'INSTANT_EFT', 'BANK_TRANSFER', 'COVEYPAY'));
alter table public.incoming_payments drop constraint if exists incoming_payments_method_check;
alter table public.incoming_payments add constraint incoming_payments_method_check
  check (method in ('PAYSHAP', 'INSTANT_EFT', 'COVEYPAY'));
alter table public.incoming_payments drop constraint if exists incoming_payments_status_check;
alter table public.incoming_payments add constraint incoming_payments_status_check
  check (status in ('HELD', 'PENDING', 'CLAIMED', 'CANCELLED'));
alter table public.incoming_payments add column if not exists sender_key text
  check (sender_key is null or char_length(sender_key) between 8 and 64);
