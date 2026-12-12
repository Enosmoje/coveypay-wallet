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
