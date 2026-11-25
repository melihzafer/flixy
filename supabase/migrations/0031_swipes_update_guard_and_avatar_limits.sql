-- 0031_swipes_update_guard_and_avatar_limits.sql
-- BE-01: swipes owner-update yalnizca is_undone'i degistirebilir (olay logu degismez).
-- BE-09: avatars bucket icin boyut ve mime siniri.

create or replace function public.tg_swipes_guard_columns()
returns trigger language plpgsql set search_path = public as $$
begin
  -- Sadece son kullanici (JWT) istekleri kisitlanir; service_role / migrationlar etkilenmez.
  if auth.uid() is not null then
    if new.event_id is distinct from old.event_id
       or new.user_id is distinct from old.user_id
       or new.title_id is distinct from old.title_id
       or new.direction is distinct from old.direction
       or new.occurred_at is distinct from old.occurred_at
       or new.session_id is distinct from old.session_id
       or new.deck_position is distinct from old.deck_position
       or new.region is distinct from old.region
       or new.filters_snapshot is distinct from old.filters_snapshot
       or new.created_at is distinct from old.created_at then
      raise exception 'swipes: only is_undone may be updated'
        using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists swipes_guard_columns on public.swipes;
create trigger swipes_guard_columns
  before update on public.swipes
  for each row execute function public.tg_swipes_guard_columns();

-- 2 MiB, sadece yaygin gorsel formatlari.
update storage.buckets
   set file_size_limit = 2097152,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'avatars';
