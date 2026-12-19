import type { ProfileEntry, TasteProfile } from './tasteProfile';

type PublicTitle = {
  title: string;
  year: number | null;
  kind: 'movie' | 'tv';
  rating?: number;
  poster: string | null;
};

/** Exactly what becomes public. Anything not listed here stays private. */
export type PublicTasteSnapshot = {
  v: 1;
  name: string;
  region: string | null;
  genres: string[];
  loved: PublicTitle[];
  liked: PublicTitle[];
  disliked: PublicTitle[];
  seen: PublicTitle[];
  saved: PublicTitle[];
};

// Mirrors the page renderer and keeps the row under the 64 KB limit.
const LIMITS = { loved: 40, liked: 30, disliked: 20, seen: 40, saved: 30 } as const;

const publicTitle = (entry: ProfileEntry): PublicTitle => ({
  title: entry.title.slice(0, 120),
  year: entry.year,
  kind: entry.kind,
  ...(entry.rating != null ? { rating: entry.rating } : {}),
  poster: entry.posterUrl,
});

export function buildPublicSnapshot(
  profile: TasteProfile,
  options: {
    name?: string | null | undefined;
    region?: string | null | undefined;
    genreName: (id: string) => string;
  },
): PublicTasteSnapshot {
  const pick = (key: keyof typeof LIMITS) => profile[key].slice(0, LIMITS[key]).map(publicTitle);
  return {
    v: 1,
    name: (options.name ?? '').trim().slice(0, 60),
    region: options.region ?? null,
    genres: profile.topGenres.map((g) => options.genreName(g.id)),
    loved: pick('loved'),
    liked: pick('liked'),
    disliked: pick('disliked'),
    seen: pick('seen'),
    saved: pick('saved'),
  };
}
