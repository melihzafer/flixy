const storage = new Map<string, string>();
const getItem = jest.fn(async (key: string) => storage.get(key) ?? null);
const setItem = jest.fn(async (key: string, value: string) => {
  storage.set(key, value);
});
const from = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem, setItem },
}));

jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => '00000000-0000-4000-a000-000000000099'),
}));

jest.mock('../../../lib/logger', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('../../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { from },
}));

import {
  WATCHLIST_QUEUE_STORAGE_KEY,
  createWatchlistQueueOperation,
  useWatchlistQueue,
} from '../queue';

const item = {
  user_id: '00000000-0000-4000-a000-000000000123',
  title_id: '00000000-0000-4000-b000-000000014052',
  priority: 'normal' as const,
  position: 0,
  added_at: '2026-06-20T00:00:00.000Z',
  watched_at: null,
  removed_at: null,
};

beforeEach(() => {
  storage.clear();
  jest.clearAllMocks();
  useWatchlistQueue.setState({ pending: [], inFlight: false, lastError: null });
});

describe('watchlist outbox', () => {
  it('persists and replays an offline upsert after reconnect', async () => {
    const single = jest.fn(async () => ({
      data: { id: 'server-row', ...item },
      error: null,
    }));
    const select = jest.fn(() => ({ single }));
    const upsert = jest.fn(() => ({ select }));
    from.mockReturnValue({ upsert });

    await useWatchlistQueue.getState().enqueue({
      ...createWatchlistQueueOperation({ type: 'upsert', item }),
    });

    expect(storage.get(WATCHLIST_QUEUE_STORAGE_KEY)).toContain('title_id');
    expect(useWatchlistQueue.getState().pending).toHaveLength(1);

    await useWatchlistQueue.getState().flush();

    expect(upsert).toHaveBeenCalledWith(item, {
      onConflict: 'user_id,title_id',
    });
    expect(useWatchlistQueue.getState().pending).toEqual([]);
    expect(storage.get(WATCHLIST_QUEUE_STORAGE_KEY)).toBe('[]');
  });

  it('drops malformed persisted operations but keeps valid ones', async () => {
    const operation = createWatchlistQueueOperation({ type: 'upsert', item });
    storage.set(
      WATCHLIST_QUEUE_STORAGE_KEY,
      JSON.stringify([operation, { type: 'not-a-watchlist-operation' }]),
    );

    await useWatchlistQueue.getState().hydrate();

    expect(useWatchlistQueue.getState().pending).toEqual([operation]);
    expect(JSON.parse(storage.get(WATCHLIST_QUEUE_STORAGE_KEY) ?? 'null')).toEqual([operation]);
  });
});

describe('watchlist outbox concurrency and poison ops', () => {
  const otherItem = {
    ...item,
    title_id: '00000000-0000-4000-b000-000000099999',
  };

  it('does not lose operations when enqueues run concurrently', async () => {
    const q = useWatchlistQueue.getState();
    await Promise.all([
      q.enqueue({ type: 'upsert', item }),
      q.enqueue({ type: 'upsert', item: otherItem }),
      q.enqueue({
        type: 'updateByTitle',
        userId: item.user_id,
        titleId: item.title_id,
        updates: { removed_at: 'x' },
      }),
    ]);

    const pending = useWatchlistQueue.getState().pending;
    expect(pending).toHaveLength(3);
    expect(pending.map((op) => op.type)).toEqual(['upsert', 'upsert', 'updateByTitle']);
    expect(JSON.parse(storage.get(WATCHLIST_QUEUE_STORAGE_KEY) ?? '[]')).toHaveLength(3);
  });

  it('drops a permanently failing head op and continues with later ops', async () => {
    const upsertOk = jest.fn(async () => ({
      data: { id: 'r', ...otherItem },
      error: null,
    }));
    const upsert = jest
      .fn()
      .mockImplementationOnce(() => ({
        select: () => ({
          single: async () => ({
            data: null,
            error: { message: 'fk', code: '23503' },
          }),
        }),
      }))
      .mockImplementation(() => ({ select: () => ({ single: upsertOk }) }));
    from.mockReturnValue({ upsert });

    const q = useWatchlistQueue.getState();
    await q.enqueue({ type: 'upsert', item });
    await q.enqueue({ type: 'upsert', item: otherItem });
    await q.flush();

    expect(upsert).toHaveBeenCalledTimes(2);
    expect(useWatchlistQueue.getState().pending).toEqual([]);
    expect(storage.get('flixy.watchlist_queue.dead.v1')).toContain('23503');
  });

  it('keeps a transiently failing head op and preserves FIFO order', async () => {
    const upsert = jest.fn(() => ({
      select: () => ({
        single: async () => ({ data: null, error: { message: 'offline' } }),
      }),
    }));
    from.mockReturnValue({ upsert });

    const q = useWatchlistQueue.getState();
    await q.enqueue({ type: 'upsert', item });
    await q.enqueue({
      type: 'updateByTitle',
      userId: item.user_id,
      titleId: item.title_id,
      updates: { removed_at: 'x' },
    });
    await q.flush();

    const pending = useWatchlistQueue.getState().pending;
    expect(pending.map((op) => op.type)).toEqual(['upsert', 'updateByTitle']);
    expect(useWatchlistQueue.getState().inFlight).toBe(false);
  });

  it('purge empties memory and storage', async () => {
    await useWatchlistQueue.getState().enqueue({ type: 'upsert', item });
    await useWatchlistQueue.getState().purge();
    expect(useWatchlistQueue.getState().pending).toEqual([]);
    expect(storage.get(WATCHLIST_QUEUE_STORAGE_KEY)).toBe('[]');
  });
});
