-- 0046_taste_events_and_cooccurrence.sql
-- Behavioural taste events, per-title engagement aggregates for ranking, and
-- co-occurrence recommendations derived from positive watchlist rows.
-- Aggregates are read through security-definer RPCs so the tables stay private.

-- ============================================================================
-- Taste events: lightweight behavioural signals logged by the app.
-- ============================================================================
create table if not exists public.taste_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  title_id    uuid not null,
  kind        text not null check (kind in (
    'open_details',
    'watch_trailer',
    'share_title',
    'considered_save',
    'quick_pass',
    'considered_pass',
    'not_interested',
    'feed_pulse_good',
    'feed_pulse_bad',
    'feed_pulse_variety'
  )),
  weight      numeric(4,2) not null,
  occurred_at timestamptz not null default now()
);

create index if not exists taste_events_user_occurred_idx
  on public.taste_events (user_id, occurred_at desc);

create index if not exists taste_events_title_kind_idx
  on public.taste_events (title_id, kind);

alter table public.taste_events enable row level security;

drop policy if exists "taste events: owner read" on public.taste_events;
create policy "taste events: owner read"
  on public.taste_events for select
  using ((select auth.uid()) = user_id);

drop policy if exists "taste events: owner insert" on public.taste_events;
create policy "taste events: owner insert"
  on public.taste_events for insert
  with check ((select auth.uid()) = user_id);

drop policy if exists "taste events: owner delete" on public.taste_events;
create policy "taste events: owner delete"
  on public.taste_events for delete
  using ((select auth.uid()) = user_id);

-- ============================================================================
-- Per-title engagement aggregates. Refreshed nightly from watchlist, swipes and
-- taste events; reads go through get_title_engagement_stats.
-- ============================================================================
create table if not exists public.title_engagement_stats (
  title_id     uuid primary key,
  impressions  integer not null default 0,
  saves        integer not null default 0,
  top_picks    integer not null default 0,
  loved        integer not null default 0,
  not_for_me   integer not null default 0,
  fast_skips   integer not null default 0,
  mean_rating  numeric(3,2),
  rating_count integer not null default 0,
  wilson_score numeric(6,5) not null default 0,
  updated_at   timestamptz not null default now()
);

alter table public.title_engagement_stats enable row level security;

create or replace function public.get_title_engagement_stats(p_title_ids uuid[])
returns table (
  title_id uuid,
  impressions integer,
  saves integer,
  top_picks integer,
  loved integer,
  not_for_me integer,
  fast_skips integer,
  mean_rating numeric,
  rating_count integer,
  wilson_score numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    s.title_id,
    s.impressions,
    s.saves,
    s.top_picks,
    s.loved,
    s.not_for_me,
    s.fast_skips,
    s.mean_rating,
    s.rating_count,
    s.wilson_score
  from public.title_engagement_stats s
  where s.title_id = any(p_title_ids)
  limit 100;
$$;

revoke all on function public.get_title_engagement_stats(uuid[]) from public;
grant execute on function public.get_title_engagement_stats(uuid[]) to anon, authenticated;

create or replace function public.refresh_title_engagement_stats()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  truncate table public.title_engagement_stats;

  with watchlist as (
    select
      w.title_id,
      count(*)::integer as saves,
      (count(*) filter (where w.priority = 'top'))::integer as top_picks,
      (count(*) filter (
        where w.rating >= 8 or (w.rating is null and w.reaction = 'loved')
      ))::integer as loved,
      (count(*) filter (
        where (w.rating is not null and w.rating < 4)
           or (w.rating is null and w.reaction = 'disliked')
      ))::integer as not_for_me,
      round(avg(w.rating) filter (where w.rating is not null), 2) as mean_rating,
      count(w.rating)::integer as rating_count
    from public.watchlist_items w
    where w.removed_at is null
    group by w.title_id
  ),
  swipe_counts as (
    select s.title_id, count(*)::integer as swipe_count
    from public.swipes s
    where s.is_undone = false
    group by s.title_id
  ),
  event_counts as (
    select
      e.title_id,
      (count(*) filter (where e.kind = 'not_interested'))::integer as not_interested,
      (count(*) filter (where e.kind = 'quick_pass'))::integer as quick_pass
    from public.taste_events e
    group by e.title_id
  ),
  combined as (
    select
      coalesce(w.title_id, s.title_id, e.title_id) as title_id,
      coalesce(w.saves, 0) as saves,
      coalesce(w.top_picks, 0) as top_picks,
      coalesce(w.loved, 0) as loved,
      coalesce(w.not_for_me, 0) + coalesce(e.not_interested, 0) as not_for_me,
      coalesce(e.quick_pass, 0) as fast_skips,
      coalesce(s.swipe_count, 0) as swipe_count,
      w.mean_rating,
      coalesce(w.rating_count, 0) as rating_count
    from watchlist w
    full outer join swipe_counts s on s.title_id = w.title_id
    full outer join event_counts e on e.title_id = coalesce(w.title_id, s.title_id)
  ),
  stats as (
    select
      c.title_id,
      greatest(
        coalesce(c.swipe_count, 0),
        coalesce(c.saves, 0) + coalesce(c.not_for_me, 0) + coalesce(c.fast_skips, 0)
      )::integer as impressions,
      c.saves,
      c.top_picks,
      c.loved,
      c.not_for_me,
      c.fast_skips,
      c.mean_rating,
      c.rating_count
    from combined c
  ),
  scored as (
    select
      st.*,
      greatest(st.impressions, st.saves, 1)::numeric as n,
      least(st.saves, greatest(st.impressions, st.saves, 1))::numeric as pos
    from stats st
  )
  insert into public.title_engagement_stats (
    title_id,
    impressions,
    saves,
    top_picks,
    loved,
    not_for_me,
    fast_skips,
    mean_rating,
    rating_count,
    wilson_score,
    updated_at
  )
  select
    s.title_id,
    s.impressions,
    s.saves,
    s.top_picks,
    s.loved,
    s.not_for_me,
    s.fast_skips,
    s.mean_rating,
    s.rating_count,
    case
      when s.impressions = 0 then 0::numeric(6,5)
      else round(
        (
          (s.pos / s.n) + (1.96 * 1.96) / (2 * s.n)
          - 1.96 * sqrt(
              ((s.pos / s.n) * (1 - (s.pos / s.n))) / s.n
              + (1.96 * 1.96) / (4 * s.n * s.n)
            )
        ) / (1 + (1.96 * 1.96) / s.n),
        5
      )::numeric(6,5)
    end,
    now()
  from scored s;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.refresh_title_engagement_stats() from public, anon, authenticated;
grant execute on function public.refresh_title_engagement_stats() to service_role;

-- ============================================================================
-- Title co-occurrence recommendations. Directional pair scores built from
-- positive watchlist rows; reads go through get_cooccurrence_recommendations.
-- ============================================================================
create table if not exists public.title_cooccurrence (
  title_a    uuid not null,
  title_b    uuid not null,
  score      numeric(8,3) not null,
  pair_count integer not null,
  updated_at timestamptz not null default now(),
  primary key (title_a, title_b)
);

create index if not exists title_cooccurrence_a_score_idx
  on public.title_cooccurrence (title_a, score desc);

alter table public.title_cooccurrence enable row level security;

create or replace function public.get_cooccurrence_recommendations(
  p_seed_ids uuid[],
  p_limit integer default 15
)
returns table (
  title_id uuid,
  seed_title_id uuid,
  score numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    q.title_id,
    q.seed_title_id,
    q.score
  from (
    select distinct on (c.title_b)
      c.title_b as title_id,
      c.title_a as seed_title_id,
      c.score
    from public.title_cooccurrence c
    where c.title_a = any(p_seed_ids)
      and not (c.title_b = any(p_seed_ids))
    order by c.title_b, c.score desc, c.title_a
  ) q
  order by q.score desc, q.title_id
  limit least(greatest(coalesce(p_limit, 15), 1), 50);
$$;

revoke all on function public.get_cooccurrence_recommendations(uuid[], integer) from public;
grant execute on function public.get_cooccurrence_recommendations(uuid[], integer)
  to anon, authenticated;

create or replace function public.refresh_title_cooccurrence()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  truncate table public.title_cooccurrence;

  with weighted as (
    select
      w.user_id,
      w.title_id,
      (case
        when w.rating >= 8 or (w.rating is null and w.reaction = 'loved') then 3.0
        when w.rating is null and w.reaction = 'disliked' then 0
        when w.rating is not null and w.rating < 4 then 0
        when w.priority = 'top' then 2.5
        when w.rating >= 6 or (w.rating is null and w.reaction = 'liked') then 1.5
        else 1.0
      end)::numeric as weight
    from public.watchlist_items w
    where w.removed_at is null
  ),
  positive as (
    select user_id, title_id, weight
    from weighted
    where weight > 0
  ),
  pairs as (
    select
      a.title_id as title_a,
      b.title_id as title_b,
      round(
        sum(least(a.weight, b.weight) + 0.5 * abs(a.weight - b.weight))::numeric,
        3
      ) as score,
      count(*)::integer as pair_count
    from positive a
    join positive b
      on a.user_id = b.user_id
     and a.title_id <> b.title_id
    group by a.title_id, b.title_id
  ),
  ranked as (
    select
      p.title_a,
      p.title_b,
      p.score,
      p.pair_count,
      row_number() over (
        partition by p.title_a
        order by p.score desc, p.pair_count desc, p.title_b
      ) as rn
    from pairs p
  )
  insert into public.title_cooccurrence (title_a, title_b, score, pair_count, updated_at)
  select
    r.title_a,
    r.title_b,
    r.score,
    r.pair_count,
    now()
  from ranked r
  where r.rn <= 50;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.refresh_title_cooccurrence() from public, anon, authenticated;
grant execute on function public.refresh_title_cooccurrence() to service_role;

-- ============================================================================
-- Nightly refresh schedule (only when pg_cron is installed; local/CI resets
-- without pg_cron skip this cleanly).
-- ============================================================================
do $$
declare
  job_id bigint;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    for job_id in
      select jobid
      from cron.job
      where jobname in ('flixy-refresh-engagement-stats', 'flixy-refresh-cooccurrence')
    loop
      perform cron.unschedule(job_id);
    end loop;

    perform cron.schedule(
      'flixy-refresh-engagement-stats',
      '15 3 * * *',
      $cron$select public.refresh_title_engagement_stats();$cron$
    );

    perform cron.schedule(
      'flixy-refresh-cooccurrence',
      '30 3 * * *',
      $cron$select public.refresh_title_cooccurrence();$cron$
    );
  end if;
end $$;
