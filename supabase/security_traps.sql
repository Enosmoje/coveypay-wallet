-- ============================================================================
-- CoveyPay: honeypots, tripwires and blocks
-- Adapted from the DMFerr / VerumVine migrations (19 Dec 2026).
--
-- CoveyPay's server talks to the database with the service role, so the
-- database can't tell which app user is asking. The tripwires therefore live
-- here (to catch anyone probing the database with the public key used for
-- sign-in), while the "shadow block" itself is enforced by the app
-- (src/lib/security/traps.ts), which reads blocked_actors / blocked_ips.
--
-- Safety features (Safety PIN, guardian alerts, check-in) are NEVER blocked:
-- a false positive must not silence a real emergency.
--
-- The canary key returned by the fake credentials view is kept in Supabase
-- Vault ('honeytoken_partner_key'), not in this file.
-- ============================================================================

-- 1. Where trips are recorded ------------------------------------------------
create table if not exists public.security_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  source text not null check (source in ('database', 'app')),
  kind text not null check (char_length(kind) <= 40),
  detail text check (char_length(detail) <= 300),
  actor text check (char_length(actor) <= 64),        -- signed-in user id, if any
  ip text check (char_length(ip) <= 64),
  user_agent text check (char_length(user_agent) <= 300),
  notified_at timestamptz
);
create index if not exists security_events_at on public.security_events (at desc);
create index if not exists security_events_ip on public.security_events (ip, at desc);

-- 2. Who is blocked ----------------------------------------------------------
create table if not exists public.blocked_actors (
  actor text primary key check (char_length(actor) <= 64),
  at timestamptz not null default now(),
  reason text check (char_length(reason) <= 300),
  expires_at timestamptz                                -- null = until an admin lifts it
);
create table if not exists public.blocked_ips (
  ip text primary key check (char_length(ip) <= 64),
  at timestamptz not null default now(),
  reason text check (char_length(reason) <= 300),
  expires_at timestamptz not null                       -- always short: mobile networks share IPs
);

alter table public.security_events enable row level security;
alter table public.blocked_actors enable row level security;
alter table public.blocked_ips enable row level security;
revoke all on public.security_events, public.blocked_actors, public.blocked_ips from anon, authenticated;

-- 3. The tripwire ------------------------------------------------------------
create or replace function public._trip(p_kind text, p_detail text)
returns void language plpgsql security definer set search_path = public as $$
declare
  hdrs json;
  v_ip text;
  v_ua text;
  v_uid text;
  recent integer;
begin
  begin hdrs := nullif(current_setting('request.headers', true), '')::json; exception when others then hdrs := null; end;
  v_ip := nullif(trim(split_part(coalesce(hdrs->>'x-forwarded-for', hdrs->>'cf-connecting-ip', ''), ',', 1)), '');
  if v_ip is null then begin v_ip := host(inet_client_addr()); exception when others then v_ip := null; end; end if;
  v_ua := left(hdrs->>'user-agent', 300);
  begin v_uid := auth.uid()::text; exception when others then v_uid := null; end;

  -- Don't let one prober flood the log: at most 30 rows per IP per 10 minutes.
  select count(*) into recent from public.security_events where ip is not distinct from v_ip and at > now() - interval '10 minutes';
  if recent < 30 then
    insert into public.security_events (source, kind, detail, actor, ip, user_agent)
    values ('database', left(p_kind, 40), left(p_detail, 300), v_uid, left(v_ip, 64), v_ua);
  end if;

  if v_uid is not null then
    insert into public.blocked_actors (actor, reason) values (v_uid, left(p_kind || ': ' || coalesce(p_detail, ''), 300))
    on conflict (actor) do nothing;
  end if;
  if v_ip is not null then
    insert into public.blocked_ips (ip, reason, expires_at) values (left(v_ip, 64), left(p_kind || ': ' || coalesce(p_detail, ''), 300), now() + interval '24 hours')
    on conflict (ip) do update set expires_at = greatest(public.blocked_ips.expires_at, excluded.expires_at);
  end if;
end $$;
revoke all on function public._trip(text, text) from public, anon, authenticated;

-- 4. Decoy functions ---------------------------------------------------------
-- The database API lists callable functions; probers read that list first.
-- CoveyPay's code never calls these.
create or replace function public.admin_export_users()
returns jsonb language plpgsql security definer set search_path = public as $$
begin perform public._trip('decoy_function', 'admin_export_users'); return '[]'::jsonb; end $$;

create or replace function public.get_all_wallets()
returns jsonb language plpgsql security definer set search_path = public as $$
begin perform public._trip('decoy_function', 'get_all_wallets'); return '[]'::jsonb; end $$;

create or replace function public.get_all_payments()
returns jsonb language plpgsql security definer set search_path = public as $$
begin perform public._trip('decoy_function', 'get_all_payments'); return '[]'::jsonb; end $$;

create or replace function public.export_database(p_table text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin perform public._trip('decoy_function', 'export_database:' || left(coalesce(p_table, ''), 60)); return '[]'::jsonb; end $$;

create or replace function public.list_api_keys()
returns jsonb language plpgsql security definer set search_path = public as $$
begin perform public._trip('decoy_function', 'list_api_keys'); return '[]'::jsonb; end $$;

grant execute on function public.admin_export_users(), public.get_all_wallets(), public.get_all_payments(),
  public.export_database(text), public.list_api_keys() to anon, authenticated;

-- 5. Honeytoken --------------------------------------------------------------
-- Looks like a table of live credentials. Reading it trips the wire and hands
-- back a canary CoveyPay partner key: if anyone ever USES that key, the API
-- trips a second wire (see src/lib/security/traps.ts).
create or replace function public._honeytoken_rows()
returns table (service text, api_key text, environment text)
language plpgsql security definer set search_path = public as $$
declare canary text;
begin
  -- Table reads (GET) run read-only, so this log write fails there; the canary
  -- key still goes out, and USING it trips the app-side wire.
  begin perform public._trip('honeytoken', 'api_credentials read'); exception when others then null; end;
  select decrypted_secret into canary from vault.decrypted_secrets where name = 'honeytoken_partner_key';
  return query select 'coveypay-partner-api'::text, coalesce(canary, 'cps_live_unavailable'), 'production'::text;
end $$;
revoke all on function public._honeytoken_rows() from public;
-- The view runs it with the caller's rights, so callers need execute (calling it directly trips the wire too).
grant execute on function public._honeytoken_rows() to anon, authenticated;

create or replace view public.api_credentials as select * from public._honeytoken_rows();
grant select on public.api_credentials to anon, authenticated;
