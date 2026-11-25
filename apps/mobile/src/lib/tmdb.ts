import type { Title, TitleAvailability } from '@flixy/shared';
import { TitleSchema } from '@flixy/shared';
import Constants from 'expo-constants';
import { useSyncExternalStore } from 'react';

// Extra config from app.config.ts
const extra = (Constants.expoConfig?.extra ?? {}) as {
  tmdbApiKey?: string;
  tmdbReadAccessToken?: string;
};

const TMDB_API_KEY = extra.tmdbApiKey || '';
const TMDB_READ_ACCESS_TOKEN = extra.tmdbReadAccessToken || '';

// 429 retry / concurrency tuning (STAB-20).
export const TMDB_MAX_429_RETRIES = 3;
export const TMDB_DETAIL_CONCURRENCY = 5;
/** Max per-service discover queries per kind (keeps the TMDB request pool small). */
const MAX_DISCOVER_SERVICE_QUERIES = 6;
const TMDB_RETRY_BASE_MS = 500;
const TMDB_RETRY_MAX_MS = 8_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Retry-After (saniye veya HTTP tarihi) -> ms; yoksa null. */
function parseRetryAfterMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

const BASE_URL = 'https://api.themoviedb.org/3';
export const TMDB_REQUEST_TIMEOUT_MS = 12_000;

// TMDB returns localized titles/overviews when given a `language` param. We keep
// it in sync with the app language so movies AND series show up translated.
const TMDB_LANGUAGE_MAP: Record<string, string> = {
  en: 'en-US',
  tr: 'tr-TR',
  bg: 'bg-BG',
  de: 'de-DE',
  es: 'es-ES',
  fr: 'fr-FR',
  'pt-BR': 'pt-BR',
};

let tmdbLanguage = 'en-US';
const languageListeners = new Set<() => void>();

/** Returns the current TMDB language tag (e.g. "tr-TR"). */
export function getTmdbLanguage(): string {
  return tmdbLanguage;
}

function subscribeTmdbLanguage(listener: () => void): () => void {
  languageListeners.add(listener);
  return () => {
    languageListeners.delete(listener);
  };
}

/**
 * STAB-37: reactive TMDB language. Hooks that put the language in a query key
 * must use this so they re-render (and refetch) when the app language changes.
 */
export function useTmdbLanguage(): string {
  return useSyncExternalStore(subscribeTmdbLanguage, getTmdbLanguage, getTmdbLanguage);
}

/** Per-call options: abort signal from React Query and an explicit language. */
export type TmdbCallOptions = {
  signal?: AbortSignal;
  /** TMDB language tag (e.g. "tr-TR"); defaults to the current global value. */
  language?: string;
};

/** Sets the TMDB content language from an app locale code (e.g. "tr"). */
export function setTmdbLanguage(appLocale: string | null | undefined): void {
  if (!appLocale) return;
  const base = appLocale.split('-')[0] ?? appLocale;
  const next = TMDB_LANGUAGE_MAP[appLocale] ?? TMDB_LANGUAGE_MAP[base] ?? 'en-US';
  if (next === tmdbLanguage) return;
  tmdbLanguage = next;
  for (const listener of Array.from(languageListeners)) listener();
}

// Minimal TMDB response shapes. The final Title output is validated by
// TitleSchema.parse, so these only describe what the mapping reads.
type TmdbVideo = { type: string; site: string; key: string };
type TmdbProviderEntry = { provider_id: number };
type TmdbProvidersResult = Record<
  string,
  {
    flatrate?: TmdbProviderEntry[];
    rent?: TmdbProviderEntry[];
    buy?: TmdbProviderEntry[];
    free?: TmdbProviderEntry[];
    link?: string;
    [key: string]: TmdbProviderEntry[] | string | undefined;
  }
>;
type TmdbTitle = {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  runtime?: number;
  episode_run_time?: number[];
  number_of_seasons?: number;
  number_of_episodes?: number;
  genres?: { id: number }[];
  genre_ids?: number[];
  credits?: { crew?: { job?: string; name: string }[]; cast?: { name: string }[] };
  created_by?: { name: string }[];
  videos?: { results: TmdbVideo[] };
  'watch/providers'?: { results?: TmdbProvidersResult };
  vote_average?: number;
  popularity?: number;
  original_language?: string;
  tagline?: string;
  media_type?: string;
};
type TmdbListResponse = { results?: TmdbTitle[] };

// Mappings for genres
export const TMDB_MOVIE_GENRES: Record<number, string> = {
  28: 'action',
  12: 'adventure',
  16: 'animation',
  35: 'comedy',
  80: 'crime',
  99: 'documentary',
  18: 'drama',
  10751: 'family',
  14: 'fantasy',
  36: 'history',
  27: 'horror',
  10402: 'music',
  10752: 'war',
  37: 'western',
  9648: 'mystery',
  10749: 'romance',
  878: 'sci_fi',
  53: 'thriller',
};

export const TMDB_TV_GENRES: Record<number, string> = {
  10759: 'action', // Action & Adventure
  16: 'animation',
  35: 'comedy',
  80: 'crime',
  99: 'documentary',
  18: 'drama',
  10751: 'family',
  10765: 'sci_fi', // Sci-Fi & Fantasy
  9648: 'mystery',
  10768: 'war', // War & Politics
  37: 'western',
};

export const FLIXY_TO_TMDB_MOVIE_GENRE: Record<string, number> = {
  action: 28,
  adventure: 12,
  animation: 16,
  comedy: 35,
  crime: 80,
  documentary: 99,
  drama: 18,
  family: 10751,
  fantasy: 14,
  history: 36,
  horror: 27,
  mystery: 9648,
  romance: 10749,
  sci_fi: 878,
  thriller: 53,
  music: 10402,
  war: 10752,
  western: 37,
};

export const FLIXY_TO_TMDB_TV_GENRE: Record<string, number> = {
  action: 10759,
  adventure: 10759,
  animation: 16,
  comedy: 35,
  crime: 80,
  documentary: 99,
  drama: 18,
  family: 10751,
  fantasy: 10765,
  sci_fi: 10765,
  mystery: 9648,
  war: 10768,
  western: 37,
};

// Provider mappings. One service can have several TMDB ids: they differ by
// region (Prime Video) or by subscription tier (Paramount+, Peacock).
export const FLIXY_TO_TMDB_PROVIDER: Record<string, number[]> = {
  netflix: [8, 1796],
  prime_video: [9, 119, 2100],
  disney_plus: [337],
  hbo_max: [1899, 384],
  apple_tv: [350],
  hulu: [15],
  mubi: [11],
  paramount: [531, 2303, 2616],
  peacock: [386, 387],
  exxen: [1791],
  movistar: [2241, 149],
  canal_plus: [381],
  globoplay: [307],
};

export const TMDB_TO_FLIXY_PROVIDER: Record<number, string> = {
  // 2 is the Apple TV store, kept so rent/buy offers still show.
  2: 'apple_tv',
  ...Object.fromEntries(
    Object.entries(FLIXY_TO_TMDB_PROVIDER).flatMap(([serviceId, ids]) =>
      ids.map((id) => [id, serviceId]),
    ),
  ),
};

/**
 * Deterministically maps TMDB integer IDs & content types to a valid UUID format.
 * - 'movie' maps to variant 'a000'
 * - 'tv' maps to variant 'b000'
 */
export function tmdbIdToUuid(tmdbId: number, type: 'movie' | 'tv'): string {
  const prefix = type === 'movie' ? 'a000' : 'b000';
  return `00000000-0000-4000-${prefix}-${String(tmdbId).padStart(12, '0')}`;
}

/**
 * Reverses a deterministic UUID back to TMDB ID and content type.
 */
export function uuidToTmdbId(uuid: string): { tmdbId: number; type: 'movie' | 'tv' } | null {
  const match = uuid.match(/^00000000-0000-4000-(a000|b000)-(\d{12})$/);
  if (!match || !match[2]) return null;
  return {
    type: match[1] === 'a000' ? 'movie' : 'tv',
    tmdbId: Number.parseInt(match[2], 10),
  };
}

// In-memory request deduplication cache to prevent concurrent N+1 or burst request loops.
// Entries are ref-counted: one caller aborting (unmounted query) must not cancel the
// shared request for the others; the fetch aborts only when nobody is waiting anymore.
type PendingRequest = { promise: Promise<unknown>; controller: AbortController; refs: number };
const pendingRequests = new Map<string, PendingRequest>();

function abortError(): Error {
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

/** Resolves with `promise` but rejects early (AbortError) when `signal` aborts. */
function raceWithSignal<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
  onAbort: () => void,
): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      onAbort();
      reject(abortError());
    };
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      },
    );
  });
}

/**
 * Helper to call the TMDB API
 */
async function callTmdb(
  endpoint: string,
  params: Record<string, string> = {},
  options: TmdbCallOptions = {},
): Promise<unknown> {
  // STAB-01: with the v4 read token we authenticate via the Bearer header only,
  // so the key never lands in the URL (Sentry breadcrumbs, logs, proxies).
  // The query-string key is kept only as a fallback when no token exists.
  if (!TMDB_READ_ACCESS_TOKEN && !TMDB_API_KEY) {
    throw new Error('TMDB_API_KEY is not configured.');
  }
  const callerSignal = options.signal;
  if (callerSignal?.aborted) throw abortError();
  const queryParams = new URLSearchParams({
    language: options.language ?? tmdbLanguage,
    ...params,
  });
  if (!TMDB_READ_ACCESS_TOKEN) queryParams.set('api_key', TMDB_API_KEY);
  const url = `${BASE_URL}${endpoint}?${queryParams.toString()}`;

  const release = (entry: PendingRequest) => {
    entry.refs -= 1;
    if (entry.refs <= 0) {
      entry.controller.abort();
      if (pendingRequests.get(url) === entry) pendingRequests.delete(url);
    }
  };

  const cached = pendingRequests.get(url);
  if (cached) {
    cached.refs += 1;
    return raceWithSignal(cached.promise, callerSignal, () => release(cached));
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (TMDB_READ_ACCESS_TOKEN) {
    headers.Authorization = `Bearer ${TMDB_READ_ACCESS_TOKEN}`;
  }

  const shared = new AbortController();

  // STAB-21: zaman asimi govde indirmeyi de kapsar; yarim kalan bir govde ortak
  // (dedupe) promise'i ve ayni URL'yi bekleyen herkesi sonsuza dek asmasin.
  type Attempt = { response: Response; body: unknown };
  const attempt = async (): Promise<Attempt> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TMDB_REQUEST_TIMEOUT_MS);
    const onSharedAbort = () => controller.abort();
    if (shared.signal.aborted) controller.abort();
    else shared.signal.addEventListener('abort', onSharedAbort, { once: true });
    try {
      const response = await fetch(url, { headers, signal: controller.signal });
      const body = response.ok ? await response.json() : undefined;
      return { response, body };
    } finally {
      clearTimeout(timeout);
      shared.signal.removeEventListener('abort', onSharedAbort);
    }
  };

  const promise = (async () => {
    let { response, body } = await attempt();
    // STAB-20: 429 -> back off (honouring Retry-After) and retry a few times.
    for (
      let retry = 0;
      !response.ok && response.status === 429 && retry < TMDB_MAX_429_RETRIES;
      retry++
    ) {
      const retryAfter = parseRetryAfterMs(response.headers?.get?.('Retry-After'));
      const backoff = Math.min(TMDB_RETRY_BASE_MS * 2 ** retry, TMDB_RETRY_MAX_MS);
      await sleep(Math.min(retryAfter ?? backoff, TMDB_RETRY_MAX_MS));
      if (shared.signal.aborted) throw abortError();
      ({ response, body } = await attempt());
    }
    if (!response.ok) {
      const error = new Error(
        `TMDB API call failed: ${response.status} ${response.statusText}`,
      ) as Error & { status: number };
      error.status = response.status;
      throw error;
    }
    return body;
  })();

  const entry: PendingRequest = { promise, controller: shared, refs: 1 };
  pendingRequests.set(url, entry);
  const cleanup = () => {
    if (pendingRequests.get(url) === entry) pendingRequests.delete(url);
  };
  promise.then(cleanup, cleanup);
  return raceWithSignal(promise, callerSignal, () => release(entry));
}

/**
 * Maps TMDB API provider results to Flixy TitleAvailability
 */
function mapTmdbProvidersToAvailability(
  results: TmdbProvidersResult | undefined,
  filterRegion?: string,
): TitleAvailability[] {
  if (!results) return [];
  const availability: TitleAvailability[] = [];
  const regions = filterRegion ? [filterRegion.toUpperCase()] : Object.keys(results);

  for (const region of regions) {
    const data = results[region];
    if (!data) continue;

    const categories = [
      { key: 'flatrate', type: 'subscription' as const },
      { key: 'rent', type: 'rent' as const },
      { key: 'buy', type: 'buy' as const },
      { key: 'free', type: 'free' as const },
    ];

    for (const { key, type } of categories) {
      const providers = data[key];
      if (Array.isArray(providers)) {
        for (const provider of providers) {
          const serviceId = TMDB_TO_FLIXY_PROVIDER[provider.provider_id];
          if (serviceId) {
            availability.push({
              serviceId,
              region: region.toUpperCase(),
              offerType: type,
              deepLink: data.link || null,
              observedAt: new Date().toISOString(),
            });
          }
        }
      }
    }
  }
  return availability;
}

/**
 * Translates a TMDB API details response to the Flixy Title object
 */
export function mapTmdbToTitle(
  tmdbData: TmdbTitle,
  type: 'movie' | 'tv',
  providersResult?: TmdbProvidersResult,
): Title {
  const id = tmdbIdToUuid(tmdbData.id, type);
  const releaseDate = type === 'movie' ? tmdbData.release_date : tmdbData.first_air_date;
  const yearStr = releaseDate?.split('-')[0];
  const releaseYear = yearStr ? Number.parseInt(yearStr, 10) : null;
  const runtime = type === 'movie' ? tmdbData.runtime : tmdbData.episode_run_time?.[0] || null;

  // Parse genres
  const genres: string[] = [];
  if (Array.isArray(tmdbData.genres)) {
    for (const g of tmdbData.genres) {
      const mapped = type === 'movie' ? TMDB_MOVIE_GENRES[g.id] : TMDB_TV_GENRES[g.id];
      if (mapped) genres.push(mapped);
    }
  } else if (Array.isArray(tmdbData.genre_ids)) {
    for (const gid of tmdbData.genre_ids) {
      const mapped = type === 'movie' ? TMDB_MOVIE_GENRES[gid] : TMDB_TV_GENRES[gid];
      if (mapped) genres.push(mapped);
    }
  }

  // Parse crew & cast from credits
  const directors: string[] = [];
  const creators: string[] = [];
  const cast: string[] = [];

  if (tmdbData.credits) {
    if (Array.isArray(tmdbData.credits.crew)) {
      for (const member of tmdbData.credits.crew) {
        if (member.job === 'Director') {
          directors.push(member.name);
        }
      }
    }
    if (Array.isArray(tmdbData.credits.cast)) {
      for (const actor of tmdbData.credits.cast.slice(0, 10)) {
        cast.push(actor.name);
      }
    }
  }

  if (type === 'tv' && Array.isArray(tmdbData.created_by)) {
    for (const creator of tmdbData.created_by) {
      creators.push(creator.name);
    }
  }

  // Find trailer key
  let trailerKey: string | null = null;
  if (tmdbData.videos && Array.isArray(tmdbData.videos.results)) {
    const youtubeVideos = tmdbData.videos.results.filter(
      (v: TmdbVideo) => v.site === 'YouTube' && Boolean(v.key),
    );
    const trailer =
      youtubeVideos.find((v: TmdbVideo) => v.type === 'Trailer') ??
      youtubeVideos.find((v: TmdbVideo) => v.type === 'Teaser');
    if (trailer) {
      trailerKey = trailer.key;
    }
  }

  // Get availability
  const availability = mapTmdbProvidersToAvailability(
    providersResult || tmdbData['watch/providers']?.results,
  );

  return TitleSchema.parse({
    id,
    tmdbId: tmdbData.id,
    kind: type,
    title: tmdbData.title || tmdbData.name || '',
    originalTitle: tmdbData.original_title || tmdbData.original_name || null,
    overview: tmdbData.overview || null,
    posterUrl: tmdbData.poster_path
      ? `https://image.tmdb.org/t/p/w780${tmdbData.poster_path}`
      : null,
    backdropUrl: tmdbData.backdrop_path
      ? `https://image.tmdb.org/t/p/w1280${tmdbData.backdrop_path}`
      : null,
    trailerKey,
    releaseYear,
    runtimeMinutes: runtime || null,
    contentRating: null,
    imdbRating: tmdbData.vote_average || null,
    criticScore: null,
    popularity: tmdbData.popularity || 0,
    genres,
    numberOfSeasons: type === 'tv' ? (tmdbData.number_of_seasons ?? null) : null,
    numberOfEpisodes: type === 'tv' ? (tmdbData.number_of_episodes ?? null) : null,
    language: tmdbData.original_language || null,
    tagline: tmdbData.tagline || null,
    directors,
    creators,
    cast,
    availability,
  });
}

/**
 * Fetches a single title's details by TMDB ID
 */
export async function fetchTmdbTitle(
  tmdbId: number,
  type: 'movie' | 'tv',
  options: TmdbCallOptions = {},
): Promise<Title> {
  const data = await callTmdb(
    `/${type}/${tmdbId}`,
    { append_to_response: 'credits,videos,watch/providers' },
    options,
  );
  return mapTmdbToTitle(data as TmdbTitle, type);
}

export type TmdbTitlesByIdsResult = {
  titles: Title[];
  /** ids whose fetch failed with a (possibly transient) error: not "not found". */
  failedIds: string[];
};

/** Runs `worker` over `items` with at most `limit` in flight. */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index] as T);
    }
  });
  await Promise.all(runners);
  return results;
}

/**
 * Fetches multiple titles by UUIDs with bounded concurrency and reports which
 * ids failed so callers can avoid caching a degraded result as success.
 * A 404 is a permanent "gone" and is not counted as failed.
 */
export async function fetchTmdbTitlesByIdsDetailed(
  uuids: string[],
  options: TmdbCallOptions = {},
): Promise<TmdbTitlesByIdsResult> {
  const failedIds: string[] = [];
  const results = await mapWithConcurrency(uuids, TMDB_DETAIL_CONCURRENCY, async (uuid) => {
    const tmdbInfo = uuidToTmdbId(uuid);
    if (!tmdbInfo) return null;
    if (options.signal?.aborted) throw abortError();
    try {
      return await fetchTmdbTitle(tmdbInfo.tmdbId, tmdbInfo.type, options);
    } catch (e) {
      // Iptal edilen sorgu hata sayilmaz; yukari firlat ki React Query iptal etsin.
      if (options.signal?.aborted) throw e;
      if ((e as { status?: number })?.status !== 404) failedIds.push(uuid);
      console.error(`Failed to fetch TMDB details for ${uuid}`, e);
      return null;
    }
  });
  return { titles: results.filter((t): t is Title => t !== null), failedIds };
}

/**
 * Fetches multiple titles by UUIDs (e.g. for watchlist load). Failed ids are
 * dropped (legacy behaviour); use fetchTmdbTitlesByIdsDetailed to see them.
 */
export async function fetchTmdbTitlesByIds(
  uuids: string[],
  options: TmdbCallOptions = {},
): Promise<Title[]> {
  return (await fetchTmdbTitlesByIdsDetailed(uuids, options)).titles;
}

export type TmdbDiscoverFilter = {
  region?: string | undefined;
  serviceIds?: string[] | undefined;
  genres?: string[] | undefined;
  kinds?: ('movie' | 'tv')[] | undefined;
  minYear?: number | undefined;
  maxYear?: number | undefined;
  /** Origin country ISO-3166 alpha-2 filter (e.g. "TR", "US", "KR"). */
  originCountry?: string | undefined;
  /** Vibe-derived genre OR-list merged into `with_genres`. */
  vibeGenres?: string[] | undefined;
  limit?: number | undefined;
  page?: number | undefined;
};

// ISO-3166 alpha-2 -> ISO-639-1 used to drive TMDB `with_original_language`.
const COUNTRY_LANGUAGE_MAP: Record<string, string> = {
  US: 'en',
  GB: 'en',
  TR: 'tr',
  KR: 'ko',
  JP: 'ja',
  IN: 'hi',
  DE: 'de',
  ES: 'es',
  FR: 'fr',
  IT: 'it',
  BR: 'pt',
  MX: 'es',
};

/**
 * Queries TMDB discover endpoint based on filters.
 * No longer executes N+1 calls to fetch providers; maps immediately.
 */
export async function discoverTmdbTitles(
  filter: TmdbDiscoverFilter,
  options: TmdbCallOptions = {},
): Promise<Title[]> {
  const kinds = filter.kinds && filter.kinds.length > 0 ? filter.kinds : (['movie', 'tv'] as const);
  const results: Title[] = [];

  // STAB-39: TMDB'nin `with_watch_providers=a|b` OR filtresi hangi sağlayıcının
  // eşleştiğini söylemez. Her servis için ayrı sorgu atıp availability'yi yalnızca
  // gerçekten eşleşen servise yazıyoruz. İstek havuzunu korumak için servis sayısı
  // sınırlı ve eşzamanlılık TMDB_DETAIL_CONCURRENCY ile kısıtlı.
  // `providerId` is TMDB's OR-list, e.g. "9|119".
  const serviceTargets: { serviceId: string; providerId: string }[] = [];
  const seenProviders = new Set<string>();
  for (const serviceId of filter.serviceIds ?? []) {
    const providerId = FLIXY_TO_TMDB_PROVIDER[serviceId]?.join('|');
    if (!providerId || seenProviders.has(providerId)) continue;
    seenProviders.add(providerId);
    serviceTargets.push({ serviceId, providerId });
    if (serviceTargets.length >= MAX_DISCOVER_SERVICE_QUERIES) break;
  }

  const region = filter.region || 'US';
  const originCountry = filter.originCountry?.toUpperCase();
  const originalLanguage = originCountry ? COUNTRY_LANGUAGE_MAP[originCountry] : undefined;

  // Merge explicit genres + vibe-derived genres into a single OR-list so the
  // user can stack "preferred genres" and "vibes" without one cancelling the
  // other out.
  const mergedGenres = Array.from(
    new Set([...(filter.genres ?? []), ...(filter.vibeGenres ?? [])]),
  );

  const failures: unknown[] = [];
  const buildParams = (kind: 'movie' | 'tv'): Record<string, string> => {
    const params: Record<string, string> = {
      sort_by: 'popularity.desc',
      watch_region: region,
    };

    if (filter.page && filter.page > 1) {
      params.page = String(filter.page);
    }

    if (mergedGenres.length > 0) {
      const genreIds = mergedGenres
        .map((g) => (kind === 'movie' ? FLIXY_TO_TMDB_MOVIE_GENRE[g] : FLIXY_TO_TMDB_TV_GENRE[g]))
        .filter(Boolean);
      if (genreIds.length > 0) {
        // OR-match on the selected genres. We deliberately do NOT add
        // `without_genres` here: excluding every non-selected genre forced an
        // exact-subset match, which starved the deck and made filtering feel
        // broken (most titles carry a secondary genre the user didn't pick).
        params.with_genres = genreIds.join('|');
      }
    }

    // Origin country / original language filter. TMDB's discover endpoints
    // accept `with_origin_country` (movie + tv) and `with_original_language`.
    // We use both to be robust across endpoints that may not return origin_country.
    if (originCountry) {
      params.with_origin_country = originCountry;
    }
    if (originalLanguage) {
      params.with_original_language = originalLanguage;
    }

    if (filter.minYear) {
      const yearKey = kind === 'movie' ? 'primary_release_date.gte' : 'first_air_date.gte';
      params[yearKey] = `${filter.minYear}-01-01`;
    }
    if (filter.maxYear) {
      const yearKey = kind === 'movie' ? 'primary_release_date.lte' : 'first_air_date.lte';
      params[yearKey] = `${filter.maxYear}-12-31`;
    }

    return params;
  };

  const runQuery = async (
    kind: 'movie' | 'tv',
    params: Record<string, string>,
    serviceId: string | null,
    perQueryLimit: number,
  ): Promise<Title[]> => {
    try {
      const data = await callTmdb(`/discover/${kind}`, params, options);
      const items = ((data as TmdbListResponse).results || []).slice(0, perQueryLimit);
      const observedAt = new Date().toISOString();
      return items.map((item: TmdbTitle) => {
        const title = mapTmdbToTitle(item, kind);
        // Yalnızca TMDB'nin bu sorguda gerçekten eşleştirdiği servis yazılır.
        if (serviceId) {
          title.availability = [
            {
              serviceId,
              region: region.toUpperCase(),
              offerType: 'subscription' as const,
              deepLink: null,
              observedAt,
            },
          ];
        }
        return title;
      });
    } catch (e) {
      if (options.signal?.aborted) throw e;
      console.error(`Failed to discover TMDB titles for ${kind}`, e);
      failures.push(e);
      return [];
    }
  };

  // Her (tür, servis) çifti bir sorgu; servis filtresi yoksa tür başına tek sorgu.
  type DiscoverJob = { kind: 'movie' | 'tv'; serviceId: string | null; providerId: string | null };
  const jobs: DiscoverJob[] = [];
  for (const kind of kinds) {
    if (serviceTargets.length === 0) {
      jobs.push({ kind, serviceId: null, providerId: null });
    } else {
      for (const target of serviceTargets) jobs.push({ kind, ...target });
    }
  }
  const totalLimit = filter.limit || 30;
  const jobOutputs = await mapWithConcurrency(jobs, TMDB_DETAIL_CONCURRENCY, async (job) => {
    const params = buildParams(job.kind);
    if (job.providerId != null) params.with_watch_providers = job.providerId;
    const perQueryLimit =
      serviceTargets.length > 1
        ? Math.max(5, Math.ceil(totalLimit / serviceTargets.length))
        : totalLimit;
    return runQuery(job.kind, params, job.serviceId, perQueryLimit);
  });

  // STAB-20: her sorgu başarısızsa boş "başarı" yerine hatayı yüzeye çıkar.
  if (failures.length > 0 && failures.length === jobs.length) throw failures[0];

  // Aynı başlık birden fazla servisten gelirse availability'ler birleştirilir.
  const merged = new Map<string, Title>();
  for (const list of jobOutputs) {
    for (const title of list) {
      const prev = merged.get(title.id);
      if (!prev) {
        merged.set(title.id, title);
        continue;
      }
      const have = new Set(prev.availability.map((a) => a.serviceId));
      for (const av of title.availability) {
        if (!have.has(av.serviceId)) prev.availability.push(av);
      }
    }
  }
  results.push(...merged.values());

  // Keep each requested kind's page. Sorting then globally slicing this merged
  // array made high-popularity TV results evict every movie before the deck
  // composer could apply its movie/series balance policy.
  return results.sort((a, b) => b.popularity - a.popularity);
}

/**
 * Search multi-search endpoint. Maps immediately without N+1 providers fetches.
 */
export async function searchTmdbTitles(
  query: string,
  options: TmdbCallOptions = {},
): Promise<Title[]> {
  try {
    const data = await callTmdb('/search/multi', { query }, options);
    const results = (data as TmdbListResponse).results || [];

    const validItems = results.filter(
      (item: TmdbTitle) => item.media_type === 'movie' || item.media_type === 'tv',
    );

    return validItems
      .slice(0, 20)
      .map((item: TmdbTitle) => {
        return mapTmdbToTitle(item, item.media_type as 'movie' | 'tv');
      })
      .sort((a: Title, b: Title) => b.popularity - a.popularity);
  } catch (e) {
    // STAB-20: do not turn a failure into "no results"; callers decide.
    if (!options.signal?.aborted) console.error('TMDB Search failed', e);
    throw e;
  }
}
