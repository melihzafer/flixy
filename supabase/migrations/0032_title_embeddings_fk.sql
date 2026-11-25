-- BE-29: re-add the integrity link title_embeddings -> titles that 0018 had to
-- drop. 0018 removed the FK because title_embeddings.title_id holds the
-- deterministic TMDB UUID (title_api_uuid), not the random titles.id. We expose
-- that same UUID as a generated, unique column on titles and point the FK at it,
-- so deleting a title now cascades to its embedding and orphans cannot build up.

-- 1. Deterministic API uuid as a stored generated column (title_api_uuid is
--    IMMUTABLE, so this is allowed). Unique so it can be an FK target.
alter table public.titles
  add column if not exists api_uuid uuid
  generated always as (public.title_api_uuid(tmdb_id, content_type)) stored;

create unique index if not exists titles_api_uuid_key on public.titles (api_uuid);

-- 2. Clean up embeddings whose title no longer exists (idempotent).
delete from public.title_embeddings te
where not exists (
  select 1 from public.titles t where t.api_uuid = te.title_id
);

-- 3. Add the FK NOT VALID first (no long table scan under lock), then VALIDATE.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'title_embeddings_title_id_fkey'
      and conrelid = 'public.title_embeddings'::regclass
  ) then
    alter table public.title_embeddings
      add constraint title_embeddings_title_id_fkey
      foreign key (title_id) references public.titles (api_uuid)
      on delete cascade
      not valid;
  end if;
end
$$;

alter table public.title_embeddings validate constraint title_embeddings_title_id_fkey;
