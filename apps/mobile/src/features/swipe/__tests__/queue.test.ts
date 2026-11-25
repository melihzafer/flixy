const insert = jest.fn();
const updateSelect = jest.fn();
const updateEq = jest.fn(() => ({ select: updateSelect }));
const getSession = jest.fn();
const update = jest.fn(() => ({ eq: updateEq }));
const from = jest.fn(() => ({ insert, update }));
const insertSwipe = jest.fn();
const updateSwipe = jest.fn();
const getSwipes = jest.fn();
const getPendingSwipes = jest.fn();
const mockAsyncStorageGetItem = jest.fn();
const mockAsyncStorageSetItem = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: mockAsyncStorageGetItem,
    setItem: mockAsyncStorageSetItem,
  },
}));

jest.mock('../../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { from, auth: { getSession } },
}));

jest.mock('../../../lib/localDb', () => ({
  localDb: { getPendingSwipes, getSwipes, insertSwipe, updateSwipe },
}));

jest.mock('../../../lib/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn() },
}));

jest.mock('../../telemetry/events', () => ({
  events: { swipeSyncFailed: jest.fn() },
}));

import { SwipeEventSchema } from '@flixy/shared';

import { isPermanentSwipeSyncError, syncSwipeEvent, syncSwipeUndo, useSwipeQueue } from '../queue';

const swipe = {
  eventId: '00000000-0000-4000-a000-000000000001',
  userId: '00000000-0000-4000-a000-000000000002',
  titleId: '00000000-0000-4000-a000-000000000003',
  direction: 'right' as const,
  occurredAt: '2026-07-06T10:00:00.000Z',
  sessionId: '00000000-0000-4000-a000-000000000004',
  discoverySessionId: '00000000-0000-4000-a000-000000000005',
  deckPosition: 2,
  region: 'US',
  filtersSnapshot: { genres: ['drama'] },
  genres: ['drama'],
  titleSnapshot: { genres: ['drama'], language: 'en', kind: 'movie' as const },
};

describe('remote swipe synchronization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    insert.mockResolvedValue({ error: null });
    updateSelect.mockResolvedValue({ data: [{ event_id: 'x' }], error: null });
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    getSwipes.mockResolvedValue([]);
    getPendingSwipes.mockResolvedValue([]);
    insertSwipe.mockResolvedValue(undefined);
    updateSwipe.mockResolvedValue(undefined);
    mockAsyncStorageGetItem.mockResolvedValue(null);
    mockAsyncStorageSetItem.mockResolvedValue(undefined);
    useSwipeQueue.setState({ pending: [], pendingUndos: [], inFlight: false, lastError: null });
  });

  it('records the local projection before it synchronizes remotely', async () => {
    await syncSwipeEvent(swipe);

    expect(from).toHaveBeenCalledWith('swipes');
    expect(insertSwipe).toHaveBeenCalledWith(
      expect.objectContaining({
        event_id: swipe.eventId,
        user_id: swipe.userId,
        title_id: swipe.titleId,
        direction: swipe.direction,
        genres: ['drama'],
        title_snapshot: swipe.titleSnapshot,
      }),
    );
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        session_id: swipe.discoverySessionId,
        title_snapshot: swipe.titleSnapshot,
        is_undone: false,
      }),
    );
    const localOrder = insertSwipe.mock.invocationCallOrder[0];
    const remoteOrder = insert.mock.invocationCallOrder[0];
    expect(localOrder).toBeDefined();
    expect(remoteOrder).toBeDefined();
    expect(localOrder ?? Number.POSITIVE_INFINITY).toBeLessThan(
      remoteOrder ?? Number.NEGATIVE_INFINITY,
    );
  });

  it('syncs the discovery session id — never the app-launch session id — to swipes.session_id', async () => {
    await syncSwipeEvent(swipe);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ session_id: swipe.discoverySessionId }),
    );

    insert.mockClear();
    await syncSwipeEvent({
      ...swipe,
      eventId: '00000000-0000-4000-a000-00000000000a',
      discoverySessionId: null,
    });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ session_id: null }));

    insert.mockClear();
    const { discoverySessionId: _omitted, ...legacyEvent } = swipe;
    await syncSwipeEvent({ ...legacyEvent, eventId: '00000000-0000-4000-a000-00000000000b' });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ session_id: null }));
  });

  it('treats a duplicate event id as an idempotent success', async () => {
    insert.mockResolvedValue({ error: { code: '23505', message: 'duplicate' } });

    await expect(syncSwipeEvent(swipe)).resolves.toBeUndefined();
    expect(insertSwipe).toHaveBeenCalledTimes(1);
  });

  it('sends a queued local undo with the original remote insert', async () => {
    getSwipes.mockResolvedValue([
      {
        event_id: swipe.eventId,
        user_id: swipe.userId,
        is_undone: true,
      },
    ]);

    await syncSwipeEvent(swipe);

    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ is_undone: true }));
    expect(insertSwipe).toHaveBeenCalledWith(expect.objectContaining({ is_undone: true }));
  });

  it('repairs an undone local swipe when the original insert is a remote duplicate', async () => {
    insert.mockResolvedValue({ error: { code: '23505', message: 'duplicate' } });
    getSwipes.mockResolvedValue([
      {
        event_id: swipe.eventId,
        user_id: swipe.userId,
        is_undone: true,
      },
    ]);

    await syncSwipeEvent(swipe);

    expect(update).toHaveBeenCalledWith({ is_undone: true });
    expect(updateEq).toHaveBeenCalledWith('event_id', swipe.eventId);
  });

  it('repairs an undo that races the original remote insert', async () => {
    getSwipes.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        event_id: swipe.eventId,
        user_id: swipe.userId,
        is_undone: true,
      },
    ]);

    await syncSwipeEvent(swipe);

    expect(update).toHaveBeenCalledWith({ is_undone: true });
    expect(updateEq).toHaveBeenCalledWith('event_id', swipe.eventId);
  });

  it('keeps the local record and resolves on permanently rejected rows (no queue wedge)', async () => {
    // FK violation (e.g. session_id not in discovery_sessions) can never
    // succeed on retry. It used to throw, which blocked the FIFO queue head
    // forever: no later swipe synced OR reached localDb, so passed titles
    // kept reappearing in the deck.
    insert.mockResolvedValue({ error: { code: '23503', message: 'fk violation' } });

    await expect(syncSwipeEvent(swipe)).resolves.toBeUndefined();
    expect(insertSwipe).toHaveBeenCalledTimes(1);
  });

  it('keeps a transiently failed remote swipe in the local history for retry', async () => {
    insert.mockResolvedValue({ error: { code: '503', message: 'unavailable' } });

    await expect(syncSwipeEvent(swipe)).rejects.toMatchObject({ code: '503' });
    expect(insertSwipe).toHaveBeenCalledTimes(1);
  });

  it('keeps a 42501 rejection queued while there is no valid session', async () => {
    insert.mockResolvedValue({ error: { code: '42501', message: 'rls' } });

    await expect(syncSwipeEvent(swipe)).rejects.toMatchObject({ code: '42501' });
    expect(updateSwipe).not.toHaveBeenCalledWith(swipe.eventId, { sync_pending: false });
  });

  it('drops a 42501 rejection only for a valid session of the same user', async () => {
    insert.mockResolvedValue({ error: { code: '42501', message: 'rls' } });
    getSession.mockResolvedValue({
      data: { session: { user: { id: swipe.userId }, expires_at: Date.now() / 1000 + 600 } },
      error: null,
    });

    await expect(syncSwipeEvent(swipe)).resolves.toBeUndefined();
    expect(updateSwipe).toHaveBeenCalledWith(swipe.eventId, { sync_pending: false });
  });

  it('drops an event that belongs to a different signed-in user', async () => {
    insert.mockResolvedValue({ error: { code: '42501', message: 'rls' } });
    getSession.mockResolvedValue({
      data: { session: { user: { id: 'someone-else' }, expires_at: Date.now() / 1000 + 600 } },
      error: null,
    });

    await expect(syncSwipeEvent(swipe)).resolves.toBeUndefined();
    expect(updateSwipe).toHaveBeenCalledWith(swipe.eventId, { sync_pending: false });
  });

  it('queues an undo op when the remote update touched no rows', async () => {
    updateSelect.mockResolvedValue({ data: [], error: null });

    await syncSwipeUndo(swipe.eventId);

    expect(useSwipeQueue.getState().pendingUndos).toContain(swipe.eventId);
  });

  it('keeps swipes enqueued while hydrate is awaiting storage', async () => {
    const late = { ...swipe, eventId: '00000000-0000-4000-a000-0000000000aa' };
    // Keep the late swipe queued (transient failure) so the merge is observable.
    insert.mockResolvedValue({ error: { code: '503', message: 'unavailable' } });
    mockAsyncStorageGetItem.mockImplementation(async () => {
      await useSwipeQueue.getState().enqueue(late);
      return null;
    });

    await useSwipeQueue.getState().hydrate();

    expect(useSwipeQueue.getState().pending.map((e) => e.eventId)).toContain(late.eventId);
  });

  it('classifies permanent vs transient sync errors', () => {
    for (const code of ['23502', '23503', '23514', '22P02', '42501', '42703']) {
      expect(isPermanentSwipeSyncError({ code })).toBe(true);
    }
    for (const value of [{ code: '503' }, { code: '23505' }, {}, null, 'oops']) {
      expect(isPermanentSwipeSyncError(value)).toBe(false);
    }
  });

  it('keeps genres and discoverySessionId through queue hydration (schema round-trip)', () => {
    const parsed = SwipeEventSchema.safeParse(swipe);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.genres).toEqual(['drama']);
      expect(parsed.data.titleSnapshot).toEqual(swipe.titleSnapshot);
      expect(parsed.data.discoverySessionId).toBe(swipe.discoverySessionId);
    }
  });

  it('synchronizes undo remotely and locally', async () => {
    await syncSwipeUndo(swipe.eventId);

    expect(update).toHaveBeenCalledWith({ is_undone: true });
    expect(updateEq).toHaveBeenCalledWith('event_id', swipe.eventId);
    expect(updateSwipe).toHaveBeenCalledWith(
      swipe.eventId,
      expect.objectContaining({ is_undone: true, sync_pending: true }),
    );
  });

  it('keeps the local undo when the remote undo fails', async () => {
    updateSelect.mockRejectedValue({ code: '503', message: 'offline' });

    await expect(syncSwipeUndo(swipe.eventId)).resolves.toBeUndefined();

    expect(updateSwipe).toHaveBeenCalledWith(
      swipe.eventId,
      expect.objectContaining({ is_undone: true, sync_pending: true }),
    );
    const localOrder = updateSwipe.mock.invocationCallOrder[0];
    const remoteOrder = update.mock.invocationCallOrder[0];
    expect(localOrder).toBeDefined();
    expect(remoteOrder).toBeDefined();
    expect(localOrder ?? Number.POSITIVE_INFINITY).toBeLessThan(
      remoteOrder ?? Number.NEGATIVE_INFINITY,
    );
  });

  it('quarantines malformed persisted queue payloads to an empty queue', async () => {
    mockAsyncStorageGetItem.mockResolvedValue(JSON.stringify({ unexpected: true }));
    useSwipeQueue.setState({ pending: [swipe], inFlight: false, lastError: null });

    await useSwipeQueue.getState().hydrate();

    expect(useSwipeQueue.getState().pending).toEqual([]);
    expect(mockAsyncStorageSetItem).toHaveBeenCalledWith('flixy.swipe_queue.v2', '[]');
  });

  it('preserves valid queued events while dropping malformed entries', async () => {
    mockAsyncStorageGetItem.mockResolvedValue(JSON.stringify([swipe, { unexpected: true }]));

    await useSwipeQueue.getState().hydrate();

    expect(useSwipeQueue.getState().pending).toEqual([swipe]);
    expect(mockAsyncStorageSetItem).toHaveBeenCalledWith(
      'flixy.swipe_queue.v2',
      JSON.stringify([swipe]),
    );
  });

  it('recovers a queue event from the local durable swipe record', async () => {
    mockAsyncStorageGetItem.mockResolvedValue(null);
    getPendingSwipes.mockResolvedValue([
      {
        event_id: swipe.eventId,
        user_id: swipe.userId,
        title_id: swipe.titleId,
        direction: swipe.direction,
        occurred_at: swipe.occurredAt,
        session_id: swipe.sessionId,
        discovery_session_id: swipe.discoverySessionId,
        deck_position: swipe.deckPosition,
        region: swipe.region,
        filters_snapshot: swipe.filtersSnapshot,
        genres: swipe.genres,
        title_snapshot: swipe.titleSnapshot,
        sync_pending: true,
      },
    ]);

    await useSwipeQueue.getState().hydrate();

    expect(useSwipeQueue.getState().pending).toEqual([swipe]);
  });

  it('writes the local recovery record before a queue storage failure', async () => {
    mockAsyncStorageSetItem.mockRejectedValue(new Error('storage full'));

    await expect(useSwipeQueue.getState().enqueue(swipe)).resolves.toBeUndefined();

    expect(insertSwipe).toHaveBeenCalledWith(
      expect.objectContaining({ event_id: swipe.eventId, sync_pending: true }),
    );
  });

  it('does not crash when the local db write fails (STAB-04)', async () => {
    insertSwipe.mockRejectedValue(new Error('QuotaExceededError'));
    updateSwipe.mockRejectedValue(new Error('QuotaExceededError'));

    await expect(useSwipeQueue.getState().enqueue(swipe)).resolves.toBeUndefined();
    await expect(syncSwipeEvent(swipe)).resolves.toBeUndefined();
    // Remote insert still ran even though the local copy could not be written.
    expect(insert).toHaveBeenCalled();
  });

  it('purge() drops every queued event and persists the empty queue', async () => {
    useSwipeQueue.setState({ pending: [swipe] });

    await useSwipeQueue.getState().purge();

    expect(useSwipeQueue.getState().pending).toEqual([]);
    expect(mockAsyncStorageSetItem).toHaveBeenLastCalledWith('flixy.swipe_queue.v2', '[]');
    // Local swipe history is never deleted by a purge.
    expect(updateSwipe).not.toHaveBeenCalled();
  });

  it('purge(userId) only drops events of that user', async () => {
    const other = { ...swipe, eventId: '00000000-0000-4000-a000-000000000009', userId: 'other' };
    useSwipeQueue.setState({ pending: [swipe, other] });

    await useSwipeQueue.getState().purge(swipe.userId);

    expect(useSwipeQueue.getState().pending).toEqual([other]);
  });

  it('purge() does not throw when storage fails', async () => {
    mockAsyncStorageSetItem.mockRejectedValue(new Error('storage full'));
    useSwipeQueue.setState({ pending: [swipe] });

    await expect(useSwipeQueue.getState().purge()).resolves.toBeUndefined();
    expect(useSwipeQueue.getState().pending).toEqual([]);
  });
});
