-- Rate limits and one-time tokens shared by every server instance.
-- (Applied to the live database on 19 Dec 2026 as migration "shared_rate_limits".)
create table if not exists public.rate_limits (
  key text not null check (char_length(key) between 1 and 120),
  bucket timestamptz not null,
  hits integer not null default 0,
  primary key (key, bucket)
);
create index if not exists rate_limits_bucket on public.rate_limits (bucket);

create table if not exists public.used_tokens (
  key text primary key check (char_length(key) between 1 and 120),
  expires_at timestamptz not null
);
create index if not exists used_tokens_expiry on public.used_tokens (expires_at);

alter table public.rate_limits enable row level security;
alter table public.used_tokens enable row level security;
revoke all on public.rate_limits, public.used_tokens from anon, authenticated;

-- Counts a hit; returns hits in the last window (current bucket + overlapping share of the previous).
create or replace function public.rate_hit(p_key text, p_window_seconds integer)
returns integer language plpgsql security definer set search_path = public as $$
declare
  w double precision := greatest(p_window_seconds, 1);
  now_s double precision := extract(epoch from clock_timestamp());
  cur_start double precision := floor(now_s / w) * w;
  cur integer;
  prev integer;
begin
  insert into public.rate_limits as r (key, bucket, hits)
  values (p_key, to_timestamp(cur_start), 1)
  on conflict (key, bucket) do update set hits = r.hits + 1
  returning hits into cur;
  select coalesce((select hits from public.rate_limits where key = p_key and bucket = to_timestamp(cur_start - w)), 0) into prev;
  if random() < 0.005 then
    delete from public.rate_limits where bucket < clock_timestamp() - interval '2 days';
    delete from public.used_tokens where expires_at < clock_timestamp();
  end if;
  return cur + floor(prev * (1 - (now_s - cur_start) / w))::integer;
end;
$$;

-- true the first time a token is seen, false on any reuse until it expires.
create or replace function public.use_token_once(p_key text, p_ttl_seconds integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare inserted integer;
begin
  delete from public.used_tokens where key = p_key and expires_at < clock_timestamp();
  insert into public.used_tokens (key, expires_at)
  values (p_key, clock_timestamp() + make_interval(secs => greatest(p_ttl_seconds, 1)))
  on conflict (key) do nothing;
  get diagnostics inserted = row_count;
  return inserted = 1;
end;
$$;

revoke all on function public.rate_hit(text, integer) from public, anon, authenticated;
revoke all on function public.use_token_once(text, integer) from public, anon, authenticated;
grant execute on function public.rate_hit(text, integer) to service_role;
grant execute on function public.use_token_once(text, integer) to service_role;
