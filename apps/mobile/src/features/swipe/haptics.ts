import * as Haptics from 'expo-haptics';

import type { SwipeDirection } from '@flixy/shared';

/**
 * Swipe haptics. Kept in a tiny module (no store / supabase imports) so both
 * the gesture layer (SwipeCard) and the swipe mutation can use it.
 *
 * - The card fires a tick when the drag crosses the commit threshold and the
 *   confirmation impact the moment the card is released (not 280ms later,
 *   after the fly-out and the queue write).
 * - The mutation still plays the confirmation for button-driven swipes, but
 *   skips it when the gesture already did, so one swipe never buzzes twice.
 */

const GESTURE_DEDUPE_MS = 2000;
let lastGestureHapticAt = 0;

/** Haptics reject on unsupported platforms (web); never surface that. */
function safely(run: () => Promise<void>): void {
  try {
    void run().catch(() => {});
  } catch {
    // unsupported platform: no haptic
  }
}

function playConfirmation(dir: SwipeDirection): void {
  switch (dir) {
    case 'right':
    case 'up':
      safely(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
      return;
    case 'left':
    case 'down':
      safely(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
      return;
  }
}

/** Light tick when a drag crosses the commit threshold. */
export function thresholdTick(): void {
  safely(() => Haptics.selectionAsync());
}

/** Confirmation fired by the gesture at release; suppresses the later mutation haptic. */
export function gestureCommitHaptic(dir: SwipeDirection): void {
  lastGestureHapticAt = Date.now();
  playConfirmation(dir);
}

/** Confirmation for a recorded swipe; skipped when the gesture already played one. */
export function swipeRecordedHaptic(dir: SwipeDirection): void {
  if (Date.now() - lastGestureHapticAt < GESTURE_DEDUPE_MS) return;
  playConfirmation(dir);
}
