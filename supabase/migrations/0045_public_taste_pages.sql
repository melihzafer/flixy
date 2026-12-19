-- 0045_public_taste_pages.sql
-- Opt-in public "taste page". A row exists only while its owner has the page
-- switched on, and holds only the snapshot the app chose to publish: no raw
-- swipes, watch dates or account data.

create table if not exists public.public_taste_pages (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  handle     text not null unique check (handle ~ '^[a-z0-9_]{3,20}$'),
  data       jsonb not null check (pg_column_size(data) <= 65536),
  updated_at timestamptz not null default now()
);

alter table public.public_taste_pages enable row level security;

-- Owner only. Visitors go through the function below, one handle at a time,
-- so the table can never be listed.
drop policy if exists "taste page: owner read" on public.public_taste_pages;
create policy "taste page: owner read"
  on public.public_taste_pages for select
  using ((select auth.uid()) = user_id);

drop policy if exists "taste page: owner insert" on public.public_taste_pages;
create policy "taste page: owner insert"
  on public.public_taste_pages for insert
  with check (
    (select auth.uid()) = user_id
    -- Preview (anonymous) accounts cannot publish.
    and not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false)
  );

drop policy if exists "taste page: owner update" on public.public_taste_pages;
create policy "taste page: owner update"
  on public.public_taste_pages for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "taste page: owner delete" on public.public_taste_pages;
create policy "taste page: owner delete"
  on public.public_taste_pages for delete
  using ((select auth.uid()) = user_id);

create or replace function public.get_public_taste_page(p_handle text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select data || jsonb_build_object('handle', handle, 'updatedAt', updated_at)
  from public.public_taste_pages
  where handle = lower(p_handle);
$$;

revoke all on function public.get_public_taste_page(text) from public;
grant execute on function public.get_public_taste_page(text) to anon, authenticated;
