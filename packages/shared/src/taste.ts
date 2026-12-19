import { UNRATED_SEEN_WEIGHT, meanRating, watchedWeight } from './rating';
import type { TasteSignal } from './schemas/swipe';
import type { TasteEvent as LocalTasteEvent, TasteEventType } from './schemas/tasteEvent';
import type { WatchReaction } from './schemas/watchlist';

/** The durable state of a title on the watchlist is the positive source of truth. */
export const WATCHLIST_TASTE_WEIGHTS = {
  top: 5,
  watched: UNRATED_SEEN_WEIGHT,
  saved: 2,
} as const;

/** A pass is intentionally weaker than a positive list action but compounds. */
export const SWIPE_TASTE_WEIGHTS: Record<string, number> = {
  up: WATCHLIST_TASTE_WEIGHTS.top,
  right: WATCHLIST_TASTE_WEIGHTS.saved,
  down: WATCHLIST_TASTE_WEIGHTS.watched,
  left: -1,
};

/** A 30-day old pass contributes roughly 37% of its original suppression. */
export const TASTE_DECAY_DAYS = 30;

export const LOCAL_TASTE_EVENT_WEIGHTS: Record<TasteEventType, number> = {
  open_details: 1,
  watch_trailer: 2,
  share_title: 4,
  considered_save: 0.5,
  // Not standalone signals: they rescale their pass (PASS_DWELL_WEIGHTS).
  quick_pass: 0,
  considered_pass: 0,
  not_interested: 0,
  feed_pulse_good: 0,
  feed_pulse_bad: 0,
  feed_pulse_variety: 0,
};

/** Total weight of a pass once we know how long the card was looked at. */
const PASS_DWELL_WEIGHTS: Partial<Record<TasteEventType, number>> = {
  quick_pass: -1.5,
  considered_pass: -0.5,
  not_interested: -4,
};

export const COLD_START_GENRE_PRIOR = 1.5;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type SwipeTasteEvent = {
  direction: string;
  itemId?: string | null;
  genres?: readonly string[] | null;
  language?: string | null;
  kind?: 'movie' | 'tv' | null;
  occurredAt?: string | null;
  isUndone?: boolean;
};

export type WatchlistTasteEntry = {
  /** Optional title id lets local events dedupe precisely against this state. */
  itemId?: string | null;
  priority: 'top' | 'normal';
  watchedAt: string | null;
  genres: readonly string[];
  language?: string | null;
  kind?: 'movie' | 'tv' | null;
  reaction?: WatchReaction | null | undefined;
  rating?: number | null | undefined;
  /** TMDB vote average, for the "rated above the crowd" boost. */
  crowdRating?: number | null | undefined;
};

function emptyTaste(): TasteSignal {
  return {
    positiveGenres: {},
    negativeGenres: {},
    positiveLanguages: {},
    negativeLanguages: {},
    positiveKinds: {},
    negativeKinds: {},
    totalSwipes: 0,
  };
}

function add(record: Record<string, number>, key: string | null | undefined, weight: number) {
  if (!key) return;
  const normalized = key.trim().toLowerCase();
  if (!normalized) return;
  record[normalized] = (record[normalized] ?? 0) + weight;
}

function addDimensions(
  taste: TasteSignal,
  input: Pick<SwipeTasteEvent, 'genres' | 'language' | 'kind'>,
  weight: number,
) {
  const genreTarget = weight >= 0 ? taste.positiveGenres : taste.negativeGenres;
  const languageTarget = weight >= 0 ? taste.positiveLanguages : taste.negativeLanguages;
  const kindTarget = weight >= 0 ? taste.positiveKinds : taste.negativeKinds;
  const magnitude = Math.abs(weight);
  for (const genre of input.genres ?? []) add(genreTarget, genre, magnitude);
  add(languageTarget, input.language, magnitude);
  add(kindTarget, input.kind, magnitude);
}

function decayedWeight(weight: number, occurredAt: string | null | undefined, now: Date) {
  const occurredMs = occurredAt ? new Date(occurredAt).getTime() : Number.NaN;
  const daysOld = Number.isFinite(occurredMs)
    ? Math.max(0, (now.getTime() - occurredMs) / MS_PER_DAY)
    : 0;
  return weight * Math.exp(-daysOld / TASTE_DECAY_DAYS);
}

/**
 * Builds a backwards-compatible signal from raw swipe history. Positive swipe
 * directions use 5 (up), 2 (right) and 0.5 (down, i.e. seen with no opinion); callers that have a watchlist
 * should prefer buildWatchlistTasteSignal so state changes are reflected.
 */
export function buildTasteSignal(
  events: readonly SwipeTasteEvent[],
  opts: { now?: Date | undefined; tasteEvents?: readonly LocalTasteEvent[] } = {},
): TasteSignal {
  const now = opts.now ?? new Date();
  const taste = emptyTaste();
  const activePasses = new Map<string, number>();
  const passWeights = new Map<string, number>();
  for (const event of opts.tasteEvents ?? []) {
    const weight = PASS_DWELL_WEIGHTS[event.eventType];
    // The strongest statement wins when a title has several.
    if (weight != null) {
      passWeights.set(event.itemId, Math.min(weight, passWeights.get(event.itemId) ?? 0));
    }
  }

  for (const event of events) {
    if (event.isUndone) continue;
    const baseWeight = SWIPE_TASTE_WEIGHTS[event.direction];
    if (baseWeight == null) continue;
    const weight =
      event.direction === 'left' && event.itemId
        ? (passWeights.get(event.itemId) ?? baseWeight)
        : baseWeight;
    taste.totalSwipes++;
    addDimensions(taste, event, decayedWeight(weight, event.occurredAt, now));
    if (event.direction === 'left' && event.itemId) {
      const occurredMs = event.occurredAt ? new Date(event.occurredAt).getTime() : Number.NaN;
      activePasses.set(event.itemId, Number.isFinite(occurredMs) ? occurredMs : now.getTime());
    }
  }

  for (const event of opts.tasteEvents ?? []) {
    const weight = LOCAL_TASTE_EVENT_WEIGHTS[event.eventType];
    if (!weight) continue;
    const occurredMs = new Date(event.occurredAt).getTime();
    const passMs = activePasses.get(event.itemId);
    // Sharing is deliberate enough to count even for a passed title.
    if (
      event.eventType !== 'share_title' &&
      passMs != null &&
      (event.eventType === 'open_details' || occurredMs <= passMs)
    ) {
      continue;
    }
    addDimensions(
      taste,
      { genres: event.genres, kind: event.itemType },
      decayedWeight(weight, event.occurredAt, now),
    );
  }
  return taste;
}

/**
 * For You's authoritative profile: current watchlist state supplies positives
 * (Top 5, Saved 2, Seen 0.5). A rating or reaction overrides the state weight
 * and may be negative; passes supply the rest of the negative history.
 */
export function buildWatchlistTasteSignal(
  watchlist: readonly WatchlistTasteEntry[],
  passes: readonly SwipeTasteEvent[],
  opts: { now?: Date | undefined; tasteEvents?: readonly LocalTasteEvent[] | null } = {},
): TasteSignal {
  const taste = emptyTaste();
  const userMean = meanRating(watchlist.map((item) => item.rating));
  for (const item of watchlist) {
    const hasOpinion = item.rating != null || item.reaction != null;
    const weight = hasOpinion
      ? watchedWeight(item, { userMean, crowdRating: item.crowdRating })
      : item.priority === 'top'
        ? WATCHLIST_TASTE_WEIGHTS.top
        : item.watchedAt
          ? WATCHLIST_TASTE_WEIGHTS.watched
          : WATCHLIST_TASTE_WEIGHTS.saved;
    taste.totalSwipes++;
    addDimensions(taste, item, weight);
  }

  const passOnly = passes.filter((event) => !event.isUndone && event.direction === 'left');
  const allEvents = opts.tasteEvents ?? [];
  // Passive views would double-count a title already on the list; a share or a
  // slow, deliberate save is extra evidence on top of it.
  const now = opts.now ?? new Date();
  for (const event of allEvents) {
    const isShare = event.eventType === 'share_title';
    const isSlowSave =
      event.eventType === 'considered_save' &&
      watchlist.some((item) => item.itemId === event.itemId);
    if (!isShare && !isSlowSave) continue;
    addDimensions(
      taste,
      { genres: event.genres, kind: event.itemType },
      decayedWeight(LOCAL_TASTE_EVENT_WEIGHTS[event.eventType], event.occurredAt, now),
    );
  }
  const localTasteEvents = allEvents.filter(
    (event) =>
      event.eventType !== 'share_title' &&
      event.eventType !== 'considered_save' &&
      !watchlist.some((item) => matchesWatchlistState(event, item)),
  );
  const passSignal = buildTasteSignal(passOnly, {
    now: opts.now,
    tasteEvents: localTasteEvents,
  });
  taste.totalSwipes += passSignal.totalSwipes;
  for (const [key, value] of Object.entries(passSignal.positiveGenres))
    add(taste.positiveGenres, key, value);
  for (const [key, value] of Object.entries(passSignal.positiveLanguages))
    add(taste.positiveLanguages, key, value);
  for (const [key, value] of Object.entries(passSignal.positiveKinds))
    add(taste.positiveKinds, key, value);
  for (const [key, value] of Object.entries(passSignal.negativeGenres))
    add(taste.negativeGenres, key, value);
  for (const [key, value] of Object.entries(passSignal.negativeLanguages)) {
    add(taste.negativeLanguages, key, value);
  }
  for (const [key, value] of Object.entries(passSignal.negativeKinds))
    add(taste.negativeKinds, key, value);
  return taste;
}

function normalizedGenreSet(genres: readonly string[]): Set<string> {
  return new Set(genres.map((genre) => genre.trim().toLowerCase()).filter(Boolean));
}

/**
 * Watchlist entries are commonly passed as metadata-only projections. When a
 * title id is available, use it; otherwise compare the retained metadata so a
 * detail/trailer event cannot add a second positive weight for active state.
 */
function matchesWatchlistState(event: LocalTasteEvent, item: WatchlistTasteEntry): boolean {
  if (item.itemId) return event.itemId === item.itemId;
  if (item.kind != null && event.itemType !== item.kind) return false;
  const eventGenres = normalizedGenreSet(event.genres);
  const itemGenres = normalizedGenreSet(item.genres);
  if (eventGenres.size !== itemGenres.size) return false;
  return [...eventGenres].every((genre) => itemGenres.has(genre));
}

/** Adds the initial selected-genre prior without mutating its input. */
export function withColdStartPrior(
  taste: TasteSignal,
  selectedGenres: readonly string[] | null | undefined,
  prior: number = COLD_START_GENRE_PRIOR,
): TasteSignal {
  if (!selectedGenres || selectedGenres.length === 0) return taste;
  const positiveGenres = { ...taste.positiveGenres };
  for (const genre of selectedGenres) add(positiveGenres, genre, prior);
  return { ...taste, positiveGenres };
}
