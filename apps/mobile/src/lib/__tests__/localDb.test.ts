import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (key: string) => store.get(key) ?? null),
      setItem: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      removeItem: jest.fn(async (key: string) => {
        store.delete(key);
      }),
      clear: jest.fn(async () => {
        store.clear();
      }),
    },
  };
});

// Deterministik id sayaci (jest.mock hoist edildigi icin `mock` oneki gerekmez, `let` TDZ'ye
// dusmesin diye lazily okunur).
let uuidCounter = 0;

jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => `uuid-${++uuidCounter}`),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: jest.fn(async (_algorithm: string, value: string) => `digest-${value}`),
}));

import type { LocalWatchlistItem } from '../localDb';
import {
  LocalDbPersistError,
  PERSISTED_QUERY_CACHE_KEY,
  localDb,
  onLocalDbPersistError,
  purgeLocalUserData,
} from '../localDb';

function makeWatchlistItem(
  userId: string,
  titleId: string,
  priority: 'top' | 'normal' = 'normal',
): Omit<LocalWatchlistItem, 'id'> {
  return {
    user_id: userId,
    title_id: titleId,
    priority,
    position: 0,
    added_at: new Date().toISOString(),
    watched_at: null,
    removed_at: null,
  };
}

// Sadece Date sabitlenir; Promise/timer davranisi gercek kalir (AsyncStorage mock'u async).
const FIXED_NOW = new Date('2025-06-15T12:00:00.000Z');

describe('localDb', () => {
  beforeAll(() => {
    jest.useFakeTimers({
      now: FIXED_NOW,
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  beforeEach(async () => {
    uuidCounter = 0;
    jest.setSystemTime(FIXED_NOW);
    await AsyncStorage.clear();
    await localDb.clearUserMemory();
  });

  describe('impressions', () => {
    it('records and returns recent impressions per user', async () => {
      await localDb.recordImpression('user-a', 'title-1');
      await localDb.recordImpression('user-a', 'title-2');
      await localDb.recordImpression('user-b', 'title-3');

      const a = await localDb.getRecentImpressions('user-a');
      const b = await localDb.getRecentImpressions('user-b');
      expect(a.sort()).toEqual(['title-1', 'title-2']);
      expect(b).toEqual(['title-3']);
    });

    it('dedupes repeat impressions of the same title', async () => {
      await localDb.recordImpression('user-a', 'title-1');
      await localDb.recordImpression('user-a', 'title-1');
      const a = await localDb.getRecentImpressions('user-a');
      expect(a).toEqual(['title-1']);
    });

    it('drops impressions older than the retention window', async () => {
      const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
      await localDb.recordImpression('user-a', 'old-title', eightDaysAgo);
      // A fresh write triggers pruning of the stale entry.
      await localDb.recordImpression('user-a', 'new-title');
      const a = await localDb.getRecentImpressions('user-a');
      expect(a).toEqual(['new-title']);
    });

    it('clearUser removes impressions for that user only', async () => {
      await localDb.recordImpression('user-a', 'title-1');
      await localDb.recordImpression('user-b', 'title-2');
      await localDb.clearUser('user-a');
      expect(await localDb.getRecentImpressions('user-a')).toEqual([]);
      expect(await localDb.getRecentImpressions('user-b')).toEqual(['title-2']);
    });
  });

  describe('per-user isolation', () => {
    it('keeps watchlist data isolated to the owning user', async () => {
      const userA = 'user-a';
      const userB = 'user-b';
      const titleA = '00000000-0000-4000-a000-000000000001';
      const titleB = '00000000-0000-4000-a000-000000000002';

      await localDb.upsertWatchlistItem(makeWatchlistItem(userA, titleA, 'top'));
      await localDb.upsertWatchlistItem(makeWatchlistItem(userB, titleB, 'normal'));

      const aWatchlist = await localDb.getWatchlist(userA);
      const bWatchlist = await localDb.getWatchlist(userB);

      expect(aWatchlist).toHaveLength(1);
      expect(bWatchlist).toHaveLength(1);
      expect(aWatchlist[0]?.title_id).toBe(titleA);
      expect(bWatchlist[0]?.title_id).toBe(titleB);
    });

    it('clearUser(userId) removes that user but preserves other users', async () => {
      const userA = 'user-a';
      const userB = 'user-b';
      const titleA = '00000000-0000-4000-a000-000000000001';
      const titleB = '00000000-0000-4000-a000-000000000002';

      await localDb.upsertWatchlistItem(makeWatchlistItem(userA, titleA, 'top'));
      await localDb.upsertWatchlistItem(makeWatchlistItem(userB, titleB, 'normal'));

      await localDb.upsertProfile(userA, {
        name: 'Alice',
        region: 'US',
        language: 'en',
      });
      await localDb.upsertProfile(userB, {
        name: 'Bob',
        region: 'TR',
        language: 'tr',
      });

      await localDb.clearUser(userA);

      const aWatchlist = await localDb.getWatchlist(userA);
      const bWatchlist = await localDb.getWatchlist(userB);

      expect(aWatchlist).toHaveLength(0);
      expect(bWatchlist).toHaveLength(1);
      expect(bWatchlist[0]?.title_id).toBe(titleB);

      const aProfile = await localDb.getProfile(userA);
      const bProfile = await localDb.getProfile(userB);
      expect(aProfile).toBeNull();
      expect(bProfile).not.toBeNull();
      expect(bProfile?.name).toBe('Bob');
    });

    it('survives a hydrate after a user is cleared from storage', async () => {
      const userA = 'user-a';
      const userB = 'user-b';

      await localDb.upsertWatchlistItem(makeWatchlistItem(userA, 't1', 'top'));
      await localDb.upsertWatchlistItem(makeWatchlistItem(userB, 't2', 'normal'));

      await localDb.clearUser(userA);
      await localDb.clearUserMemory();

      const bWatchlist = await localDb.getWatchlist(userB);
      expect(bWatchlist).toHaveLength(1);
      expect(bWatchlist[0]?.title_id).toBe('t2');
    });

    it('also clears swipes and preferences for the cleared user', async () => {
      const userA = 'user-a';
      const userB = 'user-b';

      await localDb.insertSwipe({
        event_id: 'ev-1',
        user_id: userA,
        title_id: 't1',
        direction: 'right',
        occurred_at: new Date().toISOString(),
        session_id: 's1',
        deck_position: 0,
        region: 'US',
        filters_snapshot: { services: [], genres: [] },
      });
      await localDb.insertSwipe({
        event_id: 'ev-2',
        user_id: userB,
        title_id: 't2',
        direction: 'left',
        occurred_at: new Date().toISOString(),
        session_id: 's2',
        deck_position: 0,
        region: 'TR',
        filters_snapshot: { services: [], genres: [] },
      });

      await localDb.upsertPreferences(userA, { selected_genres: ['action'] });
      await localDb.upsertPreferences(userB, { selected_genres: ['drama'] });

      await localDb.clearUser(userA);

      const aSwipes = await localDb.getSwipes(userA);
      const bSwipes = await localDb.getSwipes(userB);
      expect(aSwipes).toHaveLength(0);
      expect(bSwipes).toHaveLength(1);

      const aPrefs = await localDb.getPreferences(userA);
      const bPrefs = await localDb.getPreferences(userB);
      expect(aPrefs).toBeNull();
      expect(bPrefs?.selected_genres).toEqual(['drama']);
    });

    it('tracks pending swipe sync records across reloads', async () => {
      const pending = {
        event_id: 'ev-pending',
        user_id: 'user-pending',
        title_id: 't-pending',
        direction: 'right',
        occurred_at: new Date().toISOString(),
        session_id: 's-pending',
        discovery_session_id: null,
        deck_position: 0,
        region: 'US',
        filters_snapshot: { genres: [] },
        sync_pending: true,
      } as const;

      await localDb.insertSwipe(pending);
      await localDb.clearUserMemory();

      await expect(localDb.getPendingSwipes()).resolves.toEqual([pending]);

      await localDb.updateSwipe(pending.event_id, { sync_pending: false });
      await expect(localDb.getPendingSwipes()).resolves.toEqual([]);
    });
  });

  describe('versioned storage + migration shim', () => {
    it('reads versioned JSON envelopes from storage', async () => {
      const userId = 'user-v1';
      await AsyncStorage.setItem(
        'flixy.local_db.watchlist.v3',
        JSON.stringify({
          schema_version: 1,
          data: [
            {
              id: 'item-1',
              user_id: userId,
              title_id: 't1',
              priority: 'top',
              position: 0,
              added_at: new Date().toISOString(),
              watched_at: null,
              removed_at: null,
            },
          ],
        }),
      );

      await localDb.clearUserMemory();
      const watchlist = await localDb.getWatchlist(userId);
      expect(watchlist).toHaveLength(1);
      expect(watchlist[0]?.title_id).toBe('t1');
    });

    it('falls back to legacy unversioned array shape', async () => {
      const userId = 'user-legacy';
      await AsyncStorage.setItem(
        'flixy.local_db.watchlist.v3',
        JSON.stringify([
          {
            id: 'item-legacy',
            user_id: userId,
            title_id: 't-legacy',
            priority: 'normal',
            position: 0,
            added_at: new Date().toISOString(),
            watched_at: null,
            removed_at: null,
          },
        ]),
      );

      await localDb.clearUserMemory();
      const watchlist = await localDb.getWatchlist(userId);
      expect(watchlist).toHaveLength(1);
      expect(watchlist[0]?.title_id).toBe('t-legacy');
    });

    it('quarantines null or malformed persisted containers after reload', async () => {
      await AsyncStorage.setItem(
        'flixy.local_db.swipes.v3',
        JSON.stringify({ schema_version: 1, data: null }),
      );
      await AsyncStorage.setItem(
        'flixy.local_db.watchlist.v3',
        JSON.stringify({
          schema_version: 1,
          data: [null, { unexpected: true }],
        }),
      );

      await localDb.clearUserMemory();

      await expect(localDb.getSwipes('user-corrupt')).resolves.toEqual([]);
      await expect(localDb.getWatchlist('user-corrupt')).resolves.toEqual([]);
    });

    it('persists with a schema_version envelope on write', async () => {
      const userId = 'user-write';
      await localDb.upsertWatchlistItem(makeWatchlistItem(userId, 't-write'));

      const raw = await AsyncStorage.getItem('flixy.local_db.watchlist.v3');
      expect(raw).toBeTruthy();
      const parsed = JSON.parse(raw as string);
      expect(parsed.schema_version).toBe(1);
      expect(Array.isArray(parsed.data)).toBe(true);
      expect(parsed.data[0].title_id).toBe('t-write');
    });

    it('adds new filter preference fields when updating a legacy preference row', async () => {
      const userId = 'user-legacy-preferences';
      await AsyncStorage.setItem(
        'flixy.local_db.prefs.v3',
        JSON.stringify({
          schema_version: 1,
          data: {
            [userId]: {
              user_id: userId,
              selected_services: ['netflix'],
              selected_genres: ['drama'],
              notifications_enabled: false,
              onboarding_completed_at: null,
              cold_start_completed_at: null,
              updated_at: '2026-07-01T00:00:00.000Z',
            },
          },
        }),
      );

      await localDb.clearUserMemory();
      const updated = await localDb.upsertPreferences(userId, {
        notifications_enabled: true,
      });

      expect(updated.excluded_genres).toEqual([]);
      expect(updated.preferred_languages).toEqual([]);
      expect(updated.excluded_languages).toEqual([]);
      expect(updated.notifications_enabled).toBe(true);
    });
  });

  describe('taste event persistence', () => {
    it('deduplicates repeated detail opens for the same item within 15 minutes', async () => {
      const first = await localDb.recordTasteEvent({
        userId: 'user-a',
        itemId: 'title-a',
        itemType: 'movie',
        genres: ['drama'],
        eventType: 'open_details',
        occurredAt: '2026-07-06T10:00:00.000Z',
      });
      const duplicate = await localDb.recordTasteEvent({
        userId: 'user-a',
        itemId: 'title-a',
        itemType: 'movie',
        genres: ['drama'],
        eventType: 'open_details',
        occurredAt: '2026-07-06T10:10:00.000Z',
      });

      expect(first).not.toBeNull();
      expect(duplicate).toBeNull();
      await expect(localDb.getTasteEvents('user-a')).resolves.toHaveLength(1);
    });

    it('survives an in-memory reset and rehydrates from AsyncStorage', async () => {
      await localDb.recordTasteEvent({
        userId: 'user-a',
        itemId: 'title-a',
        itemType: 'tv',
        genres: ['sci_fi'],
        eventType: 'watch_trailer',
      });

      await localDb.clearUserMemory();

      const events = await localDb.getTasteEvents('user-a');
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        itemId: 'title-a',
        itemType: 'tv',
        genres: ['sci_fi'],
        eventType: 'watch_trailer',
      });
    });
  });

  describe('isHandleTaken', () => {
    it('returns true when another user already has the same handle', async () => {
      const userA = 'user-a';
      const userB = 'user-b';
      await localDb.upsertProfile(userA, { handle: 'cinephile' });
      await localDb.upsertProfile(userB, { handle: 'watcher' });

      const taken = await localDb.isHandleTaken('cinephile', userB);
      expect(taken).toBe(true);
    });

    it('returns true when another user has the same display name (legacy fallback)', async () => {
      const userA = 'user-a';
      const userB = 'user-b';
      await localDb.upsertProfile(userA, { name: 'Cinephile' });
      await localDb.upsertProfile(userB, { name: 'Watcher' });

      const taken = await localDb.isHandleTaken('cinephile', userB);
      expect(taken).toBe(true);
    });

    it('returns false for the same user keeping their own handle', async () => {
      const userA = 'user-a';
      await localDb.upsertProfile(userA, { handle: 'cinephile' });

      const taken = await localDb.isHandleTaken('cinephile', userA);
      expect(taken).toBe(false);
    });

    it('handles are case-insensitive across users', async () => {
      const userA = 'user-a';
      const userB = 'user-b';
      await localDb.upsertProfile(userA, { handle: 'Cinephile' });
      await localDb.upsertProfile(userB, { name: 'Watcher' });

      const taken = await localDb.isHandleTaken('cinephile', userB);
      expect(taken).toBe(true);
    });

    it('returns false when the handle is unused', async () => {
      const taken = await localDb.isHandleTaken('brand-new', 'user-a');
      expect(taken).toBe(false);
    });
  });

  describe('handle persistence', () => {
    it('stores handle separately from display name across upserts', async () => {
      const userId = 'user-handle';
      await localDb.upsertProfile(userId, {
        name: 'Melih',
        handle: 'cinephile',
      });

      const afterCreate = await localDb.getProfile(userId);
      expect(afterCreate?.handle).toBe('cinephile');
      expect(afterCreate?.name).toBe('Melih');

      await localDb.upsertProfile(userId, { name: 'Melih A.' });
      const afterDisplayUpdate = await localDb.getProfile(userId);
      expect(afterDisplayUpdate?.handle).toBe('cinephile');
      expect(afterDisplayUpdate?.name).toBe('Melih A.');

      await localDb.upsertProfile(userId, { handle: 'mel' });
      const afterHandleUpdate = await localDb.getProfile(userId);
      expect(afterHandleUpdate?.handle).toBe('mel');
      expect(afterHandleUpdate?.name).toBe('Melih A.');
    });

    it('clearUser also removes the handle so a re-signup is allowed', async () => {
      const userA = 'user-a';
      const userB = 'user-b';
      await localDb.upsertProfile(userA, { handle: 'cinephile' });
      await localDb.upsertProfile(userB, { handle: 'watcher' });

      await localDb.clearUser(userA);

      const taken = await localDb.isHandleTaken('cinephile', 'fresh-user');
      expect(taken).toBe(false);
    });
  });

  describe('profile partial upsert (data-loss regression)', () => {
    it('preserves existing region/language when an upsert omits them', async () => {
      // Regression guard for bug-109: useUpdateProfile previously spread
      // `undefined` for region/language on a partial edit (name/handle/avatar),
      // which overwrote the user's region + language via the merge in
      // upsertProfile. The hook now only passes present keys; this test pins
      // the merge contract the hook relies on.
      const userId = 'user-partial';
      await localDb.upsertProfile(userId, {
        name: 'Melih',
        region: 'TR',
        language: 'tr',
      });

      // Simulate the fixed hook: edit only the display name.
      await localDb.upsertProfile(userId, { name: 'Melih A.' });

      const after = await localDb.getProfile(userId);
      expect(after?.name).toBe('Melih A.');
      expect(after?.region).toBe('TR');
      expect(after?.language).toBe('tr');
    });

    it('preserves existing name/handle when an upsert only touches region/language', async () => {
      const userId = 'user-partial-2';
      await localDb.upsertProfile(userId, {
        name: 'Melih',
        handle: 'cinephile',
        region: 'US',
        language: 'en',
      });

      await localDb.upsertProfile(userId, { region: 'TR', language: 'tr' });

      const after = await localDb.getProfile(userId);
      expect(after?.region).toBe('TR');
      expect(after?.language).toBe('tr');
      expect(after?.name).toBe('Melih');
      expect(after?.handle).toBe('cinephile');
    });
  });

  describe('local credentials', () => {
    it('saves and retrieves credentials keyed by lowercase email', async () => {
      await localDb.saveCredential('User@Flixy.app', 'hash-1', 'user-user@flixy.app');
      const cred = await localDb.getCredential('user@flixy.app');
      expect(cred).not.toBeNull();
      expect(cred?.passwordHash).toBe('sha256:digest-hash-1');
      expect(cred?.userId).toBe('user-user@flixy.app');
    });

    it('updates password for an existing credential', async () => {
      await localDb.saveCredential('a@flixy.app', 'old-hash', 'user-a@flixy.app');
      await localDb.updatePassword('a@flixy.app', 'new-hash');
      const cred = await localDb.getCredential('a@flixy.app');
      expect(cred?.passwordHash).toBe('sha256:digest-new-hash');
      expect(cred?.userId).toBe('user-a@flixy.app');
    });

    it('updatePassword is a no-op for unknown email', async () => {
      await expect(localDb.updatePassword('nobody@flixy.app', 'x')).resolves.toBeUndefined();
    });

    it('deletes only the requested credential from memory and storage', async () => {
      await localDb.saveCredential('first@flixy.app', 'first-password', 'user-first');
      await localDb.saveCredential('second@flixy.app', 'second-password', 'user-second');

      await localDb.deleteCredential('FIRST@flixy.app');

      await expect(localDb.getCredential('first@flixy.app')).resolves.toBeNull();
      await expect(localDb.getCredential('second@flixy.app')).resolves.toMatchObject({
        userId: 'user-second',
      });

      await localDb.clearUserMemory();
      await expect(localDb.getCredential('first@flixy.app')).resolves.toBeNull();
      await expect(localDb.getCredential('second@flixy.app')).resolves.toMatchObject({
        userId: 'user-second',
      });
    });

    it('verifies hashed credentials without storing the raw password', async () => {
      await localDb.saveCredential('safe@flixy.app', 'secret-value', 'user-safe');

      await expect(localDb.verifyCredential('safe@flixy.app', 'secret-value')).resolves.toBe(true);
      await expect(localDb.verifyCredential('safe@flixy.app', 'wrong-value')).resolves.toBe(false);

      const raw = await AsyncStorage.getItem('flixy.local_db.credentials.v3');
      expect(raw).not.toContain('"passwordHash":"secret-value"');
      expect(raw).toContain('sha256:digest-secret-value');
    });

    it('round-trips sign-up + sign-out + sign-in against the same user_id', async () => {
      // Sign up stores the credential with a stable user_id.
      await localDb.saveCredential('round@flixy.app', 'pw-1', 'user-round@flixy.app');
      const afterSignUp = await localDb.getCredential('round@flixy.app');
      expect(afterSignUp?.userId).toBe('user-round@flixy.app');

      // User data is keyed by that user_id.
      await localDb.upsertProfile('user-round@flixy.app', {
        name: 'Roundtrip',
      });
      const profile = await localDb.getProfile('user-round@flixy.app');
      expect(profile?.name).toBe('Roundtrip');

      // Sign in reads the same user_id; profile survives the round trip.
      const reloaded = await localDb.getCredential('round@flixy.app');
      expect(reloaded?.userId).toBe('user-round@flixy.app');
      const profileAfter = await localDb.getProfile(reloaded?.userId ?? '');
      expect(profileAfter?.name).toBe('Roundtrip');
    });
  });

  describe('hydration resilience (STAB-02)', () => {
    const key = 'flixy.local_db.swipes.v3';
    const swipe = (id: string, userId = 'u1', occurred = '2026-01-01T00:00:00.000Z') => ({
      event_id: id,
      user_id: userId,
      title_id: `t-${id}`,
      direction: 'left',
      occurred_at: occurred,
      session_id: 's',
      deck_position: 0,
      region: 'US',
      filters_snapshot: {},
    });

    it('never overwrites stored swipes when the swipes read failed', async () => {
      await AsyncStorage.setItem(
        key,
        JSON.stringify({ schema_version: 1, data: [swipe('a'), swipe('b')] }),
      );
      const original = (AsyncStorage.getItem as jest.Mock).getMockImplementation();
      (AsyncStorage.getItem as jest.Mock).mockImplementation(async (k: string) => {
        if (k === key) throw new Error('Row too big to fit into CursorWindow');
        return original ? original(k) : null;
      });
      const stored = await AsyncStorage.getItem('x');
      expect(stored).toBeNull();
      const before = JSON.stringify(await (original as (k: string) => Promise<string | null>)(key));

      // STAB-04: the unloaded key is never written, and the caller is told.
      await expect(localDb.insertSwipe(swipe('c'))).rejects.toBeInstanceOf(LocalDbPersistError);

      const after = JSON.stringify(await (original as (k: string) => Promise<string | null>)(key));
      expect(after).toBe(before);

      // Once the read recovers, the stored rows and the in-memory row are merged.
      (AsyncStorage.getItem as jest.Mock).mockImplementation(original as never);
      await localDb.insertSwipe(swipe('d'));
      const ids = (await localDb.getSwipes('u1')).map((s) => s.event_id).sort();
      expect(ids).toEqual(['a', 'b', 'c', 'd']);
    });

    it('shares one hydrate across concurrent accessors', async () => {
      await localDb.clearUserMemory();
      (AsyncStorage.getItem as jest.Mock).mockClear();
      await Promise.all([
        localDb.getSwipes('u1'),
        localDb.getWatchlist('u1'),
        localDb.getSwipes('u2'),
      ]);
      // 7 keys read exactly once.
      expect((AsyncStorage.getItem as jest.Mock).mock.calls).toHaveLength(7);
    });

    it('caps swipe history per user, keeping unsynced rows', async () => {
      await localDb.insertSwipe({
        ...swipe('pending', 'cap', '2020-01-01T00:00:00.000Z'),
        sync_pending: true,
      });
      for (let i = 0; i < 3001; i += 1) {
        await localDb.insertSwipe(
          swipe(`s${i}`, 'cap', new Date(2021, 0, 1, 0, 0, i).toISOString()),
        );
      }
      const swipes = await localDb.getSwipes('cap');
      expect(swipes.length).toBe(3000);
      expect(swipes.some((s) => s.event_id === 'pending')).toBe(true);
      expect(swipes.some((s) => s.event_id === 's0')).toBe(false);
    });
  });

  describe('persist failures (STAB-04)', () => {
    const swipe = (id: string, userId: string, occurred: string) => ({
      event_id: id,
      user_id: userId,
      title_id: `t-${id}`,
      direction: 'left',
      occurred_at: occurred,
      session_id: 's',
      deck_position: 0,
      region: 'US',
      filters_snapshot: {},
    });

    afterEach(() => {
      (AsyncStorage.setItem as jest.Mock).mockClear();
    });

    it('throws LocalDbPersistError and notifies listeners when the write fails', async () => {
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const listener = jest.fn();
      const off = onLocalDbPersistError(listener);
      (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(
        Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' }),
      );
      await expect(localDb.upsertProfile('quota-user', { name: 'x' })).rejects.toBeInstanceOf(
        LocalDbPersistError,
      );
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls[0][0].isQuota).toBe(true);
      off();
      errorSpy.mockRestore();
    });

    it('keeps best-effort impressions from throwing', async () => {
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('disk full'));
      await expect(localDb.recordImpression('imp-user', 't1')).resolves.toBeUndefined();
      errorSpy.mockRestore();
    });

    it('evicts old synced swipes and retries once on a failed write', async () => {
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      for (let i = 0; i < 600; i += 1) {
        await localDb.insertSwipe(
          swipe(`e${i}`, 'evict', new Date(2021, 0, 1, 0, 0, i).toISOString()),
        );
      }
      (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('quota exceeded'));
      await expect(
        localDb.insertSwipe(swipe('e-new', 'evict', new Date(2022, 0, 1).toISOString())),
      ).resolves.toBeUndefined();
      const swipes = await localDb.getSwipes('evict');
      expect(swipes.length).toBe(500);
      expect(swipes.some((s) => s.event_id === 'e-new')).toBe(true);
      expect(swipes.some((s) => s.event_id === 'e0')).toBe(false);
      errorSpy.mockRestore();
    });
  });

  describe('mutation mutex (STAB-31)', () => {
    const swipe = (id: string, userId: string, occurred: string) => ({
      event_id: id,
      user_id: userId,
      title_id: `t-${id}`,
      direction: 'left',
      occurred_at: occurred,
      session_id: 's',
      deck_position: 0,
      region: 'US',
      filters_snapshot: {},
    });

    it('does not lose concurrent read-modify-write updates', async () => {
      await Promise.all([
        localDb.upsertProfile('mx', { name: 'A' }),
        localDb.upsertProfile('mx', { handle: 'h' }),
        localDb.upsertPreferences('mx', { selected_genres: ['g'] }),
      ]);
      const profile = await localDb.getProfile('mx');
      expect(profile?.name).toBe('A');
      expect(profile?.handle).toBe('h');
    });

    it('an in-flight write cannot resurrect a user after purgeLocalUserData', async () => {
      await localDb.insertSwipe(swipe('keep', 'gone', new Date(2022, 0, 1).toISOString()));
      await AsyncStorage.setItem(PERSISTED_QUERY_CACHE_KEY, '{"x":1}');
      const inFlight = localDb.insertSwipe(
        swipe('late', 'gone', new Date(2022, 0, 2).toISOString()),
      );
      const purge = purgeLocalUserData('gone');
      await Promise.all([inFlight, purge]);
      expect(await localDb.getSwipes('gone')).toEqual([]);
      expect(await AsyncStorage.getItem(PERSISTED_QUERY_CACHE_KEY)).toBeNull();
    });
  });
});
