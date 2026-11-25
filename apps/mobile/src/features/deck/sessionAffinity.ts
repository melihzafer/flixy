/**
 * "Instant adaptation": nudges the not-yet-visible part of the deck toward what
 * the user is reacting to right now. The long-term taste signal still decides
 * which cards are in the deck; this only changes how soon they show up.
 */
export type SessionAction = { genres: readonly string[]; weight: number };

/** Only the most recent reactions describe the current mood. */
export const SESSION_WINDOW = 20;
/** The furthest a card can travel, in positions. */
const MAX_SHIFT = 6;
/** Damps a single swipe: one pass should nudge, not banish. */
const DAMPING = 3;

export function rerankTail(
  ids: string[],
  genresOf: (id: string) => readonly string[],
  actions: readonly SessionAction[],
  swiped: ReadonlySet<string>,
  keep = 3,
): string[] {
  const score = new Map<string, number>();
  for (const action of actions.slice(-SESSION_WINDOW)) {
    for (const genre of action.genres) {
      score.set(genre, (score.get(genre) ?? 0) + action.weight);
    }
  }
  if (score.size === 0) return ids;

  const affinity = (id: string) => {
    const genres = genresOf(id);
    if (genres.length === 0) return 0;
    const total = genres.reduce((sum, genre) => {
      const value = score.get(genre) ?? 0;
      return sum + value / (Math.abs(value) + DAMPING);
    }, 0);
    return total / genres.length;
  };

  // The cut is after the `keep`-th card that is still unswiped.
  let cut = 0;
  for (let visible = 0; cut < ids.length && visible < keep; cut++) {
    if (!swiped.has(ids[cut] as string)) visible++;
  }

  const tail = ids
    .slice(cut)
    .map((id, index) => ({ id, rank: index - MAX_SHIFT * affinity(id) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ id }) => id);
  return [...ids.slice(0, cut), ...tail];
}
