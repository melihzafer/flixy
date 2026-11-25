-- 0030_profiles_guard_and_fk_indexes.sql
-- BE-32: profiles self-update may not change identity columns (is_anonymous, id, created_at).
-- BE-33: btree indexes on FK columns that were missing one.

create or replace function public.tg_profiles_guard_columns()
returns trigger language plpgsql set search_path = public as $$
begin
  -- Sadece son kullanici (JWT) istekleri kisitlanir; service_role / migrationlar etkilenmez.
  if auth.uid() is not null then
    if new.is_anonymous is distinct from old.is_anonymous
       or new.id is distinct from old.id
       or new.created_at is distinct from old.created_at then
      raise exception 'profiles: is_anonymous, id and created_at are read-only'
        using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists profiles_guard_columns on public.profiles;
create trigger profiles_guard_columns
  before update on public.profiles
  for each row execute function public.tg_profiles_guard_columns();

create index if not exists promo_codes_plan_id_idx
  on public.promo_codes (plan_id);
create index if not exists redeemed_promo_codes_promo_code_id_idx
  on public.redeemed_promo_codes (promo_code_id);
create index if not exists user_subscriptions_plan_id_idx
  on public.user_subscriptions (plan_id);
create index if not exists titles_last_backfill_batch_id_idx
  on public.titles (last_backfill_batch_id);
