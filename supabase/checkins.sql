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

alter table public.safety_alerts drop constraint if exists safety_alerts_kind_check;
alter table public.safety_alerts add constraint safety_alerts_kind_check
  check (kind in ('DURESS', 'ANOMALY', 'SAFE', 'TEST', 'PIN_LOCK', 'CHECKIN'));

-- Hourly sweep: pg_cron calls the app with the shared secret kept in Vault.
--   select vault.create_secret('<CRON_SECRET>', 'cron_secret');   -- once, same value as Vercel's CRON_SECRET
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('coveypay-checkins') where exists (select 1 from cron.job where jobname = 'coveypay-checkins');
select cron.schedule(
  'coveypay-checkins',
  '17 * * * *',
  $$
  select net.http_post(
    url := 'https://coveypay.co.za/api/cron/checkins',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $$
);
