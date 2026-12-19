-- 0044_music_genre_and_embed_batch.sql
-- The app maps TMDB's Music genre, and Max is now sold in TR and BG.

insert into public.genres (id, display_rank) values ('music', 170)
on conflict (id) do nothing;

update public.streaming_services
set regions = '{US,TR,BG,ES,DE,FR,BR}'
where id = 'hbo_max';

-- 50 per run exceeds the edge runtime's CPU limit (WORKER_RESOURCE_LIMIT).
select cron.schedule(
  'embed_titles_backfill',
  '4-59/10 * * * *',
  $$select public.embed_titles_invoke(jsonb_build_object('batchSize',20,'dryRun',false));$$
);
