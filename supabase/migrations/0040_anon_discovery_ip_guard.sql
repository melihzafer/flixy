-- 0040_anon_discovery_ip_guard.sql
-- BE-02: the signed-out (and anonymous-JWT) discovery quota used to trust a
-- client-supplied anonymous_device_id, so rotating the id reset the quota.
-- This adds a server-side guard that does NOT depend on the client:
--   * per-IP hourly cap on discovery sessions started while signed out/anonymous
--   * per-IP hourly cap on *new* device ids first seen from the same IP
--     (rotating the device id from one network no longer yields fresh quota)
-- IPs are stored only as a SHA-256 hash. Limits (documented, not absolute):
--   * relies on the proxy-supplied client IP (cf-connecting-ip / x-forwarded-for);
--     an attacker with many IPs (VPN/proxy pool) can still multiply quota
--   * users sharing one NAT share the per-IP budget (caps are deliberately generous)
--   * stronger enforcement needs sign-in (non-anonymous JWT) or attestation
--     (Play Integrity / App Attest), which cannot be done in SQL alone.

create table if not exists public.anon_quota_ip_windows (
  ip_hash text not null,
  period_start timestamptz not null,
  sessions_started integer not null default 0,
  new_devices integer not null default 0,
  primary key (ip_hash, period_start)
);

create table if not exists public.anon_quota_devices (
  device_key text primary key
    check (device_key ~ '^[A-Za-z0-9_-]{8,128}$'),
  first_ip_hash text,
  created_at timestamptz not null default now()
);

alter table public.anon_quota_ip_windows enable row level security;
alter table public.anon_quota_devices enable row level security;
revoke all on table public.anon_quota_ip_windows from public, anon, authenticated;
revoke all on table public.anon_quota_devices from public, anon, authenticated;

-- Client IP as SHA-256 hex, or null when no proxy header is present.
create or replace function public.request_client_ip_hash()
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  headers jsonb;
  ip text;
begin
  begin
    headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    headers := null;
  end;
  if headers is null then
    return null;
  end if;
  ip := coalesce(
    nullif(trim(headers ->> 'cf-connecting-ip'), ''),
    nullif(trim(split_part(coalesce(headers ->> 'x-forwarded-for', ''), ',', 1)), ''),
    nullif(trim(headers ->> 'x-real-ip'), '')
  );
  if ip is null then
    return null;
  end if;
  return encode(sha256(convert_to(ip, 'utf8')), 'hex');
end;
$$;

revoke all on function public.request_client_ip_hash() from public, anon, authenticated;

create or replace function public.start_discovery_session(
  mode text,
  requested_cards integer default null,
  anonymous_device_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  device_id text := nullif(trim(anonymous_device_id), '');
  snapshot jsonb;
  resolved_plan text;
  entitlements jsonb;
  daily_limit integer;
  per_session_limit integer;
  card_limit integer;
  unlimited boolean;
  now_ts timestamptz := now();
  window_row public.usage_windows;
  created_session public.discovery_sessions;
  is_anon boolean := coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false);
  -- BE-02 guard
  max_ip_sessions_per_hour constant integer := 6;
  max_ip_new_devices_per_hour constant integer := 3;
  v_ip_hash text;
  v_ip_period timestamptz := date_trunc('hour', now());
  ip_row public.anon_quota_ip_windows;
  guard_active boolean;
begin
  if mode not in ('main_deck', 'cold_start', 'blind_date', 'streaming_roulette', 'watchlist_triage', 'trailers') then
    raise exception using errcode = '22023', message = 'invalid_discovery_mode';
  end if;
  if caller_id is null and device_id is null then
    raise exception using errcode = '28000', message = 'discovery_identity_required';
  end if;
  if requested_cards is not null and (requested_cards < 1 or requested_cards > 100) then
    raise exception using errcode = '22023', message = 'requested_cards_out_of_range';
  end if;

  snapshot := public.resolve_entitlement_snapshot(caller_id);
  resolved_plan := snapshot ->> 'plan_id';
  entitlements := snapshot -> 'entitlements';
  if caller_id is null or is_anon then
    daily_limit := 1;
    per_session_limit := 8;
  else
    daily_limit := (entitlements ->> 'daily_session_limit')::integer;
    per_session_limit := (entitlements ->> 'cards_per_session')::integer;
  end if;
  unlimited := coalesce((entitlements ->> 'unlimited_discovery')::boolean, false)
    and caller_id is not null and not is_anon;
  card_limit := case
    when unlimited then null
    when per_session_limit is null then requested_cards
    when requested_cards is null then per_session_limit
    else least(requested_cards, per_session_limit)
  end;

  perform pg_advisory_xact_lock(hashtextextended(coalesce(caller_id::text, 'device:' || device_id), 0));

  -- BE-02: per-IP guard for signed-out / anonymous callers (lock order: identity, then IP).
  guard_active := (caller_id is null or is_anon);
  if guard_active then
    v_ip_hash := public.request_client_ip_hash();
  end if;
  if guard_active and v_ip_hash is not null then
    perform pg_advisory_xact_lock(hashtextextended('ip:' || v_ip_hash, 0));

    -- Opportunistic cleanup of stale windows.
    if random() < 0.02 then
      delete from public.anon_quota_ip_windows where period_start < now_ts - interval '1 day';
    end if;

    insert into public.anon_quota_ip_windows (ip_hash, period_start)
    values (v_ip_hash, v_ip_period)
    on conflict (ip_hash, period_start) do nothing;

    select * into ip_row
    from public.anon_quota_ip_windows w
    where w.ip_hash = v_ip_hash and w.period_start = v_ip_period
    for update;

    if caller_id is null
       and not exists (select 1 from public.anon_quota_devices d where d.device_key = device_id) then
      if ip_row.new_devices >= max_ip_new_devices_per_hour then
        return jsonb_build_object(
          'allowed', false,
          'reason', 'quota_exceeded',
          'plan_id', resolved_plan,
          'cards_limit', per_session_limit,
          'remaining_sessions', 0,
          'period_end', v_ip_period + interval '1 hour',
          'entitlements', entitlements
        );
      end if;
      insert into public.anon_quota_devices (device_key, first_ip_hash)
      values (device_id, v_ip_hash)
      on conflict (device_key) do nothing;
      update public.anon_quota_ip_windows w
      set new_devices = w.new_devices + 1
      where w.ip_hash = v_ip_hash and w.period_start = v_ip_period
      returning * into ip_row;
    end if;

    if ip_row.sessions_started >= max_ip_sessions_per_hour then
      return jsonb_build_object(
        'allowed', false,
        'reason', 'quota_exceeded',
        'plan_id', resolved_plan,
        'cards_limit', per_session_limit,
        'remaining_sessions', 0,
        'period_end', v_ip_period + interval '1 hour',
        'entitlements', entitlements
      );
    end if;
  end if;

  select * into window_row
  from public.usage_windows uw
  where uw.window_key = 'discovery_quota'
    and ((caller_id is not null and uw.user_id = caller_id)
      or (caller_id is null and uw.user_id is null and uw.anonymous_device_id = device_id))
  order by uw.period_start desc
  limit 1
  for update;

  -- No window yet, or the previous 1-hour window has elapsed: start a fresh one.
  if not found or window_row.period_end <= now_ts then
    insert into public.usage_windows (
      user_id, anonymous_device_id, window_key, period_start, period_end
    ) values (
      caller_id, case when caller_id is null then device_id else null end,
      'discovery_quota', now_ts, now_ts + interval '1 hour'
    )
    returning * into window_row;
  end if;

  if not unlimited and window_row.sessions_started >= daily_limit then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'quota_exceeded',
      'plan_id', resolved_plan,
      'cards_limit', per_session_limit,
      'remaining_sessions', 0,
      'period_end', window_row.period_end,
      'entitlements', entitlements
    );
  end if;

  insert into public.discovery_sessions (
    user_id, anonymous_device_id, plan_id, mode, cards_limit, cards_served
  ) values (
    caller_id, case when caller_id is null then device_id else null end,
    resolved_plan, mode, card_limit, coalesce(card_limit, requested_cards, 0)
  )
  returning * into created_session;

  update public.usage_windows
  set sessions_started = sessions_started + 1,
      cards_served = cards_served + coalesce(card_limit, requested_cards, 0),
      updated_at = now()
  where id = window_row.id
  returning * into window_row;

  if guard_active and v_ip_hash is not null then
    update public.anon_quota_ip_windows w
    set sessions_started = w.sessions_started + 1
    where w.ip_hash = v_ip_hash and w.period_start = v_ip_period;
  end if;

  return jsonb_build_object(
    'allowed', true,
    'session_id', created_session.id,
    'plan_id', resolved_plan,
    'cards_limit', card_limit,
    'remaining_sessions', case when unlimited then null else greatest(daily_limit - window_row.sessions_started, 0) end,
    'period_end', window_row.period_end,
    'entitlements', entitlements
  );
end;
$$;

revoke all on function public.start_discovery_session(text, integer, text) from public;
grant execute on function public.start_discovery_session(text, integer, text) to anon, authenticated;

comment on function public.start_discovery_session(text, integer, text) is
  'Atomically enforces a rolling 1-hour session quota and creates one discovery card batch. Signed-out/anonymous callers are additionally rate limited per client IP hash (sessions/hour and new device ids/hour) so rotating anonymous_device_id does not reset the quota (BE-02).';
