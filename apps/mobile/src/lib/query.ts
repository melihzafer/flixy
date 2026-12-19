import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import {
  type Query,
  QueryClient,
  defaultShouldDehydrateQuery,
  focusManager,
  onlineManager,
} from '@tanstack/react-query';
import Constants from 'expo-constants';
import { AppState, type AppStateStatus, Platform } from 'react-native';

import { shouldRetryQuery } from './networkPolicy';

/** Persisted cache lifetime. gcTime must be >= this (STAB-17), otherwise restored
 * queries older than gcTime are garbage-collected right after restore. */
export const PERSIST_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7;

/** STAB-36: surum degisince (sema/sorgu bicimi) eski kalici cache gecersiz sayilir. */
export const PERSIST_BUSTER = `flixy-${Constants.expoConfig?.version ?? '0'}`;

/** RN fetch hatalari status/code tasimaz: `TypeError: Network request failed`. */
function isNetworkFailure(error: unknown): boolean {
  if (!(error instanceof TypeError)) return false;
  return /network request failed|failed to fetch|network error|load failed|timed out/i.test(
    error.message,
  );
}

export function shouldRetryQueryWithNetwork(failureCount: number, error: unknown): boolean {
  if (shouldRetryQuery(failureCount, error)) return true;
  return failureCount < 2 && isNetworkFailure(error);
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      gcTime: PERSIST_MAX_AGE_MS,
      retry: shouldRetryQueryWithNetwork,
      refetchOnWindowFocus: false,
      // Birçok queryFn yerel (localDb) okumaya düşer; offline iken de bir kez
      // çalışsın. Başarısız olursa retry online olana kadar bekler.
      networkMode: 'offlineFirst',
    },
    // Retrying writes globally is unsafe: a timed-out request may have
    // succeeded remotely. Individual idempotent mutations can opt in.
    // Yazmalar önce yerelde tamamlanır (local-first); offline iken duraklamasın.
    mutations: { retry: false, networkMode: 'always' },
  },
});

let managersWired = false;
/**
 * STAB-18: TanStack onlineManager'i NetInfo'ya, focusManager'i AppState'e bagla.
 * Offline iken retry duraklar, baglanti donunca otomatik refetch olur. Idempotent.
 */
export function setupQueryManagers(): void {
  if (managersWired || Platform.OS === 'web') return;
  managersWired = true;
  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((state) => {
      setOnline(state.isConnected !== false && state.isInternetReachable !== false);
    }),
  );
  focusManager.setEventListener((handleFocus) => {
    const sub = AppState.addEventListener('change', (status: AppStateStatus) => {
      handleFocus(status === 'active');
    });
    return () => sub.remove();
  });
}

// STAB-16 / LITE-26: tum cache tek AsyncStorage degeri olarak yazilir; yalnizca
// kucuk ve kararli anahtarlar kalici olsun, buyuk detay/liste cache'lerini sinirla.
const PERSIST_ROOTS = new Set([
  'watchlist',
  'user_preferences',
  'profile',
  'entitlements',
  'streaming_services',
  'genres',
]);
/** Kok basina saklanacak en fazla sorgu (en yeni dataUpdatedAt'e gore). */
const PERSIST_LIMITS: Record<string, number> = { title: 40, 'titles/byIds': 1 };

function limitedRootOf(key: readonly unknown[]): string | null {
  if (key[0] === 'title') return 'title';
  if (key[0] === 'titles' && key[1] === 'byIds') return 'titles/byIds';
  return null;
}

/** Whitelist + bounded-LRU rule for what may be written to the persisted cache. */
export function shouldPersistQuery(query: Query): boolean {
  if (!defaultShouldDehydrateQuery(query)) return false;
  const root = String(query.queryKey[0]);
  if (PERSIST_ROOTS.has(root)) return true;
  const limited = limitedRootOf(query.queryKey);
  if (!limited) return false;
  const limit = PERSIST_LIMITS[limited] ?? 0;
  const newer = queryClient
    .getQueryCache()
    .getAll()
    .filter(
      (q) =>
        q !== query &&
        limitedRootOf(q.queryKey) === limited &&
        q.state.status === 'success' &&
        q.state.dataUpdatedAt > query.state.dataUpdatedAt,
    ).length;
  return newer < limit;
}

/** Serialized blob ceiling; Android's AsyncStorage row read fails near 2 MB. */
const MAX_PERSISTED_CHARS = 1_500_000;

type PersistedBlob = { clientState?: { queries?: Array<{ queryKey: readonly unknown[] }> } };

export function serializePersistedCache(client: unknown): string {
  let json = JSON.stringify(client);
  if (json.length <= MAX_PERSISTED_CHARS) return json;
  // Over budget: drop the heavy title payloads first, then give up entirely.
  const blob = client as PersistedBlob;
  const queries = blob.clientState?.queries;
  if (queries) {
    const slim = {
      ...blob,
      clientState: {
        ...blob.clientState,
        queries: queries.filter((q) => limitedRootOf(q.queryKey) === null),
      },
    };
    json = JSON.stringify(slim);
    if (json.length <= MAX_PERSISTED_CHARS) return json;
    return JSON.stringify({ ...blob, clientState: { ...blob.clientState, queries: [] } });
  }
  return json;
}

// Web'de AsyncStorage localStorage'a yazar (kota ~5 MB; MAX_PERSISTED_CHARS altinda
// kaliyoruz). Auth/oturum anahtarlari allow-list disinda oldugu icin yazilmaz.
export const queryPersister = createAsyncStoragePersister({
  storage: AsyncStorage,
  // v4: onceki blob'lar sinirsiz buyuyebiliyordu (byIds/detay). Anahtari
  // degistirmek eski, buyuk blob'lari tamamen yetim birakir.
  key: 'flixy.query-cache.v4',
  throttleTime: 5000,
  serialize: serializePersistedCache,
});
