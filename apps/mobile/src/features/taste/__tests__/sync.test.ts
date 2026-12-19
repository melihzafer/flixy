const mockStorage = new Map<string, string>();
const mockInsert = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStorage.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockStorage.delete(key);
    }),
  },
}));

jest.mock('../../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: jest.fn(() => ({
      insert: mockInsert,
    })),
  },
}));

jest.mock('../../../lib/logger', () => ({
  logger: {
    warn: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  _resetTasteSyncStateForTests,
  capTasteEventQueue,
  computeBackoffMs,
  enqueueTasteEvent,
  flushTasteEvents,
  isPermanentTasteSyncError,
} from '../sync';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const TITLE_ID = '22222222-2222-4222-8222-222222222222';
const QUEUE_KEY = 'flixy.taste_events_queue.v1';

beforeEach(() => {
  mockStorage.clear();
  mockInsert.mockReset();
  _resetTasteSyncStateForTests();
});

describe('taste sync helpers', () => {
  it('classifies permanent Postgres/PostgREST error codes', () => {
    for (const code of ['23502', '23503', '23514', '22P02', '42501', '42P01', 'PGRST205']) {
      expect(isPermanentTasteSyncError({ code })).toBe(true);
    }
    expect(isPermanentTasteSyncError({ code: '57014' })).toBe(false);
    expect(isPermanentTasteSyncError({ code: null })).toBe(false);
    expect(isPermanentTasteSyncError(undefined)).toBe(false);
  });

  it('caps queue keeping newest items in order', () => {
    const items = Array.from({ length: 205 }, (_, i) => i);
    const capped = capTasteEventQueue(items, 200);
    expect(capped).toHaveLength(200);
    expect(capped[0]).toBe(5);
    expect(capped[199]).toBe(204);
  });

  it('computes exponential backoff capped at 30s', () => {
    expect(computeBackoffMs(0)).toBe(0);
    expect(computeBackoffMs(1)).toBe(1_000);
    expect(computeBackoffMs(2)).toBe(2_000);
    expect(computeBackoffMs(3)).toBe(4_000);
    expect(computeBackoffMs(10)).toBe(30_000);
  });
});

describe('taste sync queue', () => {
  it('skips anonymous users and non-UUID ids', async () => {
    await enqueueTasteEvent({
      userId: USER_ID,
      titleId: TITLE_ID,
      kind: 'share_title',
      weight: 4,
      occurredAt: '2026-12-19T12:00:00Z',
      isAnonymous: true,
    });
    await enqueueTasteEvent({
      userId: 'anon',
      titleId: TITLE_ID,
      kind: 'share_title',
      weight: 4,
      occurredAt: '2026-12-19T12:00:00Z',
    });
    expect(mockStorage.get(QUEUE_KEY)).toBeUndefined();
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it('flushes a queued event and clears storage on success', async () => {
    mockInsert.mockResolvedValue({ error: null });
    mockStorage.set(
      QUEUE_KEY,
      JSON.stringify([
        {
          id: 'evt-1',
          userId: USER_ID,
          titleId: TITLE_ID,
          kind: 'share_title',
          weight: 4,
          occurredAt: '2026-12-19T12:00:00Z',
        },
      ]),
    );
    await flushTasteEvents(1000);
    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mockStorage.get(QUEUE_KEY) ?? '[]')).toEqual([]);
  });

  it('drops batch on permanent error without retrying forever', async () => {
    mockInsert.mockResolvedValue({ error: { code: '42P01' } });
    mockStorage.set(
      QUEUE_KEY,
      JSON.stringify([
        {
          id: 'evt-1',
          userId: USER_ID,
          titleId: TITLE_ID,
          kind: 'open_details',
          weight: 1,
          occurredAt: '2026-12-19T12:00:00Z',
        },
      ]),
    );
    await flushTasteEvents(1000);
    expect(JSON.parse(mockStorage.get(QUEUE_KEY) ?? '[]')).toEqual([]);
  });

  it('retains batch and backs off on transient error', async () => {
    mockInsert.mockResolvedValue({ error: { code: '57014' } });
    mockStorage.set(
      QUEUE_KEY,
      JSON.stringify([
        {
          id: 'evt-1',
          userId: USER_ID,
          titleId: TITLE_ID,
          kind: 'watch_trailer',
          weight: 2,
          occurredAt: '2026-12-19T12:00:00Z',
        },
      ]),
    );
    await flushTasteEvents(1000);
    expect(JSON.parse(mockStorage.get(QUEUE_KEY) ?? '[]')).toHaveLength(1);
    // Calling again inside the 1000ms backoff window should skip network.
    await flushTasteEvents(1500);
    expect(mockInsert).toHaveBeenCalledTimes(1);
  });
});
