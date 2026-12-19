# Flixy Taste Engine — smarter For You + AI-ready taste portfolio

## Context
Melih wants For You to learn like TikTok/YouTube (more signals, better picks) so users find something to watch fast, and wants Flixy to become a movie/TV "portfolio" a user can hand to any external AI ("find me more like my favorites"). Flixy itself won't call an AI yet — the AI reads Flixy.

Findings that shape the work:
- "Seen" (swipe `down`) is scored **+3 positive** in `packages/shared/src/taste.ts` — a hated movie still pushes For You toward similar titles. Biggest accuracy bug.
- Ranking is client-side: `composeDeck` (`packages/shared/src/composer.ts:545`) + taste signal (genre/language/kind, 30-day decay) + RPCs `recommend_titles_by_watchlist` (pgvector, weighted per `0028`), `get_collaborative_recommendations`, `get_top_favorite_cards`.
- Only `open_details` (+1) and `watch_trailer` (+2) feed ranking, local-only (`localDb.recordTasteEvent`, AsyncStorage `taste_events.v1`). Dwell, quick skips, shares, trailer-feed skips go to PostHog only.
- No public profile, no visibility flag, no export, no LLM code. Web app = Expo SPA on Vercel (`apps/web`), so an AI fetching a link sees an empty page → needs a server-rendered page.

User decisions: **Seen → 3-choice skippable rating** (Loved / Liked / Not for me); **build copy-prompt AND public link together**. UX calls otherwise mine (user: "choose the better UX every time").

## Approach (my call)
Keep the existing local-first, client-side composer (offline, already tested) and feed it richer signals; sync signals to Supabase for cross-device + future server ranking. Rejected: moving ranking to an edge function now (latency, loses offline, rewrites tested code for no UX gain yet).

## Phase 1 — Seen reactions + weight fix
- **Migration** `supabase/migrations/00NN_watch_reactions.sql`: `watchlist_items.reaction text null check (reaction in ('loved','liked','disliked'))`, `reacted_at timestamptz`. Owner RLS already covers it. Mirror in `localDb` watchlist record + shared schema (`packages/shared/src/schemas/`).
- **Deck UX** (`app/(app)/(tabs)/deck.tsx`): after a `down` swipe/Seen tap, a chip bar slides up above the buttons: 😍 Loved it · 👍 Liked it · 👎 Not for me. Auto-hides ~3.5s, never blocks the next card; next swipe = no reaction. Tapping a chip shows a light haptic + "Got it" tick. Reuse the undo-toast slot positioning.
- Same chips in: `title/[id].tsx` after `onSeen` (and on the "Seen" state, editable), `watchlist-triage.tsx` mark-watched, `RowActionSheet.tsx` "Mark watched". Watchlist Seen tab: unrated rows show inline chips + a "Rate N seen titles" banner (cheap, high-value data).
- **Weights** (`taste.ts`): `down` with no reaction → +0.5; loved +5; liked +3; disliked −3 (genre/lang/kind). Reaction stored as its own taste event so editing later re-scores.

### 1b. Precise score out of 10 (e.g. 5.6/10) — user request
- **Data**: same migration adds `watchlist_items.rating numeric(3,1) null check (rating between 0.5 and 10.0)`. Mirror in localDb + shared schema.
- **Two layers, one system** (speed vs. precision):
  - Fast layer = chips (deck stays a 1-tap flow).
  - Precise layer = score. When a score exists it is the source of truth and the chip is derived: ≥ 8.0 Loved · 6.0–7.9 Liked · 4.0–5.9 Meh · < 4.0 Not for me. Choosing only a chip leaves `rating` null.
- **Rating control** (`features/taste/RatingSheet.tsx`, shared everywhere): a large number (e.g. **5.6**) above a horizontal scrub ruler with 0.1 steps. It snaps, gives a light haptic tick at each 0.1 and a stronger one at whole numbers, and is colour-graded red→amber→green. Tapping the number opens a numeric keypad for exact entry. Quick buttons: Clear, Save. Shows "TMDB 7.8 · You 5.6" for context.
- **Where it appears**:
  - Deck chip bar gets a 4th small "Rate ★" chip that opens the sheet. Chips stay the default.
  - Title detail: "Your score" row on seen titles, which opens the sheet.
  - **Watched list** (watchlist Seen tab): every row shows the score badge (or "Rate" if empty); tapping it opens the sheet. New sort options "My rating ↓/↑" and filter "Unrated". The "Rate N seen titles" banner opens a rapid-rate flow (sheet → next unrated title automatically).
  - `watchlist-triage.tsx` mark-watched and `RowActionSheet.tsx` "Mark watched" offer chips + Rate.
- **Taste weight from score** (continuous, replaces the chip weight when present): `w = (rating − 5.5) × 1.1` → 10.0 = +5.0, 5.6 ≈ +0.1 (neutral), 2.0 = −3.9. The user's own scale is normalised: if their average rating is far from 5.5 (harsh/generous rater), use `(rating − userMean)`, clamped to ±5. **Rating delta vs TMDB** (rated much higher than the crowd) adds a small boost toward the user's niche ("hidden gems" taste).
- **Downstream**: profile taste card shows average score, rated count and "Your top rated". The AI prompt lists titles as `Inception (2010) — 9.2/10`. The public page shows scores. `title_engagement_stats` also aggregates mean Flixy rating per title (a future "Flixy score").
- **Composer**: extend pass-similarity penalty to disliked-seen titles (stronger factor, e.g. −2.0×sim). Loved titles become top-weighted seeds for `recommend_titles_by_watchlist` (new weight tier in the RPC, follow `0028` pattern); disliked seen titles excluded as seeds.

## Phase 2 — For You engine: the TikTok/YouTube/X/Instagram pipeline, zero-ML
Source: `Downloads/how does tiktok, x, youtube, instagram foryou page.md`. Those platforms all run **Retrieval → Scoring → Filtering → Mixing**; the doc's no-AI recipe (weighted heuristic + tag affinity + log-popularity + decay + SQL co-occurrence + 10–20% exploration) maps onto what Flixy already has. Map each stage onto existing code instead of rewriting:

### 2a. Signals (what TikTok/IG weight most: dwell, completion, shares/saves, fast-skip negatives)
Add to `recordTasteEvent` + weights in `taste.ts`:
| Signal | Platform analogue | Where | Weight |
|---|---|---|---|
| Top Pick (`up`) | IG save | existing | +5 |
| Share title | TikTok off-platform share (strongest) | `src/lib/share.ts` | +4 |
| Seen → Loved / Liked / Not for me | YouTube satisfaction | Phase 1 | +5 / +3 / −3 |
| Save (`right`) | like | existing | +2 |
| Trailer ≥ 50% / opened | completion rate | `title/[id].tsx`, `trailers.tsx` | +3 / +2 |
| Detail open | CTR | existing | +1 |
| Card dwell ≥ 4s then save | dwell time | deck focus timer | +0.5 bonus |
| Card dwell ≥ 4s then pass | considered no | deck | −0.5 |
| Instant pass < 0.8s | TikTok fast swipe | deck | −1.5 |
| Trailer-feed skip < 2s | fast swipe | `trailers.tsx` | −0.5 |
| **Not interested / Less like this** | X "Not interested" | new: card long-press + detail ⋯ menu | −4, and hides title forever |
- **Sync**: new table `taste_events(user_id, title_id, kind, weight, occurred_at)` (owner RLS), batched uploads via the swipe-queue pattern (`features/swipe/queue.ts`). Local stays source of truth for ranking (offline). PostHog events unchanged.

### 2b. Retrieval (candidate pool, ~200)
Existing sources stay: TMDB discover (`useTitlesQuery`), pgvector `recommend_titles_by_watchlist` (content embeddings = TikTok "content understanding"), `get_collaborative_recommendations`, `get_top_favorite_cards`. Add:
- **Loved-seed retrieval**: loved/top-picked titles are heaviest seeds for the vector RPC (new weight tier, follow `0028`); "Not for me" / "Not interested" titles never seed.
- **SQL co-occurrence** ("users who loved X also loved Y"): migration adds `title_cooccurrence(title_a, title_b, score)` refreshed nightly (pg_cron if available on the project, else on-demand RPC with materialized view), weighted by reaction strength. New RPC `get_cooccurrence_recommendations(seed_ids)`.
- **Richer tags** for affinity: beyond genre/language/kind, add decade, runtime bucket, and — if `titles` already stores them or `catalogue-ingest` can fetch from TMDB — keywords, director, top-3 cast. Builder checks the `titles` schema first; skip fields not cheaply available.

### 2c. Scoring (in `composeDeck`, `packages/shared/src/composer.ts`)
Per candidate, doc's formula adapted for films (age doesn't kill a film, so gentle freshness instead of gravity decay):
`score = 0.55·affinity_long + 0.20·affinity_session + 0.15·log10(flixyEngagement+1)·norm + 0.10·popularity + freshness + availability + boosts − penalties`
- **affinity_long**: current 30-day-decayed taste signal, extended to new tag dims.
- **affinity_session** (TikTok "instant adaptation"): same signal built only from the last ~20 interactions of this session, fast decay → feed reacts within a few swipes.
- **flixyEngagement** (YouTube/TikTok "audience test"): nightly `title_engagement_stats(title_id, impressions, saves, top_picks, loved, not_for_me, fast_skips)` → Wilson-scored save-rate. Replaces part of TMDB popularity with *our* users' reactions as data grows (weight scales with impressions; zero effect when sparse).
- **Penalties**: existing pass-similarity (−1.25·sim) + disliked-seen/Not-interested similarity (−2.0·sim).
- Exact weights are constants in one `FOR_YOU_WEIGHTS` object, tuned by hand later (doc's advice); cold-start keeps current higher popularity share.

### 2d. Filtering
Existing `excludeIds` + disliked-genre drop + 7-day cooldown, plus: Not-interested titles, everything seen (rated or not), titles not on user's services when "my services only" filter on (existing).

### 2e. Mixing (TikTok/IG diversity + exploration)
Keep `mixFeed` / `balanceKinds` / genre run cap 3; change:
- Exploration slot **15%** (doc: 10–20%), drawn from adjacent genres the user hasn't rated (TikTok "semantically adjacent audiences"), not random; an exploration card that gets saved/loved boosts that genre quickly.
- Max 1 title per franchise/collection and per director in any 10 cards (when data exists).
- **"Because you loved X"** reason chip on cards that came from loved-seed or co-occurrence retrieval — transparency builds trust and makes the algorithm feel smart.

### 2f. Feed-quality pulse (YouTube satisfaction survey)
Every ~40 swipes, one skippable card: "Are these picks hitting? 👍 / 👎 / More variety". 👎 or "More variety" temporarily raises exploration to 30% and lowers session affinity; logged as a taste event + PostHog for tuning.

## Phase 3 — Taste profile on Profile tab
New "Your taste" card in `app/(app)/(tabs)/profile.tsx` (below stats): top 5 genres as bars, top languages, movie/TV split, row of Loved posters, "Rated X titles" progress. Built from a new shared selector `buildTasteProfile()` in `packages/shared/src/tasteProfile.ts` (pure, tested) using taste signal + reactions + watchlist.
Two buttons: **Ask an AI** and **Share my taste**.

## Phase 4 — "Ask an AI" (copy-prompt)
- `packages/shared/src/tastePrompt.ts`: `buildTastePrompt(profile, { locale, region, services, request })` → markdown: who I am (region, services, languages), Loved / Liked / Not for me lists (title + year + kind), top genres, already seen + already on watchlist (so the AI doesn't repeat), and an instruction block ("recommend 10, explain each in one line, prefer my services in REGION"). Cap ~60 titles, most recent/strongest first.
- Bottom sheet `features/taste/AskAiSheet.tsx`: quick intents (Movie tonight / A series to binge / Something different / custom text), then **Copy prompt**, **Open ChatGPT** (`https://chatgpt.com/?q=`), **Open Claude** (`https://claude.ai/new?q=`), **Share…** (system sheet). If URL too long, fall back to copy + toast "Prompt copied — paste it".
- Works for anonymous preview users from local data. If the public page is on, prompt also includes the link.

## Phase 5 — Public taste page (opt-in)
- **Migration**: `profiles.taste_public boolean not null default false`; security-definer RPC `get_public_taste_profile(p_handle text)` returning display name, handle, top genres, loved/liked/disliked titles, seen + watchlist (titles only) — returns nothing unless `taste_public`. Grant to `anon`. No raw swipes/timestamps exposed.
- **Server-rendered page** on Vercel: `apps/web/api/u/[handle].ts` (Vercel function) + rewrite `/u/:handle` in `apps/web/vercel.json`. Returns plain semantic HTML (readable by AIs and crawlers), OG tags, JSON-LD, a "Open in Flixy" CTA; `/u/:handle.md` (or `?format=md`) returns the same prompt-style markdown for AIs. Cache 5 min.
- **Settings**: Privacy → "Public taste profile" toggle with one-line explanation + "Preview my page". First time "Share my taste" is tapped with toggle off → sheet explains what becomes public and turns it on with one tap. Requires account + handle (preview users get sign-up prompt).
- Deep link: `https://flixy.app/u/:handle` opens the page; in-app viewer optional later.

## Cross-cutting
- i18n: new keys in all 7 locales (`apps/mobile/src/i18n/locales/{en,tr,bg,de,es,fr,pt-BR}.json`) under `taste.*`, `deck.seenReaction.*`, `settingsPages.privacy.*`; use `t(key, fallback)`. Prompt text localized to app language.
- Commit the design as `docs/superpowers/specs/2026-11-25-taste-engine-design.md` at start of execution.
- Update `.wolf/anatomy.md`, `.wolf/memory.md`, `graphify update .` after changes. No deletions.
- Web CSP (`vercel.json` `connect-src`) unchanged — no AI APIs called.

## Critical files
`packages/shared/src/taste.ts`, `packages/shared/src/composer.ts`, `packages/shared/src/schemas/swipe.ts`, `apps/mobile/src/features/swipe/hooks.ts`, `apps/mobile/src/features/deck/hooks.ts`, `apps/mobile/src/lib/localDb.ts`, `apps/mobile/app/(app)/(tabs)/deck.tsx`, `apps/mobile/app/(app)/title/[id].tsx`, `apps/mobile/app/(app)/(tabs)/profile.tsx`, `apps/mobile/app/(app)/settings-privacy.tsx`, `apps/mobile/src/lib/share.ts`, `apps/web/vercel.json`, new migrations.

## Verification
- Unit tests (Jest): `taste.test.ts` (reaction weights, no-reaction seen ≈ neutral, dwell/skip events, session affinity reacts within 5 swipes), composer tests for exploration 15%, franchise/director cap, engagement weight = 0 when impressions sparse, Not-interested never resurfaces; SQL tests for co-occurrence + engagement-stats RPCs on seeded data; `composer.test.ts` (disliked-seen penalizes similar titles; loved boosts), new `tasteProfile.test.ts`, `tastePrompt.test.ts` (snapshot, length cap, locale), `localDb.test.ts` (reaction + rating persistence), rating tests (score→chip bands, continuous weight, harsh-rater normalisation, 0.1 step rounding, bounds 0.5–10), queue sync test. Run `pnpm -r test` + typecheck/lint.
- Supabase: apply migrations locally, check RLS (other user can't read `taste_events`; `get_public_taste_profile` returns empty when `taste_public=false`).
- Manual (web build + APK): Seen → chips → pick Loved → For You shifts toward similar; ignore chips → no shift; Ask an AI → open ChatGPT/Claude with prompt; toggle public → `curl https://<preview>/u/<handle>` returns readable HTML + `.md`.

## Status (2026-11-25)
- Phase 1 + 1b (reactions, score out of 10, weight fix): implemented. Migration `0042_watch_reactions.sql` NOT yet applied remotely.
- Differences from the plan: Seen-tab rows use a score badge (no inline chips); `RowActionSheet` unchanged (the row badge covers it); no rated/unrated filter, only the rate queue and two score sorts.
- Phases 2-5: not started.

- 2026-11-25 later: migrations 0029-0042 applied to staging. Phase 2 started: dwell, quick-skip and share signals (local only; no `taste_events` table yet).
- Still open in Phase 2: Not interested, session affinity, co-occurrence, engagement stats, exploration 15%, franchise cap, reason chip, feed pulse, signal sync.
- `title_embeddings` is empty and `titles` has 21 rows, so vector recommendations return nothing until embed-titles/ingest are fixed.
- 2026-11-25: added Not interested (deck eye-off button + title screen) and session rerank (`features/deck/sessionAffinity.ts`). Catalogue now ~1056 titles / 1042 embeddings; pipeline secrets + migrations 0043/0044 applied. Cloud backfill_step exceeds free-tier limits; load titles locally.
- 2026-11-25: Phase 3 (profile taste card) and Phase 4 (Ask an AI copy/open prompt) implemented. Phase 5 (public page) and rest of Phase 2 remain.
- 2026-12-19: Completed Taste Engine Phase 2–5:
  - Migration `0046_taste_events_and_cooccurrence.sql` (applied to remote staging `ckbjvwwsdatoszqphuki`): `taste_events` (owner RLS), `title_engagement_stats` + `get_title_engagement_stats` / `refresh_title_engagement_stats` (95% Wilson score), `title_cooccurrence` + `get_cooccurrence_recommendations` / `refresh_title_cooccurrence`, guarded `pg_cron` schedules.
  - Shared composer (`packages/shared/src/composer.ts`): exported `FOR_YOU_WEIGHTS`, 15% default exploration (30% override via `explorationRatio`), adjacent-genre exploration pool, rolling-10 director & franchise diversity cap with graceful fallback, `engagementStats` Wilson confidence boost, and `DeckCardReason` propagation.
  - Mobile client: `FeedPulseBanner.tsx` (every ~40 swipes, records `feed_pulse_*`, boosts exploration to 30% on `bad`/`variety`), `Because you loved {{title}}` reason attribution wired via `useDeckRecommendations` + `useLovedSeeds` + `useEngagementStats`, `settings-privacy.tsx` Public taste profile row opening `PublicPageSheet`, `features/taste/sync.ts` offline batch queue (`flixy.taste_events_queue.v1`), and 7-locale i18n parity.
  - Web public taste API (`apps/web/api/u.js`, `apps/web/api/_render.js`): env guard (503 when unconfigured), `og:type`/`twitter:card`/escaped JSON-LD, 12/12 Node tests passing.
