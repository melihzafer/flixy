import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import type { SwipeEvent } from '@flixy/shared';
import { SwipeEventSchema } from '@flixy/shared';

import { localDb } from '../../lib/localDb';
import { logger } from '../../lib/logger';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { events } from '../telemetry/events';

/**
 * Swipe queue (FSD section 3.6.4). Every swipe is an immutable event with a
 * client-supplied UUID for idempotency. Events are persisted to AsyncStorage
 * before any network attempt so airplane-mode swipes survive a restart.
 *
 * Drain order: FIFO with exponential backoff on failure. A permanent failure
 * (auth gone) purges the queue and signs the user out — handled at the
 * useSession layer.
 */

const STORAGE_KEY = 'flixy.swipe_queue.v2';
/** Undo ops that still have to reach the server (event ids). */
const UNDO_STORAGE_KEY = 'flixy.swipe_undo_queue.v1';
const MAX_BACKOFF_MS = 30_000;
const BASE_BACKOFF_MS = 1_000;
/** Remote undo no-ops (0 rows) tolerated before the op is dropped. */
const MAX_UNDO_ATTEMPTS = 5;
/** Ceiling for syncing one swipe so a stalled socket cannot wedge `inFlight`. */
const SYNC_TIMEOUT_MS = 30_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('swipe sync timed out')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

type QueueState = {
  pending: SwipeEvent[];
  /** Event ids whose undo still has to be applied remotely. */
  pendingUndos: string[];
  inFlight: boolean;
  lastError: string | null;
  enqueue: (event: SwipeEvent) => Promise<void>;
  enqueueUndo: (eventId: string) => Promise<void>;
  hydrate: () => Promise<void>;
  flush: () => Promise<void>;
  markUndone: (eventId: string) => Promise<void>;
  /**
   * Drop queued swipe events (all, or only `userId`'s) so a signed-out user's
   * ops never replay under another account. Local swipe history is untouched.
   */
  purge: (userId?: string) => Promise<void>;
};

// Persist yazmaları sıraya dizilir: eşzamanlı yazımlar birbirinin üstüne
// binip eski bir snapshot'ı son yazan yapmasın.
let persistChain: Promise<void> = Promise.resolve();

function persistValue(key: string, value: unknown): Promise<void> {
  const run = persistChain.then(async () => {
    try {
      await AsyncStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      logger.error('swipe.queue persist failed', {
        message: (e as Error).message,
      });
    }
  });
  persistChain = run;
  return run;
}

function persist(pending: SwipeEvent[]): Promise<void> {
  return persistValue(STORAGE_KEY, pending);
}

function persistUndos(ids: string[]): Promise<void> {
  return persistValue(UNDO_STORAGE_KEY, ids);
}

// Backoff durumu flush() çağrıları arasında korunur: 30 sn'lik timer ve
// reconnect hook'u kapalı bir sunucuyu sürekli aynı hızda yoklamasın.
let failureStreak = 0;
let nextRetryAt = 0;
const undoAttempts = new Map<string, number>();

/** Telemetry-safe error code (never the raw message, which can hold PII). */
function syncFailureReason(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && code.length <= 16) return `code:${code}`;
  const msg = (err as Error | null)?.message ?? '';
  if (msg === 'swipe sync timed out') return 'timeout';
  if (/network|fetch|offline/i.test(msg)) return 'network';
  return 'unknown';
}

/**
 * Postgres error codes that will NEVER succeed on retry (constraint/typing/
 * policy violations). Retrying them forever used to wedge the whole FIFO
 * queue: one swipe with an invalid `session_id` (any surface outside a
 * discovery session, e.g. title detail, after migration 0024 added the
 * `swipes.session_id -> discovery_sessions` FK) blocked every later swipe
 * from syncing OR being written locally — which meant no exclusions and no
 * taste learning at all ("the movies I passed are being shown").
 */
const PERMANENT_SYNC_ERROR_CODES = new Set([
  '23502', // not_null_violation
  '23503', // foreign_key_violation
  '23514', // check_violation
  '22P02', // invalid_text_representation (bad uuid)
  '42501', // insufficient_privilege (RLS)
  '42703', // undefined_column
]);

export function isPermanentSwipeSyncError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && PERMANENT_SYNC_ERROR_CODES.has(code);
}

async function isLocalSwipeUndone(userId: string, eventId: string): Promise<boolean> {
  const swipes = await localDb.getSwipes(userId);
  return swipes.some((swipe) => swipe.event_id === eventId && swipe.is_undone === true);
}

/** Returns the number of remote rows the update touched (RLS can no-op to 0). */
async function syncRemoteSwipeUndo(eventId: string): Promise<number> {
  const { data, error } = await supabase
    .from('swipes')
    .update({ is_undone: true })
    .eq('event_id', eventId)
    .select('event_id');
  if (error) throw error;
  return Array.isArray(data) ? data.length : 0;
}

type RlsVerdict = 'retry' | 'permanent' | 'foreign';

/**
 * 42501 is only permanent when the session is valid AND belongs to the event's
 * owner. No/expired session (cold start, token refresh) => keep queued and
 * retry; a different signed-in user => the event can never be accepted.
 */
async function classifyRlsRejection(ev: SwipeEvent): Promise<RlsVerdict> {
  try {
    const { data, error } = await supabase.auth.getSession();
    const session = data?.session;
    if (error || !session) return 'retry';
    if (session.expires_at && session.expires_at * 1000 <= Date.now()) return 'retry';
    return session.user?.id === ev.userId ? 'permanent' : 'foreign';
  } catch {
    return 'retry';
  }
}

function toLocalSwipe(
  ev: SwipeEvent,
  isUndone: boolean,
  syncPending = true,
): Parameters<typeof localDb.insertSwipe>[0] {
  return {
    event_id: ev.eventId,
    user_id: ev.userId,
    title_id: ev.titleId,
    direction: ev.direction,
    occurred_at: ev.occurredAt,
    session_id: ev.sessionId,
    discovery_session_id: ev.discoverySessionId ?? null,
    deck_position: ev.deckPosition,
    region: ev.region,
    filters_snapshot: ev.filtersSnapshot,
    genres: ev.titleSnapshot?.genres ?? ev.genres ?? [],
    ...(ev.titleSnapshot
      ? {
          title_snapshot: {
            genres: ev.titleSnapshot.genres,
            language: ev.titleSnapshot.language,
            kind: ev.titleSnapshot.kind,
          },
        }
      : {}),
    is_undone: isUndone,
    sync_pending: syncPending,
  };
}

function localSwipeToEvent(
  swipe: Awaited<ReturnType<typeof localDb.getPendingSwipes>>[number],
): SwipeEvent | null {
  const parsed = SwipeEventSchema.safeParse({
    eventId: swipe.event_id,
    userId: swipe.user_id,
    titleId: swipe.title_id,
    direction: swipe.direction,
    occurredAt: swipe.occurred_at,
    sessionId: swipe.session_id,
    discoverySessionId: swipe.discovery_session_id ?? null,
    deckPosition: swipe.deck_position,
    region: swipe.region,
    filtersSnapshot: swipe.filters_snapshot,
    genres: swipe.genres,
    titleSnapshot: swipe.title_snapshot,
  });
  return parsed.success ? parsed.data : null;
}

/**
 * Yerel swipe yazimi basarisiz olabilir (kota dolu, disk hatasi). Bu durum
 * uygulamayi cokertmemeli: AsyncStorage kuyrugu ve uzak yazim ana kalici yoldur,
 * hata loglanir ve telemetriye gider.
 */
async function insertLocalSwipe(swipe: Parameters<typeof localDb.insertSwipe>[0]): Promise<void> {
  try {
    await localDb.insertSwipe(swipe);
  } catch (e) {
    logger.error('swipe local insert failed', { message: (e as Error).message });
  }
}

async function updateLocalSwipe(
  eventId: string,
  updates: Parameters<typeof localDb.updateSwipe>[1],
): Promise<void> {
  try {
    await localDb.updateSwipe(eventId, updates);
  } catch (e) {
    // sync_pending bayragi eski kalirsa olay sonraki hydrate'te idempotent olarak yeniden gonderilir.
    logger.warn('swipe local update failed', { message: (e as Error).message });
  }
}

export async function syncSwipeEvent(ev: SwipeEvent): Promise<void> {
  const localIsUndone = await isLocalSwipeUndone(ev.userId, ev.eventId);

  // Local-first, unconditionally: the device's own swipe history (taste
  // signal, deck exclusions, quotas) must never depend on the network call
  // succeeding. insertSwipe upserts by event_id, so retries are idempotent.
  await insertLocalSwipe(toLocalSwipe(ev, localIsUndone));

  if (!isSupabaseConfigured) {
    await updateLocalSwipe(ev.eventId, { sync_pending: false });
    return;
  }
  const { error } = await supabase.from('swipes').insert({
    event_id: ev.eventId,
    user_id: ev.userId,
    title_id: ev.titleId,
    direction: ev.direction,
    occurred_at: ev.occurredAt,
    // Only a server-created discovery session id satisfies the FK on
    // swipes.session_id; app-launch session ids must sync as null.
    // Legacy queued events predating `discoverySessionId` also land on null.
    session_id: ev.discoverySessionId ?? null,
    deck_position: ev.deckPosition,
    region: ev.region,
    filters_snapshot: ev.filtersSnapshot,
    title_snapshot: ev.titleSnapshot ?? null,
    is_undone: localIsUndone,
  });
  if (!error) {
    // An undo can finish locally while the original insert is in flight. If
    // its remote update ran before the insert committed, repair the inserted
    // row after the insert succeeds.
    if (!localIsUndone && (await isLocalSwipeUndone(ev.userId, ev.eventId))) {
      await syncRemoteSwipeUndo(ev.eventId);
    }
    await updateLocalSwipe(ev.eventId, { sync_pending: false });
    return;
  }
  // event_id is the idempotency key. A duplicate means a previous ambiguous
  // request succeeded and the queue can safely advance.
  if (error.code === '23505') {
    if (await isLocalSwipeUndone(ev.userId, ev.eventId)) {
      await syncRemoteSwipeUndo(ev.eventId);
    }
    await updateLocalSwipe(ev.eventId, { sync_pending: false });
    return;
  }
  if (error.code === '42501') {
    const verdict = await classifyRlsRejection(ev);
    if (verdict === 'retry') throw error;
    if (verdict === 'foreign') {
      logger.warn('swipe sync dropped event of a different user', {
        eventId: ev.eventId,
      });
      events.swipeSyncFailed({ reason: 'foreign-user', queued: 0 });
      await updateLocalSwipe(ev.eventId, { sync_pending: false });
      return;
    }
  }
  if (isPermanentSwipeSyncError(error)) {
    // The row can never be accepted as-is. The local copy above keeps
    // on-device personalization correct; drop the event from the queue
    // instead of blocking everything behind it forever.
    logger.warn('swipe sync rejected permanently; keeping local copy only', {
      code: error.code,
      message: error.message,
    });
    events.swipeSyncFailed({ reason: `permanent:${error.code}`, queued: 0 });
    await updateLocalSwipe(ev.eventId, { sync_pending: false });
    return;
  }
  throw error;
}

function isSwipeStillQueued(eventId: string): boolean {
  return useSwipeQueue.getState().pending.some((queued) => queued.eventId === eventId);
}

export async function syncSwipeUndo(eventId: string): Promise<void> {
  await updateLocalSwipe(eventId, { is_undone: true, sync_pending: true });
  if (!isSupabaseConfigured) return;
  try {
    const rows = await syncRemoteSwipeUndo(eventId);
    if (rows > 0) {
      // Original swipe still queued => the queue clears the flag after insert.
      if (!isSwipeStillQueued(eventId)) {
        await updateLocalSwipe(eventId, { sync_pending: false });
      }
      return;
    }
    // 0 rows: the insert has not landed yet (it will carry is_undone=true) or
    // RLS no-op'd the update. In the second case retry via the undo queue.
    if (isSwipeStillQueued(eventId)) return;
  } catch (error) {
    // The local tombstone is the immediate source of truth: an unavailable
    // server must not block the user from restoring the card locally.
    logger.warn('swipe undo remote sync deferred', {
      message: (error as Error).message,
    });
  }
  // Durable undo op, retried by the flush timer/reconnect hook.
  await useSwipeQueue.getState().enqueueUndo(eventId);
}

type QueueSet = (partial: Partial<QueueState>) => void;
type QueueGet = () => QueueState;

let hydrating: Promise<void> | null = null;

async function runHydrate(set: QueueSet, get: QueueGet): Promise<void> {
  // Hydrate sırasında enqueue edilen swipe'lar ezilmesin: başlangıçtaki id'leri
  // not al, bittiğinde sonradan eklenenleri birleştir.
  const startIds = new Set(get().pending.map((event) => event.eventId));
  const valid: SwipeEvent[] = [];
  let rewriteQueue = false;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) {
      let arr: unknown;
      try {
        arr = JSON.parse(raw);
      } catch (e) {
        rewriteQueue = true;
        logger.warn('swipe.queue hydrate quarantined malformed payload', {
          message: (e as Error).message,
        });
        arr = [];
      }
      if (!Array.isArray(arr)) {
        rewriteQueue = true;
        logger.warn('swipe.queue hydrate quarantined non-array payload', {
          message: 'persisted queue payload must be an array',
        });
        arr = [];
      }
      const items = Array.isArray(arr) ? arr : [];
      for (const item of items) {
        const parsed = SwipeEventSchema.safeParse(item);
        if (parsed.success) valid.push(parsed.data);
        else rewriteQueue = true;
      }
    }
  } catch (e) {
    logger.warn('swipe.queue hydrate failed', {
      message: (e as Error).message,
    });
    rewriteQueue = true;
  }

  let storedUndos: string[] = [];
  try {
    const rawUndos = await AsyncStorage.getItem(UNDO_STORAGE_KEY);
    const parsedUndos: unknown = rawUndos ? JSON.parse(rawUndos) : [];
    if (Array.isArray(parsedUndos)) {
      storedUndos = parsedUndos.filter((id): id is string => typeof id === 'string');
    }
  } catch {
    storedUndos = [];
  }

  try {
    const recovered = (await localDb.getPendingSwipes())
      .map(localSwipeToEvent)
      .filter((event): event is SwipeEvent => event !== null);
    const seen = new Set(valid.map((event) => event.eventId));
    for (const event of recovered) {
      if (seen.has(event.eventId)) continue;
      seen.add(event.eventId);
      valid.push(event);
      rewriteQueue = true;
    }
  } catch (e) {
    logger.warn('swipe.queue local recovery failed', {
      message: (e as Error).message,
    });
  }

  // Await sırasında gelen yeni swipe'ları ve undo'ları koru.
  const merged = [...valid];
  const mergedIds = new Set(merged.map((event) => event.eventId));
  for (const event of get().pending) {
    if (startIds.has(event.eventId) || mergedIds.has(event.eventId)) continue;
    merged.push(event);
    rewriteQueue = true;
  }
  const undos = [...new Set([...storedUndos, ...get().pendingUndos])];

  set({ pending: merged, pendingUndos: undos });
  if (rewriteQueue) await persist(merged);
  if (merged.length > 0 || undos.length > 0) void get().flush();
}

export const useSwipeQueue = create<QueueState>((set, get) => ({
  pending: [],
  pendingUndos: [],
  inFlight: false,
  lastError: null,

  hydrate: () => {
    // Tekrarlı çağrılar aynı yükleme işini paylaşır (üst üste binen hydrate yok).
    if (hydrating) return hydrating;
    hydrating = runHydrate(set, get).finally(() => {
      hydrating = null;
    });
    return hydrating;
  },

  enqueue: async (event) => {
    // The local record is the second durable recovery path if AsyncStorage
    // rejects the queue write or the process dies before the queue is flushed.
    await insertLocalSwipe(toLocalSwipe(event, false));
    if (get().pending.some((queued) => queued.eventId === event.eventId)) {
      void get().flush();
      return;
    }
    const next = [...get().pending, event];
    set({ pending: next });
    await persist(next);
    void get().flush();
  },

  enqueueUndo: async (eventId) => {
    if (get().pendingUndos.includes(eventId)) return;
    const next = [...get().pendingUndos, eventId];
    set({ pendingUndos: next });
    await persistUndos(next);
    void get().flush();
  },

  flush: async () => {
    if (get().inFlight) return;
    // Backoff penceresi: kapalı sunucuyu her tetikte yoklama.
    if (Date.now() < nextRetryAt) return;
    set({ inFlight: true, lastError: null });
    try {
      while (get().pending.length > 0) {
        const head = get().pending[0];
        if (!head) break;
        try {
          await withTimeout(syncSwipeEvent(head), SYNC_TIMEOUT_MS);
          // Remove by id, not position: an enqueue/hydrate may have shifted the queue.
          const next = get().pending.filter((queued) => queued.eventId !== head.eventId);
          set({ pending: next });
          await persist(next);
          failureStreak = 0;
          nextRetryAt = 0;
        } catch (err) {
          recordFailure(err, get().pending.length);
          set({ lastError: syncFailureReason(err) });
          return;
        }
      }

      // Undo op'ları, ilgili swipe sunucuya ulaştıktan sonra uygulanır.
      for (const eventId of [...get().pendingUndos]) {
        if (isSwipeStillQueued(eventId)) continue;
        try {
          const rows = await withTimeout(syncRemoteSwipeUndo(eventId), SYNC_TIMEOUT_MS);
          if (rows === 0) {
            const attempts = (undoAttempts.get(eventId) ?? 0) + 1;
            if (attempts < MAX_UNDO_ATTEMPTS) {
              undoAttempts.set(eventId, attempts);
              continue;
            }
            logger.warn('swipe undo dropped after repeated 0-row updates', { eventId });
          }
          undoAttempts.delete(eventId);
          const next = get().pendingUndos.filter((id) => id !== eventId);
          set({ pendingUndos: next });
          await persistUndos(next);
          await updateLocalSwipe(eventId, { sync_pending: false });
          failureStreak = 0;
          nextRetryAt = 0;
        } catch (err) {
          recordFailure(err, get().pendingUndos.length);
          set({ lastError: syncFailureReason(err) });
          return;
        }
      }
    } finally {
      set({ inFlight: false });
    }
  },

  markUndone: async (eventId) => {
    await syncSwipeUndo(eventId);
  },

  purge: async (userId) => {
    const next = userId ? get().pending.filter((event) => event.userId !== userId) : [];
    // Undo op'ları başka hesapta tekrar oynatılmasın: silinen swipe'lara ait olanları at.
    const removedIds = new Set(
      get()
        .pending.filter((event) => !next.includes(event))
        .map((event) => event.eventId),
    );
    const nextUndos = userId ? get().pendingUndos.filter((id) => !removedIds.has(id)) : [];
    set({ pending: next, pendingUndos: nextUndos, lastError: null });
    failureStreak = 0;
    nextRetryAt = 0;
    await persistUndos(nextUndos);
    await persist(next);
  },
}));

/** Backoff'u sonraki denemeye taşır; telemetry yalnızca ilk hatada, kodlu gider. */
function recordFailure(err: unknown, queued: number): void {
  logger.warn('swipe.flush failed; will retry', {
    message: (err as Error | null)?.message ?? 'unknown',
  });
  if (failureStreak === 0) {
    events.swipeSyncFailed({ reason: syncFailureReason(err), queued });
  }
  const delay = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** failureStreak);
  failureStreak += 1;
  nextRetryAt = Date.now() + delay;
}
