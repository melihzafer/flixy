import type { SwipeDirection, TasteEventType } from '@flixy/shared';

/** Pure dwell-time rules (no react-native imports so they stay unit-testable). */
const QUICK_PASS_MS = 800;
const CONSIDERED_MS = 4000;
const QUICK_TRAILER_SKIP_MS = 2000;
/** Longer than this the user probably put the phone down: not a signal. */
const IDLE_MS = 60_000;

export function dwellSignal(
  direction: SwipeDirection,
  shownAt: number | null,
  now: number,
): TasteEventType | null {
  if (shownAt == null) return null;
  const dwell = now - shownAt;
  if (dwell >= IDLE_MS || direction === 'down') return null;
  if (direction === 'left') {
    if (dwell < QUICK_PASS_MS) return 'quick_pass';
    return dwell >= CONSIDERED_MS ? 'considered_pass' : null;
  }
  return dwell >= CONSIDERED_MS ? 'considered_save' : null;
}

export function isQuickTrailerSkip(playingSince: number | undefined, now: number): boolean {
  return playingSince != null && now - playingSince < QUICK_TRAILER_SKIP_MS;
}
