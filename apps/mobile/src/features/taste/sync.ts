import AsyncStorage from '@react-native-async-storage/async-storage';

import type { TasteEventType } from '@flixy/shared';

import { logger } from '../../lib/logger';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';

const STORAGE_KEY = 'flixy.taste_events_queue.v1';
const MAX_QUEUE_SIZE = 200;
const BATCH_SIZE = 25;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PERMANENT_ERROR_CODES = new Set([
  '23502', // not_null_violation
  '23503', // foreign_key_violation
  '23514', // check_violation
  '22P02', // invalid_text_representation
  '42501', // insufficient_privilege (RLS)
  '42P01', // undefined_table
  'PGRST205', // table missing from PostgREST schema cache
]);

export type PendingTasteEvent = {
  id: string;
  userId: string;
  titleId: string;
  kind: TasteEventType;
  weight: number;
  occurredAt: string;
};

export function isPermanentTasteSyncError(
  error: { code?: string | null } | null | undefined,
): boolean {
  const code = error?.code;
  return typeof code === 'string' && PERMANENT_ERROR_CODES.has(code);
}

export function capTasteEventQueue<T>(queue: T[], max: number = MAX_QUEUE_SIZE): T[] {
  if (max <= 0) return [];
  if (queue.length <= max) return queue;
  return queue.slice(queue.length - max);
}

export function computeBackoffMs(failureStreak: number): number {
  if (failureStreak <= 0) return 0;
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (failureStreak - 1));
}

function makeId(): string {
  const c = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

let failureStreak = 0;
let nextRetryAt = 0;
let inFlight = false;

/** Reset module retry state (for tests). */
export function _resetTasteSyncStateForTests(): void {
  failureStreak = 0;
  nextRetryAt = 0;
  inFlight = false;
}

async function readQueue(): Promise<PendingTasteEvent[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingTasteEvent[]) : [];
  } catch (error) {
    logger.warn('taste.sync readQueue failed', { message: String(error) });
    return [];
  }
}

async function writeQueue(queue: PendingTasteEvent[]): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(capTasteEventQueue(queue)));
  } catch (error) {
    logger.warn('taste.sync writeQueue failed', { message: String(error) });
  }
}

/**
 * Queue a behavioural taste event for best-effort Supabase sync.
 * Local storage stays the ranking source of truth; sync failures never throw.
 */
export async function enqueueTasteEvent(
  event: Omit<PendingTasteEvent, 'id'> & { id?: string; isAnonymous?: boolean },
): Promise<void> {
  if (!isSupabaseConfigured || event.isAnonymous) return;
  if (!UUID_REGEX.test(event.userId) || !UUID_REGEX.test(event.titleId)) return;

  const entry: PendingTasteEvent = {
    id: event.id ?? makeId(),
    userId: event.userId,
    titleId: event.titleId,
    kind: event.kind,
    weight: event.weight,
    occurredAt: event.occurredAt,
  };

  const current = await readQueue();
  await writeQueue([...current, entry]);
  void flushTasteEvents();
}

export async function flushTasteEvents(nowMs: number = Date.now()): Promise<void> {
  if (!isSupabaseConfigured || inFlight) return;
  if (nowMs < nextRetryAt) return;

  inFlight = true;
  try {
    const queue = await readQueue();
    if (queue.length === 0) return;

    const batch = queue.slice(0, BATCH_SIZE);
    const rest = queue.slice(batch.length);
    const rows = batch.map((e) => ({
      user_id: e.userId,
      title_id: e.titleId,
      kind: e.kind,
      weight: e.weight,
      occurred_at: e.occurredAt,
    }));

    const { error } = await supabase.from('taste_events').insert(rows);
    if (!error) {
      failureStreak = 0;
      nextRetryAt = 0;
      await writeQueue(rest);
      return;
    }

    if (isPermanentTasteSyncError(error)) {
      logger.warn('taste.sync dropped permanent batch error', { code: error.code });
      failureStreak = 0;
      nextRetryAt = 0;
      await writeQueue(rest);
      return;
    }

    failureStreak += 1;
    nextRetryAt = nowMs + computeBackoffMs(failureStreak);
    logger.warn('taste.sync transient failure, will retry', {
      code: error.code,
      retryInMs: nextRetryAt - nowMs,
    });
  } catch (error) {
    failureStreak += 1;
    nextRetryAt = nowMs + computeBackoffMs(failureStreak);
    logger.warn('taste.sync unexpected failure, will retry', { message: String(error) });
  } finally {
    inFlight = false;
  }
}
