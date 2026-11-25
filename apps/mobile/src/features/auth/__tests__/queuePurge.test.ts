/**
 * STAB-08: sign-out / account switch must drop the previous user's queued
 * watchlist + swipe ops so they are never replayed under another account.
 */

const mockWatchlistPurge = jest.fn();
const mockSwipePurge = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

jest.mock('../../../lib/supabase', () => ({
  supabase: { auth: { getSession: jest.fn(), signOut: jest.fn(), onAuthStateChange: jest.fn() } },
  isSupabaseConfigured: false,
}));

jest.mock('../../../lib/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('../../watchlist/queue', () => ({
  watchlistQueue: { purge: (...args: unknown[]) => mockWatchlistPurge(...args) },
}));

jest.mock('../../swipe/queue', () => ({
  useSwipeQueue: { getState: () => ({ purge: (...args: unknown[]) => mockSwipePurge(...args) }) },
}));

type SessionModule = typeof import('../useSession');

function loadModule(): SessionModule {
  let mod: SessionModule | undefined;
  jest.isolateModules(() => {
    mod = require('../useSession');
  });
  if (!mod) throw new Error('failed to load useSession module');
  return mod;
}

function sessionFor(id: string) {
  return { session: null, user: { id } as never, isAnonymous: false };
}
const signedOut = { session: null, user: null, isAnonymous: false };

beforeEach(() => {
  mockWatchlistPurge.mockReset().mockResolvedValue(undefined);
  mockSwipePurge.mockReset().mockResolvedValue(undefined);
});

describe('queue purge on session change', () => {
  it('purges both queues when the user signs out', async () => {
    const { setLocalSession } = loadModule();
    await setLocalSession(sessionFor('user-a'));
    expect(mockWatchlistPurge).not.toHaveBeenCalled();

    await setLocalSession(signedOut);
    expect(mockWatchlistPurge).toHaveBeenCalledTimes(1);
    expect(mockSwipePurge).toHaveBeenCalledWith('user-a');
  });

  it('purges the previous user when a different user signs in', async () => {
    const { setLocalSession } = loadModule();
    await setLocalSession(sessionFor('user-a'));
    await setLocalSession(sessionFor('user-b'));
    expect(mockWatchlistPurge).toHaveBeenCalledTimes(1);
    expect(mockSwipePurge).toHaveBeenCalledWith('user-a');
  });

  it('does not purge when the same user signs back in or refreshes', async () => {
    const { setLocalSession } = loadModule();
    await setLocalSession(sessionFor('user-a'));
    await setLocalSession(sessionFor('user-a'));
    expect(mockWatchlistPurge).not.toHaveBeenCalled();
    expect(mockSwipePurge).not.toHaveBeenCalled();
  });

  it('does not purge on first sign-in from a signed-out state', async () => {
    const { setLocalSession } = loadModule();
    await setLocalSession(signedOut);
    await setLocalSession(sessionFor('user-a'));
    expect(mockWatchlistPurge).not.toHaveBeenCalled();
  });

  it('never throws or blocks when a purge fails', async () => {
    mockWatchlistPurge.mockRejectedValue(new Error('storage down'));
    mockSwipePurge.mockRejectedValue(new Error('storage down'));
    const { setLocalSession, purgeUserQueues } = loadModule();
    await setLocalSession(sessionFor('user-a'));
    await expect(setLocalSession(signedOut)).resolves.toBeUndefined();
    await expect(purgeUserQueues()).resolves.toBeUndefined();
  });

  it('gives up on a hung purge instead of blocking sign-out', async () => {
    jest.useFakeTimers();
    try {
      mockWatchlistPurge.mockReturnValue(new Promise(() => undefined));
      const { purgeUserQueues } = loadModule();
      const done = purgeUserQueues();
      await jest.advanceTimersByTimeAsync(3_500);
      await expect(done).resolves.toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });
});
