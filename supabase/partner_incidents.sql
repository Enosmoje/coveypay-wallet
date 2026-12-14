-- ---------------------------------------------------------------------------
-- Safety API for insurers and security companies: incidents (for control
-- rooms) and signed outgoing alerts (webhooks) with retries.
-- ---------------------------------------------------------------------------
create table if not exists public.partner_incidents (
  id text primary key check (id ~ '^inc_[a-f0-9]{20}$'),
  partner_id uuid not null references public.partners (id) on delete cascade,
  mode text not null check (mode in ('test', 'live')),
  customer_ref text not null,
  owner_key text not null,
  first_name text not null check (char_length(first_name) between 1 and 40),
  type text not null check (type in ('DURESS', 'CHECKIN_MISSED', 'ANOMALY')),
  status text not null default 'open' check (status in ('open', 'acknowledged', 'dispatched', 'on_scene', 'closed')),
  title text not null check (char_length(title) <= 160),
  timeline jsonb not null default '[]',
  locations jsonb not null default '[]',
  responder jsonb,
  outcome text check (outcome is null or outcome in ('safe', 'false_alarm', 'referred_to_saps', 'other')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  foreign key (partner_id, mode, customer_ref) references public.partner_customers (partner_id, mode, ref) on delete cascade
);
-- At most one open incident per customer: news goes onto it.
create unique index if not exists partner_incidents_one_open on public.partner_incidents (partner_id, mode, customer_ref) where status <> 'closed';
create index if not exists partner_incidents_recent on public.partner_incidents (partner_id, mode, updated_at desc);

create table if not exists public.partner_webhooks (
  id text primary key check (id ~ '^wh_[a-f0-9]{20}$'),
  partner_id uuid not null references public.partners (id) on delete cascade,
  mode text not null check (mode in ('test', 'live')),
  url text not null check (char_length(url) between 10 and 500),
  events text[] not null default '{*}',
  secret text not null check (secret like 'whsec_%'),
  enabled boolean not null default true,
  failures integer not null default 0,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists partner_webhooks_partner on public.partner_webhooks (partner_id, mode);

create table if not exists public.partner_webhook_deliveries (
  id uuid primary key,
  webhook_id text not null references public.partner_webhooks (id) on delete cascade,
  partner_id uuid not null references public.partners (id) on delete cascade,
  mode text not null check (mode in ('test', 'live')),
  event_id text not null,
  event_type text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'delivered', 'failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  last_status integer,
  last_error text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index if not exists partner_webhook_deliveries_due on public.partner_webhook_deliveries (next_attempt_at) where status = 'pending';
create index if not exists partner_webhook_deliveries_hook on public.partner_webhook_deliveries (webhook_id, created_at desc);

alter table public.partner_incidents enable row level security;
alter table public.partner_webhooks enable row level security;
alter table public.partner_webhook_deliveries enable row level security;
revoke all on public.partner_incidents, public.partner_webhooks, public.partner_webhook_deliveries from anon, authenticated;

alter table public.safety_alerts drop constraint if exists safety_alerts_kind_check;
alter table public.safety_alerts add constraint safety_alerts_kind_check
  check (kind in ('DURESS', 'ANOMALY', 'SAFE', 'TEST', 'PIN_LOCK', 'CHECKIN', 'RESPONSE'));

-- Retries every minute (same secret as the check-in sweep, see checkins.sql).
select cron.unschedule('coveypay-webhooks') where exists (select 1 from cron.job where jobname = 'coveypay-webhooks');
select cron.schedule(
  'coveypay-webhooks',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://coveypay.co.za/api/cron/webhooks',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $$
);
