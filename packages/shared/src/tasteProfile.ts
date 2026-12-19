import { reactionFromRating, watchedWeight } from './rating';
import type { WatchReaction } from './schemas/watchlist';
import { WATCHLIST_TASTE_WEIGHTS } from './taste';

/** One watchlist title with the metadata needed to describe the user's taste. */
export type ProfileEntry = {
  title: string;
  year: number | null;
  kind: 'movie' | 'tv';
  genres: readonly string[];
  posterUrl: string | null;
  priority: 'top' | 'normal';
  watchedAt: string | null;
  rating?: number | null | undefined;
  reaction?: WatchReaction | null | undefined;
};

export type TasteProfile = {
  /** Best first; `share` is relative to the strongest genre (0..1]. */
  topGenres: { id: string; share: number }[];
  loved: ProfileEntry[];
  liked: ProfileEntry[];
  disliked: ProfileEntry[];
  /** Watched without a clear opinion (unrated or middling). */
  seen: ProfileEntry[];
  /** Saved, not watched yet. */
  saved: ProfileEntry[];
  watchedCount: number;
  ratedCount: number;
  averageRating: number | null;
  movieShare: number;
};

const TOP_GENRE_COUNT = 5;

function bucketOf(entry: ProfileEntry): 'loved' | 'liked' | 'disliked' | 'seen' | 'saved' {
  const opinion = entry.rating != null ? reactionFromRating(entry.rating) : entry.reaction;
  if (opinion === 'meh') return 'seen';
  if (opinion) return opinion;
  if (entry.priority === 'top') return 'loved';
  return entry.watchedAt ? 'seen' : 'saved';
}

function entryWeight(entry: ProfileEntry): number {
  if (entry.rating != null || entry.reaction != null) return watchedWeight(entry);
  if (entry.priority === 'top') return WATCHLIST_TASTE_WEIGHTS.top;
  return entry.watchedAt ? WATCHLIST_TASTE_WEIGHTS.watched : WATCHLIST_TASTE_WEIGHTS.saved;
}

export function buildTasteProfile(entries: readonly ProfileEntry[]): TasteProfile {
  const buckets = {
    loved: [] as ProfileEntry[],
    liked: [] as ProfileEntry[],
    disliked: [] as ProfileEntry[],
    seen: [] as ProfileEntry[],
    saved: [] as ProfileEntry[],
  };
  const genres = new Map<string, number>();
  for (const entry of entries) {
    buckets[bucketOf(entry)].push(entry);
    const weight = entryWeight(entry);
    for (const genre of entry.genres) genres.set(genre, (genres.get(genre) ?? 0) + weight);
  }
  // Stable: scored titles first (highest first), the rest keep their order.
  for (const list of Object.values(buckets)) {
    list.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
  }

  const ranked = [...genres.entries()]
    .filter(([, weight]) => weight > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_GENRE_COUNT);
  const strongest = ranked[0]?.[1] ?? 1;
  const scores = entries.flatMap((e) => (e.rating != null ? [e.rating] : []));

  return {
    ...buckets,
    topGenres: ranked.map(([id, weight]) => ({ id, share: weight / strongest })),
    watchedCount: entries.filter((e) => e.watchedAt).length,
    ratedCount: entries.filter((e) => e.rating != null || e.reaction != null).length,
    averageRating: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
    movieShare: entries.length
      ? entries.filter((e) => e.kind === 'movie').length / entries.length
      : 0,
  };
}
