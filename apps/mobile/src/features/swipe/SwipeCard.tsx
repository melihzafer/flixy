import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Film, Sparkles } from 'lucide-react-native';
import {
  type Ref,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { View, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  type AnimatedStyle,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useDeckFilters } from '../../features/deck/filterStore';

import type { SwipeDirection, Title } from '@flixy/shared';

import { Text } from '../../components/Text';
import { toTitleDisplay } from '../../features/catalogue/display';
import { colors, fonts } from '../../theme/tokens';
import { gestureCommitHaptic, thresholdTick } from './haptics';

const HORIZONTAL_THRESHOLD_RATIO = 0.35;
// Down = "Seen" permanently hides the title, so it needs a deliberate pull: a
// farther drag, and a fling must also have travelled a minimum distance (a
// natural pull reflex must not fire it).
const VERTICAL_THRESHOLD = 170;
const VELOCITY_THRESHOLD = 1100;
const VERTICAL_VELOCITY_THRESHOLD = 1500;
const VERTICAL_FLING_MIN_DISTANCE = 60;
const SWIPE_OUT_DISTANCE_X = 600;
const SWIPE_OUT_DISTANCE_Y = 800;
/** Drag distance before the gesture hard-locks to one axis (no diagonals). */
const AXIS_LOCK_DISTANCE = 14;
const SPRING_BACK = { damping: 18, stiffness: 220 } as const;
/** If the host has not removed the card this long after the commit settled, it refused it. */
const COMMIT_SETTLE_GRACE_MS = 450;

/**
 * Imperative handle: lets the host's action buttons run the exact same fly-out
 * as a gesture swipe. Returns false when the card cannot take a swipe right
 * now (inactive card, or a fly-out already running) so the host can fall back
 * to committing directly.
 */
export type SwipeCardHandle = {
  swipe: (dir: SwipeDirection) => boolean;
};

export type SwipeCardProps = {
  /** React 19 ref-as-prop: exposes `swipe(dir)` for button-driven fly-outs. */
  ref?: Ref<SwipeCardHandle> | undefined;
  title: Title;
  cardWidth: number;
  cardHeight: number;
  /**
   * Return `false` (or reject) to refuse the swipe: the card springs back.
   * Hosts that return nothing are covered by a settle check, so a refused
   * commit can never leave an invisible card on top.
   */
  // biome-ignore lint/suspicious/noConfusingVoidType: hosts may return nothing, a boolean or a promise of either
  onCommit: (dir: SwipeDirection) => void | boolean | Promise<void | boolean>;
  onTap?: () => void;
  zIndex?: number;
  disabled?: boolean;
  /**
   * Enable upward swipes. The deck keeps up locked (Top Pick is button-only),
   * but watchlist triage maps swipe-up to Remove and needs the gesture.
   */
  allowUp?: boolean;
  /** Override the full-card overlay label per direction (triage semantics differ from the deck's). */
  overlayLabels?: Partial<Record<SwipeDirection, string>>;
  /** A short, user-facing explanation derived from the composer trace. */
  recommendationReason?: string | undefined;
};

/**
 * Stamp-style drag feedback: a light colour wash keeps the poster visible and
 * the label sits on a dark plate, so contrast holds at every drag distance.
 */
function OverlayStamp({
  animatedStyle,
  tint,
  accent,
  rotate,
  label,
}: {
  animatedStyle: AnimatedStyle<ViewStyle>;
  tint: string;
  accent: string;
  rotate: string;
  label: string;
}) {
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: tint,
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 100,
        },
        animatedStyle,
      ]}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{
          maxWidth: '88%',
          color: accent,
          fontFamily: fonts.display,
          fontSize: 34,
          letterSpacing: 2,
          textTransform: 'uppercase',
          transform: [{ rotate }],
          borderWidth: 4,
          borderColor: accent,
          backgroundColor: 'rgba(10,10,11,0.78)',
          paddingHorizontal: 20,
          paddingVertical: 10,
          borderRadius: 12,
          overflow: 'hidden',
        }}
      >
        {label}
      </Text>
    </Animated.View>
  );
}

function SwipeCardImpl({
  ref,
  title,
  cardWidth,
  cardHeight,
  onCommit,
  onTap,
  zIndex = 0,
  disabled = false,
  allowUp = false,
  overlayLabels,
  recommendationReason,
}: SwipeCardProps) {
  const { t } = useTranslation();
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const isCommitting = useSharedValue(false);
  // True once the drag has crossed the commit threshold (drives the haptic tick).
  const crossed = useSharedValue(false);
  // 0 = undecided, 1 = horizontal, 2 = vertical. Once a drag exceeds
  // AXIS_LOCK_DISTANCE it commits to a single axis for the rest of the
  // gesture so the card can never travel diagonally.
  const axis = useSharedValue(0);

  const blindDate = useDeckFilters((s) => s.blindDate);
  const [revealed, setRevealed] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const onTapRef = useRef(onTap);
  onTapRef.current = onTap;
  const titleIdRef = useRef(title.id);
  titleIdRef.current = title.id;
  const mountedRef = useRef(true);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset per-title state when the active card changes
  useEffect(() => {
    setRevealed(false);
    setPosterFailed(false);
    // A reused instance must never inherit the previous card's fly-out position.
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    tx.value = 0;
    ty.value = 0;
    isCommitting.value = false;
    crossed.value = false;
  }, [title.id]);

  const display = useMemo(() => toTitleDisplay(title), [title]);
  const isSeries = display.kind === 'tv';
  const typeLabel = isSeries ? t('detail.series', 'Series') : t('detail.movie', 'Movie');
  const seasonsLabel =
    isSeries && display.numberOfSeasons
      ? t('detail.seasons', '{{count}} seasons', { count: display.numberOfSeasons })
      : null;

  const horizontalThreshold = cardWidth * HORIZONTAL_THRESHOLD_RATIO;

  const restore = useCallback(() => {
    isCommitting.value = false;
    crossed.value = false;
    tx.value = withSpring(0, SPRING_BACK);
    ty.value = withSpring(0, SPRING_BACK);
  }, [isCommitting, crossed, tx, ty]);

  const commit = useCallback(
    async (dir: SwipeDirection) => {
      const committedTitleId = titleIdRef.current;
      let accepted = true;
      try {
        accepted = (await onCommitRef.current(dir)) !== false;
      } catch {
        accepted = false;
      }
      if (!mountedRef.current || titleIdRef.current !== committedTitleId) return;
      if (!accepted) {
        restore();
        return;
      }
      // The host removes an accepted card on its next render. Still showing the
      // same title shortly after means the commit was silently refused (in-flight
      // lock, session limit, failed write): bring the card back instead of
      // leaving an invisible card on top of an empty-looking deck.
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      settleTimerRef.current = setTimeout(() => {
        if (mountedRef.current && titleIdRef.current === committedTitleId) restore();
      }, COMMIT_SETTLE_GRACE_MS);
    },
    [restore],
  );

  const handleTap = useCallback(() => {
    if (blindDate && !revealed) {
      setRevealed(true);
    } else {
      onTapRef.current?.();
    }
  }, [blindDate, revealed]);

  const hasTap = !!onTap;

  const a11yActions = useMemo(() => {
    const actions = [
      { name: 'right', label: overlayLabels?.right ?? t('deck.a11y.save') },
      { name: 'left', label: overlayLabels?.left ?? t('deck.a11y.pass') },
      { name: 'down', label: overlayLabels?.down ?? t('deck.a11y.seen') },
      { name: 'up', label: overlayLabels?.up ?? t('deck.a11y.top') },
    ];
    if (hasTap) actions.push({ name: 'details', label: t('deck.a11y.info') });
    return actions;
  }, [overlayLabels, hasTap, t]);

  const onAccessibilityAction = useCallback(
    (e: { nativeEvent: { actionName: string } }) => {
      if (disabled || isCommitting.value) return;
      const name = e.nativeEvent.actionName;
      if (name === 'details' || name === 'activate') {
        handleTap();
      } else if (name === 'right' || name === 'left' || name === 'down' || name === 'up') {
        isCommitting.value = true;
        gestureCommitHaptic(name);
        void commit(name);
      }
    },
    [commit, disabled, handleTap, isCommitting],
  );

  // Button path: same fly-out + haptic as a gesture release, then commit.
  const swipeFromButton = useCallback(
    (dir: SwipeDirection): boolean => {
      if (disabled || isCommitting.value) return false;
      isCommitting.value = true;
      gestureCommitHaptic(dir);
      const tox =
        dir === 'right' ? SWIPE_OUT_DISTANCE_X : dir === 'left' ? -SWIPE_OUT_DISTANCE_X : 0;
      const toy = dir === 'down' ? SWIPE_OUT_DISTANCE_Y : dir === 'up' ? -SWIPE_OUT_DISTANCE_Y : 0;
      tx.value = withTiming(tox, { duration: 280 });
      ty.value = withTiming(toy, { duration: 280 }, (finished) => {
        if (finished) {
          runOnJS(commit)(dir);
        } else {
          isCommitting.value = false;
          tx.value = withSpring(0, SPRING_BACK);
          ty.value = withSpring(0, SPRING_BACK);
        }
      });
      return true;
    },
    [commit, disabled, isCommitting, tx, ty],
  );

  useImperativeHandle(ref, () => ({ swipe: swipeFromButton }), [swipeFromButton]);

  // Gestures are rebuilt only when their inputs change, not on every render.
  const composed = useMemo(() => {
    const pan = Gesture.Pan()
      .enabled(!disabled)
      .onStart(() => {
        axis.value = 0;
        crossed.value = false;
      })
      .onUpdate((e) => {
        if (axis.value === 0) {
          const absX = Math.abs(e.translationX);
          const absY = Math.abs(e.translationY);
          if (Math.max(absX, absY) >= AXIS_LOCK_DISTANCE) {
            axis.value = absX >= absY ? 1 : 2;
            // Ease the off-axis offset out instead of snapping it to 0 in one frame.
            if (axis.value === 1) ty.value = withTiming(0, { duration: 90 });
            else tx.value = withTiming(0, { duration: 90 });
          }
        }
        // Axis lock: once decided, only the dominant axis follows the finger so
        // the card can never drift diagonally. Upward travel is clamped unless
        // the screen opted in (triage's swipe-up-to-remove).
        if (axis.value === 1) {
          tx.value = e.translationX;
        } else if (axis.value === 2) {
          ty.value = allowUp ? e.translationY : Math.max(0, e.translationY);
        } else {
          tx.value = e.translationX;
          ty.value = allowUp ? e.translationY : Math.max(0, e.translationY);
        }

        // Light tick the moment the drag crosses the commit threshold.
        const pastH = axis.value !== 2 && Math.abs(tx.value) > horizontalThreshold;
        const pastV =
          axis.value !== 1 &&
          (ty.value > VERTICAL_THRESHOLD || (allowUp && ty.value < -VERTICAL_THRESHOLD));
        const past = pastH || pastV;
        if (past !== crossed.value) {
          crossed.value = past;
          if (past) runOnJS(thresholdTick)();
        }
      })
      .onEnd((e) => {
        if (isCommitting.value) {
          // A previous commit's fly-out is still running; snap back to rest so
          // a stray second flick can't double-commit the same card.
          tx.value = withSpring(0, SPRING_BACK);
          ty.value = withSpring(0, SPRING_BACK);
          return;
        }
        const lockedAxis = axis.value;
        axis.value = 0;
        crossed.value = false;
        const absX = Math.abs(e.translationX);
        const absY = Math.abs(e.translationY);
        const horizontalWins = lockedAxis === 1 || (lockedAxis === 0 && absX >= absY);

        let direction: SwipeDirection | null = null;
        if (horizontalWins) {
          if (e.translationX > horizontalThreshold || e.velocityX > VELOCITY_THRESHOLD) {
            direction = 'right';
          } else if (e.translationX < -horizontalThreshold || e.velocityX < -VELOCITY_THRESHOLD) {
            direction = 'left';
          }
        } else {
          const flingDown =
            e.velocityY > VERTICAL_VELOCITY_THRESHOLD &&
            e.translationY > VERTICAL_FLING_MIN_DISTANCE;
          const flingUp =
            e.velocityY < -VERTICAL_VELOCITY_THRESHOLD &&
            e.translationY < -VERTICAL_FLING_MIN_DISTANCE;
          if (e.translationY > VERTICAL_THRESHOLD || flingDown) {
            direction = 'down';
          } else if (allowUp && (e.translationY < -VERTICAL_THRESHOLD || flingUp)) {
            direction = 'up';
          }
        }

        if (direction) {
          isCommitting.value = true;
          // Confirmation at release, not 280ms later after the fly-out + write.
          runOnJS(gestureCommitHaptic)(direction);
          const tox =
            direction === 'right'
              ? SWIPE_OUT_DISTANCE_X
              : direction === 'left'
                ? -SWIPE_OUT_DISTANCE_X
                : 0;
          const toy =
            direction === 'down'
              ? SWIPE_OUT_DISTANCE_Y
              : direction === 'up'
                ? -SWIPE_OUT_DISTANCE_Y
                : 0;
          tx.value = withTiming(tox, { duration: 280 });
          ty.value = withTiming(toy, { duration: 280 }, (finished) => {
            if (finished) {
              runOnJS(commit)(direction);
            } else {
              // Fly-out was interrupted: never leave the card stuck off-screen.
              isCommitting.value = false;
              tx.value = withSpring(0, SPRING_BACK);
              ty.value = withSpring(0, SPRING_BACK);
            }
          });
        } else {
          tx.value = withSpring(0, SPRING_BACK);
          ty.value = withSpring(0, SPRING_BACK);
        }
      });

    const tap = Gesture.Tap()
      .maxDuration(250)
      .onEnd(() => {
        if (hasTap) runOnJS(handleTap)();
      });

    return Gesture.Exclusive(pan, tap);
  }, [
    disabled,
    allowUp,
    horizontalThreshold,
    commit,
    handleTap,
    hasTap,
    axis,
    crossed,
    isCommitting,
    tx,
    ty,
  ]);

  const cardStyle = useAnimatedStyle(() => {
    const rotate = interpolate(tx.value, [-cardWidth, 0, cardWidth], [-12, 0, 12]);
    return {
      transform: [{ translateX: tx.value }, { translateY: ty.value }, { rotate: `${rotate}deg` }],
    };
  }, [cardWidth]);

  const overlayWatchlist = useAnimatedStyle(
    () => ({
      opacity: interpolate(tx.value, [0, horizontalThreshold], [0, 1], 'clamp'),
    }),
    [horizontalThreshold],
  );
  const overlayPass = useAnimatedStyle(
    () => ({
      opacity: interpolate(tx.value, [-horizontalThreshold, 0], [1, 0], 'clamp'),
    }),
    [horizontalThreshold],
  );
  const overlaySeen = useAnimatedStyle(() => ({
    opacity: interpolate(ty.value, [0, VERTICAL_THRESHOLD], [0, 1], 'clamp'),
  }));
  const overlayUp = useAnimatedStyle(
    () => ({
      opacity: allowUp ? interpolate(ty.value, [-VERTICAL_THRESHOLD, 0], [1, 0], 'clamp') : 0,
    }),
    [allowUp],
  );

  const meta = [display.year, seasonsLabel ?? display.runtime, display.rating]
    .filter(Boolean)
    .join('  ·  ');

  const hidden = blindDate && !revealed;

  return (
    <GestureDetector gesture={composed}>
      <Animated.View
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${
          hidden ? t('deck.blindDateTitle', 'Mystery Pick') : display.title
        }. ${t('deck.a11y.swipeHint')}`}
        accessibilityActions={a11yActions}
        onAccessibilityAction={onAccessibilityAction}
        testID="swipe-card"
        style={[
          {
            position: 'absolute',
            width: cardWidth,
            height: cardHeight,
            borderRadius: 24,
            overflow: 'hidden',
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: 'rgba(255,77,28,0.18)',
            shadowColor: colors.accent,
            shadowOpacity: 0.18,
            shadowRadius: 24,
            shadowOffset: { width: 0, height: 14 },
            elevation: 10,
            zIndex,
          },
          cardStyle,
        ]}
      >
        <LinearGradient
          colors={display.gradient as unknown as readonly [string, string, string, string]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        />

        {display.posterUrl && !posterFailed ? (
          <>
            <Image
              source={{ uri: display.posterUrl }}
              contentFit="cover"
              transition={180}
              recyclingKey={title.id}
              onError={() => setPosterFailed(true)}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                opacity: 0.9,
              }}
            />
            {hidden && (
              <BlurView
                intensity={80}
                tint="dark"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  zIndex: 2,
                }}
              />
            )}
          </>
        ) : (
          // No poster (or it failed to load): calm placeholder artwork on the gradient.
          <View
            style={{
              pointerEvents: 'none',
              position: 'absolute',
              top: '22%',
              left: 0,
              right: 0,
              alignItems: 'center',
            }}
          >
            <Film size={64} color="rgba(245,245,240,0.22)" strokeWidth={1.4} />
          </View>
        )}

        <LinearGradient
          colors={[
            'rgba(10,10,11,0.01)',
            'rgba(10,10,11,0.1)',
            'rgba(10,10,11,0.68)',
            'rgba(10,10,11,0.98)',
          ]}
          locations={[0, 0.34, 0.66, 1]}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        />

        <View
          style={{
            pointerEvents: 'none',
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: '42%',
            backgroundColor: 'rgba(255,77,28,0.035)',
          }}
        />

        {recommendationReason && !blindDate ? (
          <View
            style={{
              position: 'absolute',
              top: 14,
              left: 14,
              maxWidth: '72%',
              minHeight: 30,
              paddingHorizontal: 9,
              borderRadius: 999,
              backgroundColor: 'rgba(10,10,11,0.58)',
              borderWidth: 1,
              borderColor: 'rgba(255,77,28,0.28)',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5,
              zIndex: 5,
            }}
          >
            <Sparkles size={12} color={colors.accent} strokeWidth={2.2} />
            <Text
              numberOfLines={1}
              style={{
                color: 'rgba(245,245,240,0.88)',
                fontFamily: fonts.bodySemi,
                fontSize: 11,
              }}
            >
              {recommendationReason}
            </Text>
          </View>
        ) : null}

        <View
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            padding: 21,
            gap: 5,
          }}
        >
          <Text
            style={{
              fontSize: 11,
              fontFamily: fonts.bodySemi,
              letterSpacing: 1,
              textTransform: 'uppercase',
              color: 'rgba(255,120,77,0.85)',
            }}
          >
            {hidden ? t('deck.blindDateHook', 'TAP TO REVEAL') : display.hook}
          </Text>

          <Text
            style={{
              color: colors.text,
              fontFamily: fonts.display,
              fontSize: 31,
              lineHeight: 32,
              letterSpacing: -0.7,
            }}
            numberOfLines={2}
          >
            {hidden ? t('deck.blindDateTitle', 'Mystery Pick') : display.title}
          </Text>

          <Text
            style={{
              fontSize: 12,
              color: 'rgba(245,245,240,0.72)',
              fontFamily: fonts.body,
              marginBottom: 5,
            }}
          >
            {meta}
          </Text>

          <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap' }}>
            <View
              style={{
                height: 24,
                paddingHorizontal: 8,
                borderRadius: 7,
                backgroundColor: 'rgba(255,77,28,0.16)',
                borderWidth: 1,
                borderColor: 'rgba(255,77,28,0.32)',
                justifyContent: 'center',
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontFamily: fonts.bodyBold,
                  letterSpacing: 0.3,
                  textTransform: 'uppercase',
                  color: 'rgba(255,150,120,0.95)',
                }}
              >
                {typeLabel}
              </Text>
            </View>
            {display.services.slice(0, 2).map((s) => (
              <View
                key={s}
                style={{
                  height: 24,
                  paddingHorizontal: 8,
                  borderRadius: 7,
                  backgroundColor: 'rgba(10,10,11,0.54)',
                  borderWidth: 1,
                  borderColor: 'rgba(255,77,28,0.18)',
                  justifyContent: 'center',
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontFamily: fonts.bodyBold,
                    letterSpacing: 0.3,
                    color: 'rgba(245,245,240,0.88)',
                  }}
                >
                  {s}
                </Text>
              </View>
            ))}
            {display.genres.slice(0, 1).map((g) => (
              <View
                key={g}
                style={{
                  height: 24,
                  paddingHorizontal: 8,
                  borderRadius: 5,
                  backgroundColor: 'rgba(10,10,11,0.45)',
                  borderWidth: 1,
                  borderColor: 'rgba(245,245,240,0.16)',
                  justifyContent: 'center',
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontFamily: fonts.bodyBold,
                    letterSpacing: 0.3,
                    color: 'rgba(245,245,240,0.75)',
                  }}
                >
                  {g}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* Stamp-style drag feedback (light tint + dark label plate; poster stays visible). */}
        <OverlayStamp
          animatedStyle={overlayWatchlist}
          tint="rgba(61,214,140,0.26)"
          accent={colors.right}
          rotate="-10deg"
          label={overlayLabels?.right ?? t('deck.actionSave')}
        />
        <OverlayStamp
          animatedStyle={overlayPass}
          tint="rgba(224,92,75,0.26)"
          accent={colors.left}
          rotate="10deg"
          label={overlayLabels?.left ?? t('deck.actionPass')}
        />
        <OverlayStamp
          animatedStyle={overlaySeen}
          tint="rgba(91,141,239,0.26)"
          accent={colors.down}
          rotate="-5deg"
          label={overlayLabels?.down ?? t('deck.actionSeen')}
        />
        {allowUp ? (
          <OverlayStamp
            animatedStyle={overlayUp}
            tint="rgba(224,92,75,0.26)"
            accent={colors.left}
            rotate="5deg"
            label={overlayLabels?.up ?? t('deck.actionTop')}
          />
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}

function sameOverlayLabels(a: SwipeCardProps['overlayLabels'], b: SwipeCardProps['overlayLabels']) {
  if (a === b) return true;
  return a?.right === b?.right && a?.left === b?.left && a?.down === b?.down && a?.up === b?.up;
}

/**
 * Cards stacked behind the top card (disabled) skip re-rendering when the deck
 * re-renders (countdown ticks, state churn). The interactive top card compares
 * handlers too, so it never acts on a stale closure.
 */
function areEqual(prev: SwipeCardProps, next: SwipeCardProps): boolean {
  if (
    prev.title !== next.title ||
    prev.cardWidth !== next.cardWidth ||
    prev.cardHeight !== next.cardHeight ||
    prev.zIndex !== next.zIndex ||
    prev.disabled !== next.disabled ||
    prev.allowUp !== next.allowUp ||
    prev.recommendationReason !== next.recommendationReason ||
    !sameOverlayLabels(prev.overlayLabels, next.overlayLabels)
  ) {
    return false;
  }
  if (next.disabled) return true;
  return prev.onCommit === next.onCommit && prev.onTap === next.onTap;
}

export const SwipeCard = memo(SwipeCardImpl, areEqual);
