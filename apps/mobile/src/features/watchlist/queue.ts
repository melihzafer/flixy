import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { z } from 'zod';
import { create } from 'zustand';

import type { LocalWatchlistItem } from '../../lib/localDb';
import { logger } from '../../lib/logger';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import {
  WATCHLIST_SELECT,
  WatchlistLocalIdSchema,
  WatchlistRowSchema,
  throwIfSupabaseError,
} from './supabaseShared';

/**
 * Watchlist mutations are local-first. A failed remote mutation is retained
 * here so a restart or reconnect cannot silently lose the user's change.
 * Operations are applied in insertion order and each operation is safe to
 * replay: upsert uses the server's user/title conflict key and updates are
 * field assignments.
 */

export const WATCHLIST_QUEUE_STORAGE_KEY = 'flixy.watchlist_queue.v1';
const LocalIdSchema = WatchlistLocalIdSchema;

const WatchlistInputSchema = WatchlistRowSchema.omit({ id: true });

const WatchlistUpdatesSchema = WatchlistRowSchema.partial();

const QueueOperationSchema = z.discriminatedUnion('type', [
  z.object({
    operationId: LocalIdSchema,
    type: z.literal('upsert'),
    item: WatchlistInputSchema,
  }),
  z.object({
    operationId: LocalIdSchema,
    type: z.literal('update'),
    itemId: LocalIdSchema,
    updates: WatchlistUpdatesSchema,
  }),
  z.object({
    operationId: LocalIdSchema,
    type: z.literal('updateByTitle'),
    userId: LocalIdSchema,
    titleId: LocalIdSchema,
    updates: WatchlistUpdatesSchema,
  }),
]);

export type WatchlistQueueOperation =
  | {
      operationId: string;
      type: 'upsert';
      item: Omit<LocalWatchlistItem, 'id'>;
    }
  | {
      operationId: string;
      type: 'update';
      itemId: string;
      updates: Partial<LocalWatchlistItem>;
    }
  | {
      operationId: string;
      type: 'updateByTitle';
      userId: string;
      titleId: string;
      updates: Partial<LocalWatchlistItem>;
    };

export type WatchlistQueueOperationInput =
  | (Omit<Extract<WatchlistQueueOperation, { type: 'upsert' }>, 'operationId'> & {
      operationId?: string;
    })
  | (Omit<Extract<WatchlistQueueOperation, { type: 'update' }>, 'operationId'> & {
      operationId?: string;
    })
  | (Omit<Extract<WatchlistQueueOperation, { type: 'updateByTitle' }>, 'operationId'> & {
      operationId?: string;
    });

export const WatchlistQueueOperationSchema = QueueOperationSchema;

let generatedOperationCount = 0;
let storageWriteTail: Promise<void> = Promise.resolve();

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return String(error);
}

function newOperationId(): string {
  // The suffix also keeps tests and unusual native implementations safe when
  // randomUUID is mocked or temporarily returns the same value.
  const id = Crypto.randomUUID();
  generatedOperationCount += 1;
  return `${id}-${generatedOperationCount}`;
}

export function createWatchlistQueueOperation(
  input: WatchlistQueueOperationInput,
): WatchlistQueueOperation {
  return QueueOperationSchema.parse({
    ...input,
    operationId: input.operationId ?? newOperationId(),
  }) as WatchlistQueueOperation;
}

async function persist(pending: WatchlistQueueOperation[]): Promise<void> {
  const write = storageWriteTail.then(() =>
    AsyncStorage.setItem(WATCHLIST_QUEUE_STORAGE_KEY, JSON.stringify(pending)),
  );
  storageWriteTail = write.then(
    () => undefined,
    () => undefined,
  );
  await write;
}

function dedupeOperations(operations: WatchlistQueueOperation[]): WatchlistQueueOperation[] {
  const seen = new Set<string>();
  const result: WatchlistQueueOperation[] = [];
  for (const operation of operations) {
    if (seen.has(operation.operationId)) continue;
    seen.add(operation.operationId);
    result.push(operation);
  }
  return result;
}

/** Apply one validated operation to Supabase. The returned row is used by the
 * store to preserve the existing online upsert return shape. */
export async function syncWatchlistOperation(operation: WatchlistQueueOperation): Promise<unknown> {
  const parsed = QueueOperationSchema.parse(operation) as WatchlistQueueOperation;

  if (!isSupabaseConfigured) return undefined;

  if (parsed.type === 'upsert') {
    const { data, error } = await supabase
      .from('watchlist_items')
      .upsert(parsed.item, { onConflict: 'user_id,title_id' })
      .select(WATCHLIST_SELECT)
      .single();
    throwIfSupabaseError(error);
    return data;
  }

  if (parsed.type === 'update') {
    const { error } = await supabase
      .from('watchlist_items')
      .update(parsed.updates)
      .eq('id', parsed.itemId);
    throwIfSupabaseError(error);
    return undefined;
  }

  const { error } = await supabase
    .from('watchlist_items')
    .update(parsed.updates)
    .eq('user_id', parsed.userId)
    .eq('title_id', parsed.titleId);
  throwIfSupabaseError(error);
  return undefined;
}

type WatchlistQueueState = {
  pending: WatchlistQueueOperation[];
  inFlight: boolean;
  lastError: string | null;
  enqueue: (operation: WatchlistQueueOperationInput) => Promise<void>;
  hydrate: () => Promise<void>;
  flush: () => Promise<void>;
  /** Drop every queued op (e.g. on sign-out so user A's ops never replay as user B). */
  purge: () => Promise<void>;
};

// All reads/writes of the persisted queue run through this tail so an enqueue,
// a hydrate and the flush's head removal can never interleave and overwrite
// each other (STAB-07).
let mutexTail: Promise<void> = Promise.resolve();
function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = mutexTail.then(task, task);
  mutexTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

let hydrated = false;
/** Consecutive server-side rejections per operation (memory only). */
const rejectionCounts = new Map<string, number>();

export const WATCHLIST_DEAD_LETTER_STORAGE_KEY = 'flixy.watchlist_queue.dead.v1';
const DEAD_LETTER_MAX = 50;

/** Postgres codes that will never succeed on retry (see swipe queue). */
const PERMANENT_SYNC_ERROR_CODES = new Set([
  '23502', // not_null_violation
  '23503', // foreign_key_violation
  '23514', // check_violation
  '22P02', // invalid_text_representation
  '42501', // insufficient_privilege (RLS)
  '42703', // undefined_column
]);
/** A server that keeps answering with a coded error gets this many tries. */
const MAX_SERVER_REJECTIONS = 5;
/** Hard ceiling for one remote call so a stalled socket cannot hold the queue. */
export const WATCHLIST_SYNC_TIMEOUT_MS = 20_000;

function errorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

export function isPermanentWatchlistSyncError(error: unknown): boolean {
  const code = errorCode(error);
  return code !== null && PERMANENT_SYNC_ERROR_CODES.has(code);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('watchlist sync timed out')), ms);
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

async function writeDeadLetter(operation: WatchlistQueueOperation, reason: string) {
  try {
    const raw = await AsyncStorage.getItem(WATCHLIST_DEAD_LETTER_STORAGE_KEY);
    let list: unknown[] = [];
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        list = [];
      }
    }
    list.push({ operation, reason, at: new Date().toISOString() });
    await AsyncStorage.setItem(
      WATCHLIST_DEAD_LETTER_STORAGE_KEY,
      JSON.stringify(list.slice(-DEAD_LETTER_MAX)),
    );
  } catch (error) {
    logger.warn('watchlist.queue dead-letter write failed', {
      message: errorMessage(error),
    });
  }
}

export const useWatchlistQueue = create<WatchlistQueueState>((set, get) => {
  /** Read storage into state. Caller must hold the mutex. */
  const readStorage = async (): Promise<void> => {
    try {
      const raw = await AsyncStorage.getItem(WATCHLIST_QUEUE_STORAGE_KEY);
      if (!raw) {
        set({ pending: [] });
        hydrated = true;
        return;
      }

      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch (error) {
        set({ pending: [] });
        await persist([]);
        hydrated = true;
        logger.warn('watchlist.queue hydrate quarantined malformed payload', {
          message: errorMessage(error),
        });
        return;
      }

      if (!Array.isArray(value)) {
        set({ pending: [] });
        await persist([]);
        hydrated = true;
        logger.warn('watchlist.queue hydrate quarantined non-array payload', {
          message: 'persisted queue payload must be an array',
        });
        return;
      }

      const valid: WatchlistQueueOperation[] = [];
      let malformed = false;
      for (const candidate of value) {
        const parsed = QueueOperationSchema.safeParse(candidate);
        if (parsed.success) valid.push(parsed.data as WatchlistQueueOperation);
        else malformed = true;
      }

      const deduped = dedupeOperations(valid);
      if (malformed || deduped.length !== valid.length) {
        await persist(deduped);
        logger.warn('watchlist.queue hydrate quarantined malformed entries', {
          message: 'persisted queue contains invalid or duplicate operations',
        });
      }
      set({ pending: deduped });
      hydrated = true;
    } catch (error) {
      logger.warn('watchlist.queue hydrate failed', {
        message: errorMessage(error),
      });
    }
  };

  /** Like readStorage, but ops enqueued while storage was unreadable (never
   * persisted) are merged in and written once the read finally succeeds. */
  const loadFromStorage = async (): Promise<void> => {
    const unsaved = hydrated ? [] : get().pending;
    await readStorage();
    if (!hydrated || unsaved.length === 0) return;
    const merged = dedupeOperations([...get().pending, ...unsaved]);
    await persist(merged);
    set({ pending: merged });
  };

  const ensureLoaded = async (): Promise<void> => {
    if (!hydrated) await loadFromStorage();
  };

  /** Remove one op by id (never by position) and persist. Holds the mutex. */
  const removeOperation = (operationId: string) =>
    runExclusive(async () => {
      const next = get().pending.filter((op) => op.operationId !== operationId);
      await persist(next);
      set({ pending: next });
    });

  return {
    pending: [],
    inFlight: false,
    lastError: null,

    // Explicit re-read (boot / tests). enqueue and flush only hydrate once.
    hydrate: () => runExclusive(loadFromStorage),

    enqueue: async (input) => {
      const operation = createWatchlistQueueOperation(input);
      await runExclusive(async () => {
        await ensureLoaded();
        if (get().pending.some((item) => item.operationId === operation.operationId)) return;
        const next = [...get().pending, operation];
        // If the stored queue could not be read, never overwrite it with a
        // partial list: keep the op in memory and merge it on the next load.
        if (hydrated) await persist(next);
        set({ pending: next, lastError: null });
      });
    },

    purge: () =>
      runExclusive(async () => {
        rejectionCounts.clear();
        await persist([]);
        set({ pending: [], lastError: null });
        hydrated = true;
      }),

    flush: async () => {
      if (!isSupabaseConfigured) return;
      if (get().inFlight) return;
      // Claim the flag before any await so two callers cannot both drain.
      set({ inFlight: true, lastError: null });
      try {
        await runExclusive(ensureLoaded);

        while (get().pending.length > 0) {
          const head = get().pending[0];
          if (!head) break;

          try {
            await withTimeout(syncWatchlistOperation(head), WATCHLIST_SYNC_TIMEOUT_MS);
            rejectionCounts.delete(head.operationId);
            await removeOperation(head.operationId);
          } catch (error) {
            const message = errorMessage(error);
            const code = errorCode(error);
            // A coded error means the server answered and refused the op.
            const rejections = code ? (rejectionCounts.get(head.operationId) ?? 0) + 1 : 0;
            const poison =
              isPermanentWatchlistSyncError(error) || rejections >= MAX_SERVER_REJECTIONS;
            if (poison) {
              // Dead-letter instead of blocking every later op forever.
              logger.warn('watchlist.queue dropping poison operation', {
                message,
                code,
              });
              rejectionCounts.delete(head.operationId);
              await writeDeadLetter(head, `${code ?? 'unknown'}: ${message}`);
              await removeOperation(head.operationId);
              continue;
            }
            if (code) rejectionCounts.set(head.operationId, rejections);
            set({ lastError: message });
            logger.warn('watchlist.queue flush failed; will retry', {
              message,
            });
            // Keep the head in storage; the next boot/reconnect/read retries
            // it in FIFO order. No sleep here: callers await flush() on every
            // read/mutation and must not pay a fixed delay for a down network.
            break;
          }
        }
      } finally {
        set({ inFlight: false });
      }
    },
  };
});

/** Plain functions for app bootstrap/reconnect code that is outside React. */
export const watchlistQueue = {
  enqueue: (operation: WatchlistQueueOperationInput) =>
    useWatchlistQueue.getState().enqueue(operation),
  hydrate: () => useWatchlistQueue.getState().hydrate(),
  flush: () => useWatchlistQueue.getState().flush(),
  purge: () => useWatchlistQueue.getState().purge(),
  /** Number of ops still waiting for the server (ordering guard for the store). */
  pendingCount: () => useWatchlistQueue.getState().pending.length,
};
