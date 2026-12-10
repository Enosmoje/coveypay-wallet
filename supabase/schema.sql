-- CoveyPay schema. Security tables first; wallet/card/ledger/scan tables are added in Phase 4.

create extension if not exists "pgcrypto";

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

-- Audit trail of verification events (no images, no landmarks: pass/fail only).
create table if not exists public.security_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  factor      text not null check (factor in ('PASSKEY', 'FACE_LIVENESS', 'EYE_LIVENESS')),
  passed      boolean not null,
  reasons     jsonb not null default '[]',
  created_at  timestamptz not null default now()
);

alter table public.passkey_credentials enable row level security;
alter table public.security_events enable row level security;

create policy "own passkeys" on public.passkey_credentials
  for select using (auth.uid() = user_id);
create policy "own security events" on public.security_events
  for select using (auth.uid() = user_id);
-- Inserts/updates happen server-side with the service role key.
