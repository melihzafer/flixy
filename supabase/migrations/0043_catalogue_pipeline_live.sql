-- 0043_catalogue_pipeline_live.sql
-- Makes the catalogue pipeline actually write, so recommendations have data:
--  * trending/full ingest were scheduled with dryRun=true since 0009
--  * embed-titles had no schedule at all, leaving title_embeddings empty
-- Needs Vault secrets (see 0009): catalogue_ingest_cron_secret plus the
-- *_function_url entries, including embed_titles_function_url.

create or replace function public.embed_titles_invoke(payload jsonb)
returns bigint
language plpgsql
security definer
set search_path = public, net
as $$
declare
  fn_url   text := public.catalogue_ingest_secret('embed_titles_function_url');
  cron_key text := public.catalogue_ingest_secret('catalogue_ingest_cron_secret');
  request_id bigint;
begin
  if fn_url is null or cron_key is null then
    raise notice 'embed_titles_invoke skipped: secrets not configured';
    return null;
  end if;

  select net.http_post(
    url := fn_url,
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'authorization', 'Bearer ' || cron_key
    ),
    body := payload,
    timeout_milliseconds := 60000
  ) into request_id;
  return request_id;
end;
$$;

revoke all on function public.embed_titles_invoke(jsonb) from public, anon, authenticated;
grant execute on function public.embed_titles_invoke(jsonb) to postgres, service_role;

-- cron.schedule with an existing name updates that job in place.
select cron.schedule(
  'catalogue_ingest_trending',
  '7 * * * *',
  $$select public.catalogue_ingest_invoke(jsonb_build_object('mode','trending','dryRun',false));$$
);

select cron.schedule(
  'catalogue_ingest_full',
  '0 3 * * *',
  $$select public.catalogue_ingest_invoke(jsonb_build_object('mode','full','dryRun',false));$$
);

-- Small batches: gte-small runs inside the edge runtime's CPU limit.
select cron.schedule(
  'embed_titles_backfill',
  '4-59/10 * * * *',
  $$select public.embed_titles_invoke(jsonb_build_object('batchSize',50,'dryRun',false));$$
);
