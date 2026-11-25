import { z } from 'zod';

import { UserIdSchema } from './user';

/** Priority bucket for a watchlist row (FSD section 3.7). */
export const WatchlistPrioritySchema = z.enum(['top', 'normal']);
export type WatchlistPriority = z.infer<typeof WatchlistPrioritySchema>;

/** Quick sentiment on a watched title; a numeric rating supersedes it. */
export const WatchReactionSchema = z.enum(['loved', 'liked', 'disliked']);
export type WatchReaction = z.infer<typeof WatchReactionSchema>;

/** Server row in watchlist_items. */
export const WatchlistItemSchema = z.object({
  id: z.string().uuid(),
  userId: UserIdSchema,
  titleId: z.string().uuid(),
  priority: WatchlistPrioritySchema,
  position: z.number().int(),
  addedAt: z.string(),
  watchedAt: z.string().nullable().optional(),
  removedAt: z.string().nullable().optional(),
  reaction: WatchReactionSchema.nullable().optional(),
  /** User score, 0.5-10 in 0.1 steps. */
  rating: z.number().min(0.5).max(10).nullable().optional(),
});
export type WatchlistItem = z.infer<typeof WatchlistItemSchema>;
