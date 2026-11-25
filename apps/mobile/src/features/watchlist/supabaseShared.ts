import { z } from 'zod';

// Ortak watchlist Supabase tanimlari: queue.ts ve store.ts ayni kaynaktan okur.
// '*' so reads keep working against a database that does not have the
// reaction/rating columns yet (migration 0042).
export const WATCHLIST_SELECT = '*';

export const WatchlistLocalIdSchema = z.string().min(1);

export const WatchlistRowSchema = z.object({
  id: WatchlistLocalIdSchema,
  user_id: WatchlistLocalIdSchema,
  title_id: WatchlistLocalIdSchema,
  priority: z.enum(['top', 'normal']),
  position: z.number().int(),
  added_at: z.string(),
  watched_at: z.string().nullable(),
  removed_at: z.string().nullable(),
  reaction: z.enum(['loved', 'liked', 'disliked']).nullable().optional(),
  // PostgREST may serialise numeric as a string.
  rating: z
    .union([z.number(), z.string().transform(Number)])
    .nullable()
    .optional(),
  reacted_at: z.string().nullable().optional(),
});

export function throwIfSupabaseError(error: unknown): asserts error is null {
  if (!error) return;
  if (error instanceof Error) throw error;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const { message, code } = error as { message?: unknown; code?: unknown };
    if (typeof message === 'string') {
      // Keep the Postgres/PostgREST code so the queue can classify the failure.
      throw Object.assign(new Error(message), typeof code === 'string' ? { code } : {});
    }
  }
  throw new Error(String(error));
}
