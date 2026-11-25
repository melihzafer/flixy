-- 0029_discovery_hardening.sql
-- Hardens the discovery-session quota tables introduced in 0024:
--  * bounded + format-checked anonymous_device_id (BE-06)
--  * validated swipes -> discovery_sessions FK (BE-07)
--  * index for swipes.session_id FK lookups / ON DELETE SET NULL (BE-08)
--  * PUBLIC no longer holds EXECUTE on start_discovery_session (BE-31)

-- BE-06: device id must be 8-128 chars of [A-Za-z0-9_-]. NOT VALID so any
-- pre-existing row cannot block the migration; all new writes are enforced.
alter table public.usage_windows
  drop constraint if exists usage_windows_device_id_format_chk;
alter table public.usage_windows
  add constraint usage_windows_device_id_format_chk
  check (anonymous_device_id is null or anonymous_device_id ~ '^[A-Za-z0-9_-]{8,128}$')
  not valid;

alter table public.discovery_sessions
  drop constraint if exists discovery_sessions_device_id_format_chk;
alter table public.discovery_sessions
  add constraint discovery_sessions_device_id_format_chk
  check (anonymous_device_id is null or anonymous_device_id ~ '^[A-Za-z0-9_-]{8,128}$')
  not valid;

-- BE-08: FK column index (session_items.session_id is already the leading column
-- of unique (session_id, position), so only swipes needs one).
create index if not exists swipes_session_idx
  on public.swipes (session_id)
  where session_id is not null;

-- BE-07: legacy swipes may carry app-launch UUIDs that never became discovery
-- sessions. Those ids are meaningless identifiers, so detach them (same result
-- as ON DELETE SET NULL) and then validate the FK.
update public.swipes s
set session_id = null
where s.session_id is not null
  and not exists (select 1 from public.discovery_sessions ds where ds.id = s.session_id);

alter table public.swipes validate constraint swipes_discovery_session_fkey;

-- BE-31: consistent with the 0025 pattern.
revoke all on function public.start_discovery_session(text, integer, text) from public;
grant execute on function public.start_discovery_session(text, integer, text) to anon, authenticated;
