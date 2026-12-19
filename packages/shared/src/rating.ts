import type { WatchReaction } from './schemas/watchlist';

export const MIN_RATING = 0.5;
export const MAX_RATING = 10;

/** Taste weight of each quick chip; an unrated "Seen" is only a weak positive. */
export const REACTION_TASTE_WEIGHTS: Record<WatchReaction, number> = {
  loved: 5,
  liked: 3,
  disliked: -3,
};
export const UNRATED_SEEN_WEIGHT = 0.5;

const RATING_MIDPOINT = 5.5;
const RATING_SCALE = 1.1;
const MIN_RATINGS_FOR_MEAN = 5;

export function clampRating(value: number): number {
  return Math.min(MAX_RATING, Math.max(MIN_RATING, Math.round(value * 10) / 10));
}

export type RatingBand = WatchReaction | 'meh';

export function reactionFromRating(rating: number): RatingBand {
  if (rating >= 8) return 'loved';
  if (rating >= 6) return 'liked';
  if (rating >= 4) return 'meh';
  return 'disliked';
}

/** The user's own average, once there is enough data to trust it. */
export function meanRating(ratings: readonly (number | null | undefined)[]): number | null {
  const rated = ratings.filter((r): r is number => typeof r === 'number');
  if (rated.length < MIN_RATINGS_FOR_MEAN) return null;
  return rated.reduce((sum, r) => sum + r, 0) / rated.length;
}

export type RatingContext = {
  userMean?: number | null | undefined;
  crowdRating?: number | null | undefined;
};

/** Continuous taste weight (-5..5) for a score out of 10. */
export function ratingWeight(rating: number, context: RatingContext = {}): number {
  const { userMean, crowdRating } = context;
  // Only re-centre for clearly harsh or generous raters.
  const midpoint =
    userMean != null && Math.abs(userMean - RATING_MIDPOINT) > 1 ? userMean : RATING_MIDPOINT;
  let weight = (rating - midpoint) * RATING_SCALE;
  // Loving what the crowd did not is a stronger statement of personal taste.
  if (crowdRating && rating - crowdRating >= 2) weight += 0.5;
  return Math.min(5, Math.max(-5, weight));
}

export function watchedWeight(
  entry: { rating?: number | null | undefined; reaction?: WatchReaction | null | undefined },
  context: RatingContext = {},
): number {
  if (entry.rating != null) return ratingWeight(entry.rating, context);
  if (entry.reaction) return REACTION_TASTE_WEIGHTS[entry.reaction];
  return UNRATED_SEEN_WEIGHT;
}
