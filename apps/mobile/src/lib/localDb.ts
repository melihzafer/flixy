import type { TasteEvent, TasteEventType } from '@flixy/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

export type LocalWatchlistItem = {
  id: string;
  user_id: string;
  title_id: string;
  priority: 'top' | 'normal';
  position: number;
  added_at: string;
  watched_at: string | null;
  removed_at: string | null;
  reaction?: 'loved' | 'liked' | 'disliked' | null | undefined;
  rating?: number | null | undefined;
  reacted_at?: string | null | undefined;
};

export type LocalSwipe = {
  event_id: string;
  user_id: string;
  title_id: string;
  direction: string;
  occurred_at: string;
  session_id: string;
  discovery_session_id?: string | null;
  deck_position: number;
  region: string;
  filters_snapshot: Record<string, unknown>;
  is_undone?: boolean;
  /** True until the immutable event is acknowledged by the remote store. */
  sync_pending?: boolean;
  /** Legacy queue field retained so pre-snapshot passes still influence taste. */
  genres?: string[];
  title_snapshot?: {
    genres: string[];
    language: string | null;
    kind: 'movie' | 'tv' | null;
  };
};

export type LocalTasteEvent = TasteEvent & {
  userId: string;
};

export type LocalProfile = {
  id: string;
  region: string;
  language: string;
  name?: string;
  handle?: string;
  avatar_url?: string;
  created_at?: string;
};

export type LocalPreferences = {
  user_id: string;
  selected_services: string[];
  selected_genres: string[];
  excluded_genres: string[];
  preferred_languages: string[];
  excluded_languages: string[];
  notifications_enabled: boolean;
  onboarding_completed_at: string | null;
  cold_start_completed_at: string | null;
  updated_at: string;
};

/**
 * A card the user actually SAW at the top of the deck but did not swipe.
 * Consumed by the deck exclusion builder as `shownLast7d` so the next app
 * open leads with unseen titles instead of replaying yesterday's deck.
 */
export type LocalImpression = {
  user_id: string;
  title_id: string;
  seen_at: string;
};

export type LocalCredential = {
  email: string;
  passwordHash: string;
  userId: string;
  createdAt?: string;
};

const WATCHLIST_KEY = 'flixy.local_db.watchlist.v3';
const SWIPES_KEY = 'flixy.local_db.swipes.v3';
const PREFS_KEY = 'flixy.local_db.prefs.v3';
const PROFILE_KEY = 'flixy.local_db.profile.v3';
const CREDENTIALS_KEY = 'flixy.local_db.credentials.v3';
const TASTE_EVENTS_KEY = 'flixy.local_db.taste_events.v1';
const IMPRESSIONS_KEY = 'flixy.local_db.impressions.v1';
const LOCAL_PASSWORD_HASH_PREFIX = 'sha256:';

const SCHEMA_VERSION = 1;

let watchlistCache: LocalWatchlistItem[] = [];
let swipesCache: LocalSwipe[] = [];
let prefsCache: Record<string, LocalPreferences> = {};
let profileCache: Record<string, LocalProfile> = {};
let credentialsCache: Record<string, LocalCredential> = {};
let tasteEventsCache: LocalTasteEvent[] = [];
let impressionsCache: LocalImpression[] = [];

// Keys whose stored value has been read successfully. A key that failed to
// load (e.g. Android "Row too big to fit into CursorWindow") must NEVER be
// persisted, otherwise the partial in-memory state would overwrite real data.
const hydratedKeys = new Set<string>();
// Single shared in-flight hydrate so concurrent accessors do not race.
let hydrateInFlight: Promise<void> | null = null;
// Bumped by clearUserMemory so a hydrate started before the clear cannot
// write stale data into the freshly reset caches.
let hydrateGeneration = 0;

/** Per-user hard cap for swipe history (keeps the blob well under ~2MB). */
const SWIPE_MAX_PER_USER = 3000;

// Migration shim for versioned AsyncStorage JSON structures
function parseVersionedData<T>(rawJson: string, defaultValue: T): T {
  try {
    const parsed = JSON.parse(rawJson);
    if (parsed && typeof parsed === 'object' && 'schema_version' in parsed) {
      // Versioned format: run migrators if schema_version < SCHEMA_VERSION
      return parsed.data == null ? defaultValue : (parsed.data as T);
    }
    // Legacy unversioned format
    return parsed == null ? defaultValue : (parsed as T);
  } catch (e) {
    console.error('Failed to parse versioned data', e);
    return defaultValue;
  }
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseObjectArray<T>(rawJson: string, defaultValue: T[]): T[] {
  const parsed = parseVersionedData<unknown>(rawJson, null);
  if (!Array.isArray(parsed)) return defaultValue;
  // A malformed element must not make a later accessor crash after reload.
  return parsed.filter(isObjectRecord) as T[];
}

function parseObjectMap<T>(rawJson: string, defaultValue: Record<string, T>): Record<string, T> {
  const parsed = parseVersionedData<unknown>(rawJson, null);
  if (!isObjectRecord(parsed)) return defaultValue;
  return Object.fromEntries(
    Object.entries(parsed).filter(([, value]) => isObjectRecord(value)),
  ) as Record<string, T>;
}

function wrapVersionedData<T>(data: T) {
  return JSON.stringify({
    schema_version: SCHEMA_VERSION,
    data,
  });
}

type HydrateSpec = {
  key: string;
  load: (raw: string) => void;
};

/** Merge a freshly loaded array with rows written in memory before it loaded. */
function mergeArray<T>(loaded: T[], memory: T[], id: (row: T) => string): T[] {
  if (memory.length === 0) return loaded;
  // In-memory rows are newer than the stored ones: they win on a collision.
  const inMemory = new Set(memory.map(id));
  return [...loaded.filter((row) => !inMemory.has(id(row))), ...memory];
}

const HYDRATE_SPECS: HydrateSpec[] = [
  {
    key: WATCHLIST_KEY,
    load: (raw) => {
      watchlistCache = mergeArray(
        parseObjectArray<LocalWatchlistItem>(raw, []),
        watchlistCache,
        (w) => `${w.user_id}:${w.title_id}`,
      );
    },
  },
  {
    key: SWIPES_KEY,
    load: (raw) => {
      swipesCache = mergeArray(
        parseObjectArray<LocalSwipe>(raw, []),
        swipesCache,
        (s) => s.event_id,
      );
    },
  },
  {
    key: PREFS_KEY,
    load: (raw) => {
      prefsCache = {
        ...parseObjectMap<LocalPreferences>(raw, {}),
        ...prefsCache,
      };
    },
  },
  {
    key: PROFILE_KEY,
    load: (raw) => {
      profileCache = {
        ...parseObjectMap<LocalProfile>(raw, {}),
        ...profileCache,
      };
    },
  },
  {
    key: CREDENTIALS_KEY,
    load: (raw) => {
      credentialsCache = {
        ...parseObjectMap<LocalCredential>(raw, {}),
        ...credentialsCache,
      };
    },
  },
  {
    key: TASTE_EVENTS_KEY,
    load: (raw) => {
      tasteEventsCache = mergeArray(
        parseObjectArray<LocalTasteEvent>(raw, []),
        tasteEventsCache,
        (e) => e.eventId,
      );
    },
  },
  {
    key: IMPRESSIONS_KEY,
    load: (raw) => {
      impressionsCache = mergeArray(
        parseObjectArray<LocalImpression>(raw, []),
        impressionsCache,
        (i) => `${i.user_id}:${i.title_id}`,
      );
    },
  },
];

async function hydrateKey(spec: HydrateSpec, generation: number): Promise<void> {
  if (hydratedKeys.has(spec.key)) return;
  try {
    const raw = await AsyncStorage.getItem(spec.key);
    if (generation !== hydrateGeneration) return; // caches were reset meanwhile
    if (raw) {
      try {
        // parseVersionedData swallows JSON errors, so detect them here to be
        // able to keep a copy of the unreadable blob.
        JSON.parse(raw);
        spec.load(raw);
      } catch (e) {
        // Unreadable blob: keep a copy before any later write replaces it.
        console.error('Failed to parse local db key', spec.key, e);
        try {
          await AsyncStorage.setItem(`${spec.key}.corrupt`, raw);
        } catch {
          // best effort
        }
      }
    }
    hydratedKeys.add(spec.key);
  } catch (e) {
    // Leave the key un-hydrated: it is retried on the next access and is never
    // persisted while unloaded.
    console.error('Failed to hydrate local db key', spec.key, e);
  }
}

function hydrateDb(): Promise<void> {
  if (hydratedKeys.size === HYDRATE_SPECS.length) return Promise.resolve();
  if (hydrateInFlight) return hydrateInFlight;
  const generation = hydrateGeneration;
  const run: Promise<void> = Promise.all(
    HYDRATE_SPECS.map((spec) => hydrateKey(spec, generation)),
  ).then(() => {
    if (hydrateInFlight === run) hydrateInFlight = null;
  });
  hydrateInFlight = run;
  return run;
}

/**
 * Yerel yazma basarisiz oldu (kota dolu, disk hatasi, anahtar hic yuklenemedi).
 * Cagirici bunu yakalayip kullaniciya/telemetriye bildirebilir; uygulama cokmemeli.
 */
export class LocalDbPersistError extends Error {
  readonly storageKey: string;
  readonly label: string;
  readonly isQuota: boolean;
  override readonly cause: unknown;

  constructor(label: string, storageKey: string, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`Failed to persist ${label}: ${reason}`);
    this.name = 'LocalDbPersistError';
    this.label = label;
    this.storageKey = storageKey;
    this.cause = cause;
    this.isQuota = isQuotaError(cause);
  }
}

function isQuotaError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
  return /quota|full|too big|SQLITE_FULL|disk/i.test(text);
}

type PersistErrorListener = (error: LocalDbPersistError) => void;
const persistErrorListeners = new Set<PersistErrorListener>();

/** Telemetri/UI icin: her kalici yazma hatasinda cagrilir. Donus degeri aboneligi iptal eder. */
export function onLocalDbPersistError(listener: PersistErrorListener): () => void {
  persistErrorListeners.add(listener);
  return () => {
    persistErrorListeners.delete(listener);
  };
}

function reportPersistError(error: LocalDbPersistError): void {
  console.error(error.message);
  for (const listener of persistErrorListeners) {
    try {
      listener(error);
    } catch {
      // bir dinleyici hatasi yazma akisini bozmasin
    }
  }
}

// Tum mutasyonlar tek bir kuyruktan gecer: read-modify-write adimlari ve
// clearUser/clearUserMemory birbirinin arasina giremez.
let mutationTail: Promise<unknown> = Promise.resolve();

function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = mutationTail.then(task);
  mutationTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function serialize<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  return (...args: A): Promise<R> => runExclusive(() => fn(...args));
}

const EVICT_SWIPES_PER_USER = 500;
const EVICT_TASTE_PER_USER = 500;
const EVICT_IMPRESSIONS_PER_USER = 100;

/**
 * Kota dolunca yeniden denemeden once en az degerli gecmisi kirp. Bekleyen
 * (sync_pending) swipe'lar asla atilmaz. Bir sey silindiyse true doner.
 */
function evictForQuota(key: string): boolean {
  if (key === SWIPES_KEY) {
    const before = swipesCache.length;
    const byUser = new Map<string, LocalSwipe[]>();
    for (const s of swipesCache) {
      if (s.sync_pending === true) continue;
      const list = byUser.get(s.user_id) ?? [];
      list.push(s);
      byUser.set(s.user_id, list);
    }
    const drop = new Set<LocalSwipe>();
    for (const list of byUser.values()) {
      if (list.length <= EVICT_SWIPES_PER_USER) continue;
      list.sort((a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime());
      for (const row of list.slice(0, list.length - EVICT_SWIPES_PER_USER)) drop.add(row);
    }
    if (drop.size > 0) swipesCache = swipesCache.filter((s) => !drop.has(s));
    return swipesCache.length < before;
  }
  if (key === TASTE_EVENTS_KEY) {
    const before = tasteEventsCache.length;
    const counts = new Map<string, number>();
    for (const e of tasteEventsCache) counts.set(e.userId, (counts.get(e.userId) ?? 0) + 1);
    const seen = new Map<string, number>();
    tasteEventsCache = tasteEventsCache.filter((e) => {
      const total = counts.get(e.userId) ?? 0;
      const index = seen.get(e.userId) ?? 0;
      seen.set(e.userId, index + 1);
      return total <= EVICT_TASTE_PER_USER || index >= total - EVICT_TASTE_PER_USER;
    });
    return tasteEventsCache.length < before;
  }
  if (key === IMPRESSIONS_KEY) {
    const before = impressionsCache.length;
    const byUser = new Map<string, LocalImpression[]>();
    for (const imp of impressionsCache) {
      const list = byUser.get(imp.user_id) ?? [];
      list.push(imp);
      byUser.set(imp.user_id, list);
    }
    const keep = new Set<LocalImpression>();
    for (const list of byUser.values()) {
      list.sort((a, b) => new Date(b.seen_at).getTime() - new Date(a.seen_at).getTime());
      for (const imp of list.slice(0, EVICT_IMPRESSIONS_PER_USER)) keep.add(imp);
    }
    impressionsCache = impressionsCache.filter((imp) => keep.has(imp));
    return impressionsCache.length < before;
  }
  return false;
}

/**
 * Write one key, but only if its stored value was loaded successfully.
 * Throws LocalDbPersistError when the write cannot be made durable (after one
 * evict-and-retry for the bounded history stores).
 */
async function persistKey(key: string, read: () => unknown, label: string): Promise<void> {
  if (!hydratedKeys.has(key)) {
    const error = new LocalDbPersistError(
      label,
      key,
      new Error('stored value has not been loaded'),
    );
    reportPersistError(error);
    throw error;
  }
  try {
    await AsyncStorage.setItem(key, wrapVersionedData(read()));
    return;
  } catch (first) {
    let cause: unknown = first;
    if (evictForQuota(key)) {
      try {
        await AsyncStorage.setItem(key, wrapVersionedData(read()));
        return;
      } catch (second) {
        cause = second;
      }
    }
    const error = new LocalDbPersistError(label, key, cause);
    reportPersistError(error);
    throw error;
  }
}

const persistWatchlist = () => persistKey(WATCHLIST_KEY, () => watchlistCache, 'watchlist');
const persistSwipes = () => persistKey(SWIPES_KEY, () => swipesCache, 'swipes');
const persistPrefs = () => persistKey(PREFS_KEY, () => prefsCache, 'preferences');
const persistProfiles = () => persistKey(PROFILE_KEY, () => profileCache, 'profiles');
const persistCredentials = () => persistKey(CREDENTIALS_KEY, () => credentialsCache, 'credentials');
const persistTasteEvents = () =>
  persistKey(TASTE_EVENTS_KEY, () => tasteEventsCache, 'taste events');
const persistImpressions = () => persistKey(IMPRESSIONS_KEY, () => impressionsCache, 'impressions');

/**
 * Keep at most SWIPE_MAX_PER_USER rows for a user: the oldest synced swipes
 * are dropped first; rows still waiting for remote sync are never pruned.
 */
function pruneSwipes(userId: string): void {
  let count = 0;
  for (const s of swipesCache) if (s.user_id === userId) count += 1;
  if (count <= SWIPE_MAX_PER_USER) return;
  const droppable = swipesCache
    .filter((s) => s.user_id === userId && s.sync_pending !== true)
    .sort((a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime());
  const drop = new Set(droppable.slice(0, count - SWIPE_MAX_PER_USER));
  if (drop.size === 0) return;
  swipesCache = swipesCache.filter((s) => !drop.has(s));
}

/** Impressions older than this are useless to the deck cooldown — drop them. */
const IMPRESSION_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
/** Hard cap per user so the store can never grow unbounded. */
const IMPRESSION_MAX_PER_USER = 500;

function pruneImpressions(userId: string, nowMs: number): void {
  const cutoff = nowMs - IMPRESSION_RETENTION_MS;
  const kept: LocalImpression[] = [];
  const mine: LocalImpression[] = [];
  for (const imp of impressionsCache) {
    const seenMs = new Date(imp.seen_at).getTime();
    if (!Number.isFinite(seenMs) || seenMs < cutoff) continue;
    if (imp.user_id === userId) mine.push(imp);
    else kept.push(imp);
  }
  mine.sort((a, b) => new Date(b.seen_at).getTime() - new Date(a.seen_at).getTime());
  impressionsCache = [...kept, ...mine.slice(0, IMPRESSION_MAX_PER_USER)];
}

/** Taste olayları: 90 gün ve kullanıcı başına en fazla 2000 kayıt tutulur. */
const TASTE_EVENT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const TASTE_EVENT_MAX_PER_USER = 2000;

function pruneTasteEvents(userId: string, nowMs: number): void {
  const cutoff = nowMs - TASTE_EVENT_RETENTION_MS;
  const others: LocalTasteEvent[] = [];
  const mine: LocalTasteEvent[] = [];
  for (const event of tasteEventsCache) {
    if (event.userId !== userId) {
      others.push(event);
      continue;
    }
    const ms = new Date(event.occurredAt).getTime();
    if (Number.isFinite(ms) && ms < cutoff) continue;
    mine.push(event);
  }
  if (
    mine.length === tasteEventsCache.length - others.length &&
    mine.length <= TASTE_EVENT_MAX_PER_USER
  ) {
    return;
  }
  // Kronolojik sıra korunur; en yeni olaylar tutulur.
  const trimmed = mine.slice(Math.max(0, mine.length - TASTE_EVENT_MAX_PER_USER));
  const keep = new Set<LocalTasteEvent>([...others, ...trimmed]);
  tasteEventsCache = tasteEventsCache.filter((event) => keep.has(event));
}

async function hashLocalPassword(password: string): Promise<string> {
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, password);
  return `${LOCAL_PASSWORD_HASH_PREFIX}${digest}`;
}

const TASTE_EVENT_DEDUPE_MS = 15 * 60 * 1000;

const rawDb = {
  // Clear in-memory caches to prevent session leakage on logout
  async clearUserMemory(): Promise<void> {
    watchlistCache = [];
    swipesCache = [];
    prefsCache = {};
    profileCache = {};
    credentialsCache = {};
    tasteEventsCache = [];
    impressionsCache = [];
    hydratedKeys.clear();
    hydrateInFlight = null;
    hydrateGeneration += 1;
  },

  /**
   * Remove a specific user's data from storage and re-hydrate caches so
   * the next user in the same session cannot read the previous one.
   */
  async clearUser(userId: string): Promise<void> {
    await hydrateDb();
    const nextWatchlist: LocalWatchlistItem[] = [];
    for (const item of watchlistCache) {
      if (item.user_id !== userId) nextWatchlist.push(item);
    }
    const nextSwipes: LocalSwipe[] = [];
    for (const s of swipesCache) {
      if (s.user_id !== userId) nextSwipes.push(s);
    }
    const nextPrefs: Record<string, LocalPreferences> = {};
    for (const [id, prefs] of Object.entries(prefsCache)) {
      if (id !== userId) nextPrefs[id] = prefs;
    }
    const nextProfiles: Record<string, LocalProfile> = {};
    for (const [id, profile] of Object.entries(profileCache)) {
      if (id !== userId) nextProfiles[id] = profile;
    }
    const nextTasteEvents = tasteEventsCache.filter((event) => event.userId !== userId);
    const nextImpressions = impressionsCache.filter((imp) => imp.user_id !== userId);

    watchlistCache = nextWatchlist;
    swipesCache = nextSwipes;
    prefsCache = nextPrefs;
    profileCache = nextProfiles;
    tasteEventsCache = nextTasteEvents;
    impressionsCache = nextImpressions;

    const results = await Promise.allSettled([
      persistWatchlist(),
      persistSwipes(),
      persistPrefs(),
      persistProfiles(),
      persistTasteEvents(),
      persistImpressions(),
    ]);
    // Hepsi denendi; ilk hatayi cagiriciya ilet (hesap silme basarisizligi gorunur olsun).
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason;
    }
  },

  async getSwipes(userId: string): Promise<LocalSwipe[]> {
    await hydrateDb();
    return swipesCache.filter((s) => s.user_id === userId);
  },

  async getPendingSwipes(): Promise<LocalSwipe[]> {
    await hydrateDb();
    return swipesCache.filter((swipe) => swipe.sync_pending === true);
  },

  async getTasteEvents(userId: string): Promise<LocalTasteEvent[]> {
    await hydrateDb();
    return tasteEventsCache.filter((event) => event.userId === userId);
  },

  async recordTasteEvent(input: {
    userId: string;
    itemId: string;
    itemType: 'movie' | 'tv';
    genres: string[];
    eventType: TasteEventType;
    occurredAt?: string;
  }): Promise<LocalTasteEvent | null> {
    await hydrateDb();
    const occurredAt = input.occurredAt ?? new Date().toISOString();
    const occurredMs = new Date(occurredAt).getTime();
    const duplicate = tasteEventsCache.some((event) => {
      if (
        event.userId !== input.userId ||
        event.itemId !== input.itemId ||
        event.eventType !== input.eventType
      ) {
        return false;
      }
      const priorMs = new Date(event.occurredAt).getTime();
      return (
        Number.isFinite(occurredMs) &&
        Number.isFinite(priorMs) &&
        Math.abs(occurredMs - priorMs) < TASTE_EVENT_DEDUPE_MS
      );
    });
    if (duplicate) return null;

    const event: LocalTasteEvent = {
      eventId: Crypto.randomUUID(),
      userId: input.userId,
      itemId: input.itemId,
      itemType: input.itemType,
      genres: [...input.genres],
      occurredAt,
      eventType: input.eventType,
    };
    tasteEventsCache.push(event);
    pruneTasteEvents(input.userId, Number.isFinite(occurredMs) ? occurredMs : Date.now());
    try {
      await persistTasteEvents();
    } catch {
      // Best-effort sinyal: bellekte kalir, hata dinleyicilere zaten bildirildi.
    }
    return event;
  },

  /**
   * Record that a title was dealt as the top card. Dedupes on
   * (user, title) by refreshing seen_at; prunes to a 7-day window and a
   * per-user cap on every write.
   */
  async recordImpression(userId: string, titleId: string, seenAt?: string): Promise<void> {
    await hydrateDb();
    const seen_at = seenAt ?? new Date().toISOString();
    const existing = impressionsCache.find(
      (imp) => imp.user_id === userId && imp.title_id === titleId,
    );
    if (existing) existing.seen_at = seen_at;
    else impressionsCache.push({ user_id: userId, title_id: titleId, seen_at });
    pruneImpressions(userId, new Date(seen_at).getTime());
    try {
      await persistImpressions();
    } catch {
      // Best-effort: gosterim kaydi kaybolursa en kotu ihtimalle kart tekrar gelir.
    }
  },

  /** Title ids the user saw (top of deck) within the last `windowMs`. */
  async getRecentImpressions(
    userId: string,
    windowMs: number = IMPRESSION_RETENTION_MS,
  ): Promise<string[]> {
    await hydrateDb();
    const cutoff = Date.now() - windowMs;
    const out: string[] = [];
    for (const imp of impressionsCache) {
      if (imp.user_id !== userId) continue;
      const seenMs = new Date(imp.seen_at).getTime();
      if (Number.isFinite(seenMs) && seenMs >= cutoff) out.push(imp.title_id);
    }
    return out;
  },

  async getWatchlist(userId: string): Promise<LocalWatchlistItem[]> {
    await hydrateDb();
    return watchlistCache.filter((item) => item.user_id === userId && !item.removed_at);
  },

  async upsertWatchlistItem(item: Omit<LocalWatchlistItem, 'id'>): Promise<LocalWatchlistItem> {
    await hydrateDb();
    const existingIndex = watchlistCache.findIndex(
      (w) => w.user_id === item.user_id && w.title_id === item.title_id,
    );

    let result: LocalWatchlistItem;
    if (existingIndex > -1) {
      result = {
        ...watchlistCache[existingIndex],
        ...item,
      } as LocalWatchlistItem;
      watchlistCache[existingIndex] = result;
    } else {
      result = {
        id: Crypto.randomUUID(),
        ...item,
      } as LocalWatchlistItem;
      watchlistCache.push(result);
    }
    await persistWatchlist();
    return result;
  },

  async updateWatchlistItem(id: string, updates: Partial<LocalWatchlistItem>): Promise<void> {
    await hydrateDb();
    const index = watchlistCache.findIndex((w) => w.id === id);
    if (index > -1) {
      watchlistCache[index] = {
        ...watchlistCache[index],
        ...updates,
      } as LocalWatchlistItem;
      await persistWatchlist();
    }
  },

  async updateWatchlistItemByTitle(
    userId: string,
    titleId: string,
    updates: Partial<LocalWatchlistItem>,
  ): Promise<void> {
    await hydrateDb();
    const index = watchlistCache.findIndex((w) => w.user_id === userId && w.title_id === titleId);
    if (index > -1) {
      watchlistCache[index] = {
        ...watchlistCache[index],
        ...updates,
      } as LocalWatchlistItem;
      await persistWatchlist();
    }
  },

  async insertSwipe(swipe: LocalSwipe): Promise<void> {
    await hydrateDb();
    const existingIndex = swipesCache.findIndex((s) => s.event_id === swipe.event_id);
    if (existingIndex > -1) {
      swipesCache[existingIndex] = swipe;
    } else {
      swipesCache.push(swipe);
      pruneSwipes(swipe.user_id);
    }
    await persistSwipes();
  },

  async updateSwipe(eventId: string, updates: Partial<LocalSwipe>): Promise<void> {
    await hydrateDb();
    const index = swipesCache.findIndex((s) => s.event_id === eventId);
    if (index > -1) {
      swipesCache[index] = {
        ...swipesCache[index],
        ...updates,
      } as LocalSwipe;
      await persistSwipes();
    }
  },

  // Preferences
  async getPreferences(userId: string): Promise<LocalPreferences | null> {
    await hydrateDb();
    return prefsCache[userId] || null;
  },

  async upsertPreferences(
    userId: string,
    updates: Partial<LocalPreferences>,
  ): Promise<LocalPreferences> {
    await hydrateDb();
    const defaults: LocalPreferences = {
      user_id: userId,
      selected_services: [],
      selected_genres: [],
      excluded_genres: [],
      preferred_languages: [],
      excluded_languages: [],
      notifications_enabled: false,
      onboarding_completed_at: null,
      cold_start_completed_at: null,
      updated_at: new Date().toISOString(),
    };
    // Add new preference fields to existing AsyncStorage rows before merging a
    // narrow settings patch. Without this, a legacy row could fail validation
    // the first time a user changes an unrelated setting.
    const existing = { ...defaults, ...(prefsCache[userId] ?? {}) };

    const updated = {
      ...existing,
      ...updates,
      updated_at: new Date().toISOString(),
    };

    prefsCache[userId] = updated;
    await persistPrefs();
    return updated;
  },

  // Profiles
  async getProfile(userId: string): Promise<LocalProfile | null> {
    await hydrateDb();
    return profileCache[userId] || null;
  },

  async isHandleTaken(handle: string, excludeUserId: string): Promise<boolean> {
    await hydrateDb();
    const normalized = handle.toLowerCase();
    return Object.values(profileCache).some((p) => {
      if (p.id === excludeUserId) return false;
      const own = p.handle?.toLowerCase();
      if (own === normalized) return true;
      return p.name?.toLowerCase() === normalized;
    });
  },

  async upsertProfile(userId: string, updates: Partial<LocalProfile>): Promise<LocalProfile> {
    await hydrateDb();
    const existing = profileCache[userId] || {
      id: userId,
      region: 'US',
      language: 'en',
      created_at: new Date().toISOString(),
    };

    const updated = {
      ...existing,
      ...updates,
    };

    profileCache[userId] = updated;
    await persistProfiles();
    return updated;
  },

  // Local Credentials (for honest password flows in MVP)
  async getCredential(email: string): Promise<LocalCredential | null> {
    await hydrateDb();
    return credentialsCache[email.toLowerCase()] || null;
  },

  async saveCredential(email: string, password: string, userId: string): Promise<void> {
    await hydrateDb();
    const normalized = email.toLowerCase();
    const existing = credentialsCache[normalized];
    credentialsCache[normalized] = {
      email: normalized,
      passwordHash: await hashLocalPassword(password),
      userId,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    await persistCredentials();
  },

  async verifyCredential(email: string, password: string): Promise<boolean> {
    await hydrateDb();
    const normalized = email.toLowerCase();
    const credential = credentialsCache[normalized];
    if (!credential) return false;

    const expected = await hashLocalPassword(password);
    if (credential.passwordHash === expected) return true;

    // Migrate development credentials written before hashes were introduced.
    if (!credential.passwordHash.startsWith(LOCAL_PASSWORD_HASH_PREFIX)) {
      const matchesLegacyValue = credential.passwordHash === password;
      if (matchesLegacyValue) {
        credential.passwordHash = expected;
        await persistCredentials();
      }
      return matchesLegacyValue;
    }
    return false;
  },

  async updatePassword(email: string, newPassword: string): Promise<void> {
    await hydrateDb();
    const cred = credentialsCache[email.toLowerCase()];
    if (cred) {
      cred.passwordHash = await hashLocalPassword(newPassword);
      await persistCredentials();
    }
  },

  async deleteCredential(email: string): Promise<void> {
    await hydrateDb();
    const normalized = email.toLowerCase();
    if (!(normalized in credentialsCache)) return;
    delete credentialsCache[normalized];
    await persistCredentials();
  },
};

/** Mutasyonlar tek kuyrukta sirayla calisir (bkz. runExclusive); okumalar serbest. */
export const localDb = {
  ...rawDb,
  clearUserMemory: serialize(rawDb.clearUserMemory),
  clearUser: serialize(rawDb.clearUser),
  recordTasteEvent: serialize(rawDb.recordTasteEvent),
  recordImpression: serialize(rawDb.recordImpression),
  upsertWatchlistItem: serialize(rawDb.upsertWatchlistItem),
  updateWatchlistItem: serialize(rawDb.updateWatchlistItem),
  updateWatchlistItemByTitle: serialize(rawDb.updateWatchlistItemByTitle),
  insertSwipe: serialize(rawDb.insertSwipe),
  updateSwipe: serialize(rawDb.updateSwipe),
  upsertPreferences: serialize(rawDb.upsertPreferences),
  upsertProfile: serialize(rawDb.upsertProfile),
  saveCredential: serialize(rawDb.saveCredential),
  verifyCredential: serialize(rawDb.verifyCredential),
  updatePassword: serialize(rawDb.updatePassword),
  deleteCredential: serialize(rawDb.deleteCredential),
};

/** Kalici sorgu onbellegi anahtari (lib/query.ts ile ayni olmali). */
export const PERSISTED_QUERY_CACHE_KEY = 'flixy.query-cache.v4';

/**
 * Hesap silme: kullanicinin tum yerel verisini (localDb satirlari, bellek
 * onbellekleri, kalici sorgu onbellegi) tek kilit altinda temizler. Swipe /
 * watchlist kuyruk depolari icin ayrica useSwipeQueue.purge(userId) ve
 * watchlistQueue.purge() cagrilmalidir (auth/hooks.ts useDeleteLocalAccount).
 */
export async function purgeLocalUserData(userId: string): Promise<void> {
  await runExclusive(async () => {
    await rawDb.clearUser(userId);
    await rawDb.clearUserMemory();
    try {
      await AsyncStorage.removeItem(PERSISTED_QUERY_CACHE_KEY);
    } catch (e) {
      console.error('Failed to clear persisted query cache', e);
    }
  });
}
