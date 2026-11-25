import * as Crypto from 'expo-crypto';
import { z } from 'zod';

import type { WatchlistItem } from '@flixy/shared';

import { type LocalWatchlistItem, localDb } from '../../lib/localDb';
import { logger } from '../../lib/logger';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { createWatchlistQueueOperation, syncWatchlistOperation, watchlistQueue } from './queue';
import {
  WATCHLIST_SELECT,
  WatchlistLocalIdSchema,
  WatchlistRowSchema,
  throwIfSupabaseError,
} from './supabaseShared';

export const RowSchema = WatchlistRowSchema;

const LocalWatchlistItemSchema = z.object({
  id: WatchlistLocalIdSchema,
  userId: WatchlistLocalIdSchema,
  titleId: WatchlistLocalIdSchema,
  priority: z.enum(['top', 'normal']),
  position: z.number().int(),
  addedAt: z.string(),
  watchedAt: z.string().nullable().optional(),
  removedAt: z.string().nullable().optional(),
  reaction: z.enum(['loved', 'liked', 'disliked']).nullable().optional(),
  rating: z.number().nullable().optional(),
});

export function rowToItem(r: z.infer<typeof RowSchema>): WatchlistItem {
  return LocalWatchlistItemSchema.parse({
    id: r.id,
    userId: r.user_id,
    titleId: r.title_id,
    priority: r.priority,
    position: r.position,
    addedAt: r.added_at,
    watchedAt: r.watched_at,
    removedAt: r.removed_at,
    reaction: r.reaction,
    rating: r.rating,
  });
}

async function enqueueAfterRemoteFailure(
  operation: ReturnType<typeof createWatchlistQueueOperation>,
) {
  try {
    await watchlistQueue.enqueue(operation);
  } catch (error) {
    // The local projection is already committed. If storage itself is
    // unavailable, keep the user-facing mutation successful and leave the
    // local copy available for the next retry/read cycle.
    logger.warn('watchlist outbox persistence failed', {
      message: (error as Error).message,
    });
  }
}

/**
 * Yerel yazma (kota dolu vb.) basarisiz olabilir. Sunucu yapilandirilmissa
 * degisiklik yine de kuyruk/uzak yol uzerinden kalicilasir, bu yuzden hata
 * loglanip devam edilir; sunucu yoksa yerel kopya tek kayit oldugundan hata
 * cagiriciya (UI mutation hata durumu) iletilir.
 */
async function tolerateLocalFailure<T>(task: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await task();
  } catch (error) {
    if (!isSupabaseConfigured) throw error;
    logger.error('watchlist local write failed; relying on remote/outbox', {
      message: (error as Error).message,
    });
    return fallback;
  }
}

// Mutations are applied strictly one after another. Together with the
// "queue first when anything is pending" rule below this keeps server-side
// ordering identical to the user's action order, so a removed title cannot be
// resurrected by an older queued add that replays later.
let mutationTail: Promise<unknown> = Promise.resolve();
function serializeMutation<T>(task: () => Promise<T>): Promise<T> {
  const run = mutationTail.then(task, task);
  mutationTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Sync directly only when nothing older is waiting in the outbox. Returns
 * `{ queued: true }` when the op was parked behind older pending ops.
 */
async function syncInOrder(
  operation: ReturnType<typeof createWatchlistQueueOperation>,
): Promise<{ queued: true } | { queued: false; data: unknown }> {
  await watchlistQueue.flush();
  if (watchlistQueue.pendingCount() > 0) {
    await enqueueAfterRemoteFailure(operation);
    return { queued: true };
  }
  try {
    return { queued: false, data: await syncWatchlistOperation(operation) };
  } catch {
    await enqueueAfterRemoteFailure(operation);
    return { queued: true };
  }
}

// STAB-10: bir satirin yerel id'si sunucudaki id ile ayni olmayabilir (offline
// eklenip upsert edilen satir). Id'den (user,title) cozumleyebilmek icin bilinen
// satirlari hatirla; bilinen id'ler icin guncellemeyi (user_id,title_id) ile yap.
const knownRows = new Map<string, { userId: string; titleId: string }>();
const KNOWN_ROWS_MAX = 2000;
function rememberRow(row: { id: string; user_id: string; title_id: string }) {
  if (knownRows.size >= KNOWN_ROWS_MAX) {
    const oldest = knownRows.keys().next().value;
    if (oldest !== undefined) knownRows.delete(oldest);
  }
  knownRows.set(row.id, { userId: row.user_id, titleId: row.title_id });
}

export const watchlistStore = {
  async getWatchlist(userId: string): Promise<LocalWatchlistItem[]> {
    if (!isSupabaseConfigured) {
      const rows = await localDb.getWatchlist(userId);
      for (const row of rows) rememberRow(row);
      return rows;
    }

    // Give durable local mutations a chance to reach the server before a
    // remote read can return an older projection of the same watchlist.
    await watchlistQueue.flush();

    try {
      const { data, error } = await supabase
        .from('watchlist_items')
        .select(WATCHLIST_SELECT)
        .eq('user_id', userId)
        .is('removed_at', null);
      throwIfSupabaseError(error);
      const rows = z.array(RowSchema).parse(data ?? []);
      for (const row of rows) rememberRow(row);
      return rows;
    } catch {
      // localDb is the authoritative read source while the network is down;
      // it includes mutations that may still be waiting in the outbox.
      const rows = await localDb.getWatchlist(userId);
      for (const row of rows) rememberRow(row);
      return rows;
    }
  },

  async upsertWatchlistItem(item: Omit<LocalWatchlistItem, 'id'>): Promise<LocalWatchlistItem> {
    return serializeMutation(async () => {
      const local = await tolerateLocalFailure(() => localDb.upsertWatchlistItem(item), {
        id: Crypto.randomUUID(),
        ...item,
      } as LocalWatchlistItem);
      rememberRow(local);
      if (!isSupabaseConfigured) return local;

      const operation = createWatchlistQueueOperation({ type: 'upsert', item });
      const result = await syncInOrder(operation);
      if (result.queued) return local;
      try {
        return RowSchema.parse(result.data);
      } catch {
        // The write reached the server but the echoed row is unusable.
        return local;
      }
    });
  },

  async updateWatchlistItem(id: string, updates: Partial<LocalWatchlistItem>): Promise<void> {
    return serializeMutation(async () => {
      await tolerateLocalFailure(() => localDb.updateWatchlistItem(id, updates), undefined);
      if (!isSupabaseConfigured) return;

      const known = knownRows.get(id);
      const operation = createWatchlistQueueOperation(
        known
          ? { type: 'updateByTitle', userId: known.userId, titleId: known.titleId, updates }
          : { type: 'update', itemId: id, updates },
      );
      await syncInOrder(operation);
    });
  },

  async updateWatchlistItemByTitle(
    userId: string,
    titleId: string,
    updates: Partial<LocalWatchlistItem>,
  ): Promise<void> {
    return serializeMutation(async () => {
      await tolerateLocalFailure(
        () => localDb.updateWatchlistItemByTitle(userId, titleId, updates),
        undefined,
      );
      if (!isSupabaseConfigured) return;

      const operation = createWatchlistQueueOperation({
        type: 'updateByTitle',
        userId,
        titleId,
        updates,
      });
      await syncInOrder(operation);
    });
  },
};

export const watchlistSchemas = { LocalWatchlistItemSchema, RowSchema };
