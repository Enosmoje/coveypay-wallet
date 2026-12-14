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
  kind text not null check (kind in ('DURESS', 'ANOMALY', 'SAFE', 'TEST', 'PIN_LOCK', 'CHECKIN', 'RESPONSE')),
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

-- ---------------------------------------------------------------------------
-- CoveyPay Safety API: banks and other apps ("partners") use the safety
-- features for their own customers. Partners never send names beyond a first
-- name, nor ID numbers or account numbers: a customer is the partner's own
-- reference. Contacts and alerts reuse safety_contacts / safety_alerts with
-- owner_key = 'p_' || hash(partner, ref).
-- ---------------------------------------------------------------------------
create table if not exists public.partners (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  contact_email text not null check (char_length(contact_email) between 5 and 120),
  live_enabled boolean not null default false,
  signup_ip_hash text,
  created_at timestamptz not null default now()
);
create index if not exists partners_signup_idx on public.partners (signup_ip_hash, created_at);

create table if not exists public.partner_api_keys (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners (id) on delete cascade,
  mode text not null check (mode in ('test', 'live')),
  key_prefix text not null check (char_length(key_prefix) between 8 and 20),
  key_hash text not null unique check (char_length(key_hash) = 64),
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists partner_api_keys_partner_idx on public.partner_api_keys (partner_id);

create table if not exists public.partner_customers (
  partner_id uuid not null references public.partners (id) on delete cascade,
  mode text not null check (mode in ('test', 'live')),
  ref text not null check (ref ~ '^[A-Za-z0-9._:-]{1,64}$'),
  owner_key text not null unique check (char_length(owner_key) between 8 and 64),
  first_name text not null check (char_length(first_name) between 1 and 40),
  decoy_balance_cents bigint not null default 150000 check (decoy_balance_cents between 20000 and 500000),
  anomaly_alerts boolean not null default true,
  duress_active boolean not null default false,
  duress_started_at timestamptz,
  duress_spent_cents bigint not null default 0 check (duress_spent_cents >= 0),
  last_anomaly_at timestamptz,
  last_anomaly_codes text[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (partner_id, mode, ref)
);

create table if not exists public.partner_transactions (
  partner_id uuid not null references public.partners (id) on delete cascade,
  mode text not null check (mode in ('test', 'live')),
  customer_ref text not null,
  txn_id text not null check (char_length(txn_id) between 1 and 64),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 10000000000),
  status text not null check (status in ('APPROVED', 'DECLINED')),
  merchant text check (merchant is null or char_length(merchant) <= 80),
  channel text check (channel is null or channel in ('CARD_PRESENT', 'ONLINE', 'TRANSFER', 'ATM', 'OTHER')),
  occurred_at timestamptz not null,
  flags text[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (partner_id, mode, txn_id),
  foreign key (partner_id, mode, customer_ref) references public.partner_customers (partner_id, mode, ref) on delete cascade
);
create index if not exists partner_transactions_customer_idx on public.partner_transactions (partner_id, mode, customer_ref, occurred_at desc);

-- Replays of POST requests with the same Idempotency-Key get the first answer.
create table if not exists public.partner_requests (
  partner_id uuid not null references public.partners (id) on delete cascade,
  mode text not null,
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 100),
  request_hash text not null,
  status_code integer not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  primary key (partner_id, mode, idempotency_key)
);

-- Daily request counter per key (rate limit).
create table if not exists public.partner_usage (
  key_id uuid not null references public.partner_api_keys (id) on delete cascade,
  day date not null,
  calls integer not null default 0,
  primary key (key_id, day)
);

create or replace function public.partner_hit(p_key uuid)
returns integer
language sql
security definer
set search_path = public
as $$
  insert into public.partner_usage (key_id, day, calls)
  values (p_key, (now() at time zone 'Africa/Johannesburg')::date, 1)
  on conflict (key_id, day) do update set calls = public.partner_usage.calls + 1
  returning calls;
$$;

alter table public.partners enable row level security;
alter table public.partner_api_keys enable row level security;
alter table public.partner_customers enable row level security;
alter table public.partner_transactions enable row level security;
alter table public.partner_requests enable row level security;
alter table public.partner_usage enable row level security;
revoke all on public.partners, public.partner_api_keys, public.partner_customers,
  public.partner_transactions, public.partner_requests, public.partner_usage from anon, authenticated;
revoke all on function public.partner_hit(uuid) from public, anon, authenticated;
grant execute on function public.partner_hit(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Business enquiries from the website contact form (/contact).
-- ---------------------------------------------------------------------------
create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  topic text not null check (topic in ('BANK_PARTNERSHIP', 'SAFETY_API', 'INVESTMENT', 'MEDIA', 'OTHER')),
  name text not null check (char_length(name) between 2 and 80),
  email text not null check (char_length(email) between 5 and 120),
  company text check (company is null or char_length(company) <= 120),
  role text check (role is null or char_length(role) <= 80),
  phone text check (phone is null or char_length(phone) <= 20),
  message text not null check (char_length(message) between 10 and 4000),
  ip_hash text not null,
  status text not null default 'NEW' check (status in ('NEW', 'REPLIED', 'CLOSED', 'SPAM')),
  emailed boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists contact_messages_ip_idx on public.contact_messages (ip_hash, created_at);
create index if not exists contact_messages_new_idx on public.contact_messages (status, created_at desc);
alter table public.contact_messages enable row level security;
revoke all on public.contact_messages from anon, authenticated;

-- Admin inbox: read/replied markers and the replies sent from /admin/messages.
alter table public.contact_messages add column if not exists read_at timestamptz;
alter table public.contact_messages add column if not exists replied_at timestamptz;
create table if not exists public.contact_replies (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.contact_messages (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 10000),
  sent_by text not null,
  email_status text not null check (email_status in ('SENT', 'FAILED', 'NOT_CONFIGURED')),
  email_error text,
  created_at timestamptz not null default now()
);
create index if not exists contact_replies_message_idx on public.contact_replies (message_id, created_at);
alter table public.contact_replies enable row level security;
revoke all on public.contact_replies from anon, authenticated;

-- Enquiries that arrive by email (hello@ forwards a copy to Resend inbound -> /api/inbound/email).
alter table public.contact_messages add column if not exists source text not null default 'FORM';
alter table public.contact_messages drop constraint if exists contact_messages_source_check;
alter table public.contact_messages add constraint contact_messages_source_check check (source in ('FORM', 'EMAIL'));
alter table public.contact_messages add column if not exists subject text check (subject is null or char_length(subject) <= 300);
alter table public.contact_messages add column if not exists external_id text;
alter table public.contact_messages add column if not exists email_message_id text check (email_message_id is null or char_length(email_message_id) <= 500);
create unique index if not exists contact_messages_external_idx on public.contact_messages (external_id) where external_id is not null;
create index if not exists contact_messages_email_idx on public.contact_messages (lower(email), created_at desc);
alter table public.contact_messages drop constraint if exists contact_messages_message_check;
alter table public.contact_messages add constraint contact_messages_message_check check (char_length(message) between 1 and 20000);

-- ---------------------------------------------------------------------------
-- Check-in alert: if the owner doesn't open the app for their chosen 3-7 days,
-- the server alerts their safety contacts (works with the phone off or gone).
-- ---------------------------------------------------------------------------
create table if not exists public.safety_checkins (
  owner_key text primary key check (char_length(owner_key) between 8 and 64),
  owner_name text not null check (char_length(owner_name) between 1 and 80),
  enabled boolean not null default true,
  days smallint not null default 3 check (days between 3 and 7),
  last_seen_at timestamptz not null default now(),
  reminded_at timestamptz,
  alerted_at timestamptz,
  -- last known location, only if the owner shares location in emergencies
  last_lat double precision check (last_lat is null or last_lat between -90 and 90),
  last_lng double precision check (last_lng is null or last_lng between -180 and 180),
  last_accuracy_m integer check (last_accuracy_m is null or last_accuracy_m >= 0),
  last_located_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists safety_checkins_due_idx on public.safety_checkins (last_seen_at) where enabled and alerted_at is null;
alter table public.safety_checkins enable row level security;
revoke all on public.safety_checkins from anon, authenticated;
-- The hourly sweep (pg_cron + pg_net) is set up in supabase/checkins.sql.
-- Incidents and webhooks for insurers / security companies: see supabase/partner_incidents.sql
