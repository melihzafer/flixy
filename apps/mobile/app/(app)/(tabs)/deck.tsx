import { router } from 'expo-router';
import type { TFunction } from 'i18next';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clapperboard,
  Eye,
  EyeOff,
  Heart,
  Info,
  Lock,
  RotateCcw,
  Settings2,
  Sparkles,
  Star,
  X,
} from 'lucide-react-native';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Easing, Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  type DeckCard,
  SWIPE_TASTE_WEIGHTS,
  type SwipeDirection,
  type SwipeEvent,
  type Title,
} from '@flixy/shared';

import { ActionButton } from '../../../src/components/ActionButton';
import { AppHeader } from '../../../src/components/AppHeader';
import { Button } from '../../../src/components/Button';
import { SaveNudge } from '../../../src/components/SaveNudge';
import { Screen } from '../../../src/components/Screen';
import { Text } from '../../../src/components/Text';
import { useSession } from '../../../src/features/auth/useSession';
import { FeedPulseBanner, type FeedPulseChoice } from '../../../src/features/deck/FeedPulseBanner';
import { FilterSheet } from '../../../src/features/deck/FilterSheet';
import { useDeckFilters } from '../../../src/features/deck/filterStore';
import { type DeckDiagnostics, useDeck } from '../../../src/features/deck/hooks';
import { filterRemainingCards } from '../../../src/features/deck/queueFilter';
import { type SessionAction, rerankTail } from '../../../src/features/deck/sessionAffinity';
import {
  useRequireEntitlement,
  useStartDiscoverySession,
} from '../../../src/features/entitlements/hooks';
import type { DiscoverySessionResult } from '../../../src/features/entitlements/types';
import { useUserPreferences } from '../../../src/features/onboarding/hooks';
import { SwipeCard, type SwipeCardHandle } from '../../../src/features/swipe/SwipeCard';
import {
  useFlushOnReconnect,
  useNetworkOnline,
  useRecordSwipe,
  useSwipeQueueBoot,
  useSwipeStats,
  useUndoSwipe,
} from '../../../src/features/swipe/hooks';
import { SeenReactionBar, type SeenTarget } from '../../../src/features/taste/SeenReactionBar';
import { dwellSignal } from '../../../src/features/taste/dwell';
import { useRecordTasteEvent } from '../../../src/features/taste/hooks';
import { events } from '../../../src/features/telemetry/events';
import { localDb } from '../../../src/lib/localDb';
import { ANON_UPGRADE_THRESHOLD, useAnonSwipeStore } from '../../../src/stores/anonSwipe';
import { colors, fonts } from '../../../src/theme/tokens';

export default function DeckScreen() {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Web/PWA: Screen caps its content at 720px, so size the card from the capped width.
  const contentWidth = Math.min(width, 720);
  const cardWidth = contentWidth - 36; // 18px margin each side
  const isCompactWidth = width < 380;
  const cardHeight = Math.min(height * (isCompactWidth ? 0.54 : 0.58), 540);
  const deckActionSize = isCompactWidth ? 46 : 50;
  const deckSaveSize = isCompactWidth ? 54 : 58;
  const deckActionGap = isCompactWidth ? 8 : 12;
  const actionBarPadding = isCompactWidth ? 16 : 20;
  // Labelled ActionButton wrappers are at least 52px wide; drop the labels on
  // very narrow screens instead of letting the row overflow.
  const labelledRowWidth =
    4 * Math.max(deckActionSize, 52) +
    Math.max(deckSaveSize, 52) +
    4 * deckActionGap +
    2 * actionBarPadding;
  const showActionLabels = labelledRowWidth <= contentWidth;
  const activeMood = useDeckFilters((s) => s.mood);
  const vibes = useDeckFilters((s) => s.vibes);
  const country = useDeckFilters((s) => s.country);
  const forYou = useDeckFilters((s) => s.forYou);
  const kinds = useDeckFilters((s) => s.kinds);
  const minYear = useDeckFilters((s) => s.minYear);
  const maxYear = useDeckFilters((s) => s.maxYear);
  const resetFilters = useDeckFilters((s) => s.reset);
  const blindDate = useDeckFilters((s) => s.blindDate);
  const toggleBlindDate = useDeckFilters((s) => s.toggleBlindDate);
  const serviceIds = useDeckFilters((s) => s.serviceIds);
  const genreFilter = useDeckFilters((s) => s.genres);
  const excludedGenres = useDeckFilters((s) => s.excludedGenres);
  const languageFilter = useDeckFilters((s) => s.languages);
  const excludedLanguages = useDeckFilters((s) => s.excludedLanguages);
  const minRuntime = useDeckFilters((s) => s.minRuntime);
  const maxRuntime = useDeckFilters((s) => s.maxRuntime);
  // Number of narrowing filters currently applied (badge on the filter button).
  const activeFilterCount =
    (activeMood ? 1 : 0) +
    (vibes?.length ? 1 : 0) +
    (country ? 1 : 0) +
    (kinds.length < 2 ? 1 : 0) +
    (minYear != null || maxYear != null ? 1 : 0) +
    (serviceIds?.length ? 1 : 0) +
    (genreFilter?.length ? 1 : 0) +
    (excludedGenres?.length ? 1 : 0) +
    (languageFilter?.length ? 1 : 0) +
    (excludedLanguages?.length ? 1 : 0) +
    (minRuntime != null || maxRuntime != null ? 1 : 0);
  const extraFilter = useMemo(
    () => ({
      kinds,
      minYear: minYear ?? undefined,
      maxYear: maxYear ?? undefined,
    }),
    [kinds, minYear, maxYear],
  );

  const {
    deck,
    diagnostics,
    filterKey,
    excludeIds,
    hardExcludedIds,
    isLoading,
    isError,
    error,
    boostVariety,
    refetch,
  } = useDeck({
    mood: activeMood,
    vibes,
    country,
    forYou,
    extraFilter,
  });
  const { data: prefs } = useUserPreferences();
  const recordSwipe = useRecordSwipe();
  const recordTasteEvent = useRecordTasteEvent();
  const undoSwipe = useUndoSwipe();
  const stats = useSwipeStats();
  const startDiscoverySession = useStartDiscoverySession();
  const blindDateGate = useRequireEntitlement('blind_date');
  const advancedFiltersGate = useRequireEntitlement('advanced_filters');
  const [discoverySession, setDiscoverySession] = useState<DiscoverySessionResult | null>(null);
  const [sessionSwipeCount, setSessionSwipeCount] = useState(0);
  const [pulseVisible, setPulseVisible] = useState(false);
  const pulseSwipeCountRef = useRef(0);
  const lastPulseBlockRef = useRef(0);
  const lastPulseCardRef = useRef<Title | null>(null);
  const sessionKeyRef = useRef<string | null>(null);
  const discoveryRequestRef = useRef(0);
  const swipeInFlightRef = useRef(false);
  const undoInFlightRef = useRef<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const isOnline = useNetworkOnline();

  useSwipeQueueBoot();
  useFlushOnReconnect(isOnline);

  // Discovery session identity = MODE only (DECK-09/10). Filter changes just
  // re-compose cards inside the active session; they must not burn a daily
  // session. Toggling blind date is a real mode change, so it starts (or
  // restores) the matching session. Sessions are cached per mode so flipping
  // back and forth within the day does not spend a new one each time.
  const sessionMode = blindDate ? 'blind_date' : 'main_deck';
  const sessionCacheRef = useRef<Map<string, { session: DiscoverySessionResult; count: number }>>(
    new Map(),
  );
  const liveSessionRef = useRef<{ session: DiscoverySessionResult | null; count: number }>({
    session: null,
    count: 0,
  });
  liveSessionRef.current = { session: discoverySession, count: sessionSwipeCount };

  useEffect(() => {
    if (sessionKeyRef.current === sessionMode) return;
    const prevMode = sessionKeyRef.current;
    const live = liveSessionRef.current;
    if (prevMode && live.session) {
      sessionCacheRef.current.set(prevMode, { session: live.session, count: live.count });
    }
    sessionKeyRef.current = sessionMode;
    // Undo must never reach across sessions: the last event belongs to the old mode.
    lastEventRef.current = null;
    setCanUndo(false);
    const cached = sessionCacheRef.current.get(sessionMode);
    const stillValid =
      cached?.session.allowed &&
      (!cached.session.period_end || new Date(cached.session.period_end).getTime() > Date.now()) &&
      (cached.session.cards_limit == null || cached.count < cached.session.cards_limit);
    const requestId = ++discoveryRequestRef.current;
    if (cached && stillValid) {
      setDiscoverySession(cached.session);
      setSessionSwipeCount(cached.count);
      return;
    }
    setDiscoverySession(null);
    setSessionSwipeCount(0);
    void startDiscoverySession
      .mutateAsync({ mode: sessionMode, requestedCards: 12 })
      .then((result) => {
        if (requestId !== discoveryRequestRef.current || sessionKeyRef.current !== sessionMode) {
          return;
        }
        setDiscoverySession(result);
      })
      .catch(() => {
        if (requestId === discoveryRequestRef.current) sessionKeyRef.current = null;
      });
  }, [sessionMode, startDiscoverySession.mutateAsync]);

  // Track swiped titles by id (in commit order) so background reorders/refetches
  // of the underlying `cards` array can't snap a different card under the user.
  const [swipedIds, setSwipedIds] = useState<string[]>([]);
  const swipedSet = useMemo(() => new Set(swipedIds), [swipedIds]);
  // Every title swiped this session, including later-undone ones. Exclusion
  // filtering skips touched titles so Undo restores the card immediately even
  // while the exclusion set still (stale) contains it.
  const touchedIdsRef = useRef<Set<string>>(new Set());
  // Bumped whenever touchedIdsRef shrinks so the `remaining` memo re-evaluates
  // (the ref itself is invisible to React).
  const [touchedVersion, setTouchedVersion] = useState(0);
  // Handle of the interactive top card: lets the action buttons run its fly-out.
  const topCardRef = useRef<SwipeCardHandle>(null);
  const position = swipedIds.length;
  const lastEventRef = useRef<SwipeEvent | null>(null);
  // Undo is single-level: only offered while there is a recorded event to undo.
  const [canUndo, setCanUndo] = useState(false);
  const nudgeFired = useRef(false);
  const [showNudge, setShowNudge] = useState(false);
  const nudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Positive swipes (save/top) this session: what the save nudge may claim as "saved".
  const [savedCount, setSavedCount] = useState(0);
  const [swipeError, setSwipeError] = useState(false);
  // Bumped when a gesture swipe fails to save: remounts the stack so the card that
  // already flew off-screen snaps back instead of leaving an invisible top card.
  const [stackEpoch, setStackEpoch] = useState(0);
  const [undoInfo, setUndoInfo] = useState<{
    title: string;
    dir: SwipeDirection;
    hidden?: boolean;
  } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [seenTarget, setSeenTarget] = useState<SeenTarget | null>(null);
  // Title id the next left swipe should record as "Not interested".
  const notInterestedRef = useRef<string | null>(null);
  const sessionActionsRef = useRef<(SessionAction & { id: string })[]>([]);
  const dismissSeenTarget = useCallback(() => setSeenTarget(null), []);
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  useEffect(
    () => () => {
      if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
    },
    [],
  );
  // Undo chip is a short-lived affordance; each new swipe (undoInfo) restarts the timer.
  // biome-ignore lint/correctness/useExhaustiveDependencies: undoInfo restarts the timer
  useEffect(() => {
    if (!canUndo) return;
    const timer = setTimeout(() => setCanUndo(false), 8000);
    return () => clearTimeout(timer);
  }, [canUndo, undoInfo]);
  useEffect(() => {
    if (!swipeError) return;
    const timer = setTimeout(() => setSwipeError(false), 4000);
    return () => clearTimeout(timer);
  }, [swipeError]);
  const { data: authState } = useSession();
  const isPreviewUser = !authState?.user || authState.isAnonymous;
  const bumpAnonSwipe = useAnonSwipeStore((s) => s.bumpSwipe);
  const shouldPromptAnonUpgrade = useAnonSwipeStore((s) => s.shouldPromptUpgrade);
  const dismissAnonPrompt = useAnonSwipeStore((s) => s.dismissPrompt);

  const cards: DeckCard[] = deck?.cards ?? [];
  // Display queue: append-only within a filter context. The composed deck is
  // re-sorted whenever an async input lands (taste signal, exclusions, remote
  // recommendations, page refills, background refetches), and a recomposition
  // can drop a title out of the top-N slice entirely. If the queue mirrored
  // the latest compose, the card the user is looking at could vanish and be
  // replaced by a different movie 1–2s after first paint. Instead: ids keep
  // their queued order forever, cards that fall out of later compositions stay
  // renderable via the accumulated byId cache, and the whole queue is rebuilt
  // only when the user actually changes filters (filterKey) or the deck runs
  // out.
  const [cardQueue, setCardQueue] = useState<{
    key: string;
    ids: string[];
    byId: Map<string, DeckCard>;
  }>({ key: filterKey, ids: [], byId: new Map() });
  useEffect(() => {
    setCardQueue((prev) => {
      const sameKey = prev.key === filterKey;
      if (cards.length === 0) {
        if (sameKey && prev.ids.length === 0) return prev;
        return { key: filterKey, ids: [], byId: new Map() };
      }

      const base = sameKey ? prev.ids.filter((id) => !hardExcludedIds.has(id)) : [];
      const byId = sameKey ? new Map(prev.byId) : new Map<string, DeckCard>();
      for (const id of hardExcludedIds) byId.delete(id);
      for (const card of cards) {
        byId.set(card.title.id, card);
      }
      const queued = new Set(base);
      const appended = cards
        .map((card) => card.title.id)
        .filter((id) => {
          if (queued.has(id)) return false;
          queued.add(id);
          return true;
        });
      const next = [...base, ...appended];
      const unchanged =
        sameKey &&
        sameStringArray(prev.ids, next) &&
        cards.every((card) => prev.byId.get(card.title.id) === card);
      return unchanged ? prev : { key: filterKey, ids: next, byId };
    });
  }, [cards, filterKey, hardExcludedIds]);

  const cardQueueIds = cardQueue.ids;
  const queuedCards = useMemo(
    () =>
      cardQueueIds.map((id) => cardQueue.byId.get(id)).filter((card): card is DeckCard => !!card),
    [cardQueue.byId, cardQueueIds],
  );
  // Beyond session swipes, also honor the LIVE exclusion set: a queued card
  // can become excluded mid-session (saved to the watchlist from search or
  // title detail) and must stop being dealt. `swipedSet` is in the deps, so
  // this recomputes on every commit/undo even though touchedIdsRef mutates
  // silently.
  // biome-ignore lint/correctness/useExhaustiveDependencies: touchedVersion re-runs the memo after touchedIdsRef shrinks
  const remaining = useMemo(
    () => filterRemainingCards(queuedCards, swipedSet, excludeIds, touchedIdsRef.current),
    [queuedCards, swipedSet, excludeIds, touchedVersion],
  );
  // An undone title only bypasses the exclusion set until the exclusions
  // refetch settles. Once `excludeIds` no longer lists it, drop it from the
  // touched set so a title saved elsewhere afterwards (e.g. watchlist from
  // Search) is excluded again instead of being dealt for the whole session.
  useEffect(() => {
    // A swipe in flight has touched its id before the write lands: leave it alone.
    if (swipeInFlightRef.current) return;
    let changed = false;
    for (const id of Array.from(touchedIdsRef.current)) {
      if (!swipedSet.has(id) && !excludeIds.has(id)) {
        touchedIdsRef.current.delete(id);
        changed = true;
      }
    }
    if (changed) setTouchedVersion((n) => n + 1);
  }, [excludeIds, swipedSet]);
  const sessionCardLimit =
    discoverySession?.allowed && discoverySession.cards_limit != null
      ? discoverySession.cards_limit
      : Number.POSITIVE_INFINITY;
  const sessionRemaining = Math.max(0, sessionCardLimit - sessionSwipeCount);
  const visible = useMemo(
    () => remaining.slice(0, Math.min(3, sessionRemaining)),
    [remaining, sessionRemaining],
  );
  // Cards have arrived from the query but the local display queue (built in an
  // effect) hasn't synced yet. Without this guard the empty state flashes for a
  // frame before the cards mount — the "no cards then cards" glitch.
  const isHydratingQueue = cards.length > 0 && cardQueueIds.length === 0;

  // Impression log: whichever card is dealt to the TOP of the stack counts as
  // "seen". The exclusion builder folds recent impressions into shownLast7d,
  // so unswiped cards from this session get cooldown-demoted on the next app
  // open instead of leading the deck again (the "same deck every time I open
  // the app" complaint). Fire-and-forget; never blocks the swipe loop.
  // Guarded on the card actually being on screen: while the session-complete
  // or loading views cover the stack, the top of `remaining` was never seen.
  const isCardOnScreen =
    !isLoading && !isHydratingQueue && discoverySession?.allowed === true && sessionRemaining > 0;
  const topCardId = isCardOnScreen ? (remaining[0]?.title.id ?? null) : null;
  const impressionUserId = authState?.user?.id ?? null;
  // When the current top card appeared, for dwell-time signals.
  const cardShownAtRef = useRef<number | null>(null);
  useEffect(() => {
    cardShownAtRef.current = topCardId ? Date.now() : null;
  }, [topCardId]);
  useEffect(() => {
    if (!topCardId || !impressionUserId) return;
    void localDb.recordImpression(impressionUserId, topCardId).catch(() => undefined);
  }, [topCardId, impressionUserId]);

  const recommendationReason = useCallback(
    (card: DeckCard) => {
      if (blindDate) return undefined;
      if (
        card.trace.reason?.kind === 'because_loved' ||
        card.trace.reason?.kind === 'cooccurrence'
      ) {
        if (card.trace.reason.seedTitle) {
          return t('deck.reason.becauseLoved', 'Because you loved {{title}}', {
            title: card.trace.reason.seedTitle,
          });
        }
        return t('deck.reason.similarPick', 'Picked from your favorites');
      }
      const factor = card.trace.positiveFactors.find(({ factor }) => factor !== 'stable_jitter');
      switch (factor?.factor) {
        case 'availability':
          return t('deck.whyAvailable', 'On your streaming services');
        case 'freshness':
          return t('deck.whyFresh', 'Fresh release');
        case 'vibe':
          return t('deck.whyVibe', 'Fits your vibe');
        case 'country':
          return t('deck.whyCountry', 'From a favorite market');
        case 'popularity':
          return card.trace.source === 'trending'
            ? t('deck.whyTrending', 'Trending now')
            : t('deck.whyPopular', 'Popular with viewers');
        case 'for_you':
        case 'personalization':
          return t('deck.whyTaste', 'Matches your taste');
        default:
          switch (card.trace.source) {
            case 'fresh':
              return t('deck.whyFresh', 'Fresh release');
            case 'trending':
              return t('deck.whyTrending', 'Trending now');
            case 'exploration':
              return t('deck.whyWildcard', 'A wildcard for you');
            default:
              return undefined;
          }
      }
    },
    [blindDate, t],
  );

  const handleCommit = useCallback(
    async (dir: SwipeDirection) => {
      // Re-entrancy lock: rapid double taps on the action buttons or a second
      // flick while the card is still animating out would otherwise commit the
      // same card twice — duplicate swipe events, double session-quota burn,
      // and contradictory directions (pass + like) on one title.
      if (swipeInFlightRef.current) return;
      const card = remaining[0];
      if (!card || sessionRemaining <= 0 || !discoverySession?.allowed) return;
      swipeInFlightRef.current = true;
      try {
        const swipeIndex = swipedIds.length;
        const hadTouched = touchedIdsRef.current.has(card.title.id);
        touchedIdsRef.current.add(card.title.id);
        setSwipeError(false);
        setSeenTarget(null);
        const hidden = dir === 'left' && notInterestedRef.current === card.title.id;
        notInterestedRef.current = null;
        // Signed-out preview browsing has nothing to persist: just advance.
        if (!authState?.user) {
          lastEventRef.current = null;
          setCanUndo(false);
        } else {
          try {
            const ev = await recordSwipe.mutateAsync({
              titleId: card.title.id,
              direction: dir,
              deckPosition: swipeIndex,
              titleSnapshot: {
                genres: card.title.genres,
                language: card.title.language,
                kind: card.title.kind,
              },
              discoverySessionId: discoverySession.offline ? null : discoverySession.session_id,
            });
            lastEventRef.current = ev;
            const signal = hidden
              ? 'not_interested'
              : dwellSignal(dir, cardShownAtRef.current, Date.now());
            if (signal) void recordTasteEvent(signal, card.title);
            setUndoInfo({ title: card.title.title, dir, hidden });
            setCanUndo(true);
            if (dir === 'down') {
              setSeenTarget({
                titleId: card.title.id,
                title: card.title.title,
                crowdRating: card.title.imdbRating,
              });
            }
          } catch {
            // The swipe was NOT stored: keep the card, don't burn quota, tell the
            // user, and never leave a stale previous event undoable.
            lastEventRef.current = null;
            setCanUndo(false);
            if (!hadTouched) {
              touchedIdsRef.current.delete(card.title.id);
              setTouchedVersion((n) => n + 1);
            }
            setSwipeError(true);
            setStackEpoch((n) => n + 1);
            return;
          }
        }
        const nextPos = swipeIndex + 1;
        // React within this session: reorder only the cards not on screen yet.
        sessionActionsRef.current.push({
          id: card.title.id,
          genres: card.title.genres,
          weight: hidden ? -4 : (SWIPE_TASTE_WEIGHTS[dir] ?? 0),
        });
        const swipedNow = new Set([...swipedIds, card.title.id]);
        setCardQueue((prev) => ({
          ...prev,
          ids: rerankTail(
            prev.ids,
            (id) => prev.byId.get(id)?.title.genres ?? [],
            sessionActionsRef.current,
            swipedNow,
          ),
        }));
        setSwipedIds((prev) => [...prev, card.title.id]);
        setSessionSwipeCount((count) => count + 1);
        pulseSwipeCountRef.current += 1;
        lastPulseCardRef.current = card.title;
        const pulseBlock = Math.floor(pulseSwipeCountRef.current / 40);
        if (pulseBlock > lastPulseBlockRef.current && dir !== 'down') {
          lastPulseBlockRef.current = pulseBlock;
          setPulseVisible(true);
        }
        if (dir === 'right' || dir === 'up') setSavedCount((count) => count + 1);

        if (isPreviewUser && !nudgeFired.current) {
          if (authState?.isAnonymous) {
            bumpAnonSwipe();
          }
          const shouldPrompt =
            authState?.isAnonymous && shouldPromptAnonUpgrade()
              ? true
              : !authState?.user && nextPos >= ANON_UPGRADE_THRESHOLD;
          if (shouldPrompt) {
            nudgeFired.current = true;
            if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
            nudgeTimerRef.current = setTimeout(() => {
              nudgeTimerRef.current = null;
              events.anonymousUpgradeShown({ surface: 'deck', swipeCount: nextPos });
              setShowNudge(true);
            }, 400);
          }
        }
      } finally {
        swipeInFlightRef.current = false;
      }
    },
    [
      authState,
      bumpAnonSwipe,
      isPreviewUser,
      recordSwipe,
      recordTasteEvent,
      remaining,
      discoverySession,
      sessionRemaining,
      shouldPromptAnonUpgrade,
      swipedIds,
    ],
  );

  // Action buttons: animate the top card out like a gesture would, and let the
  // card commit when the fly-out lands. Falls back to an instant commit when
  // there is no card handle.
  const handleButtonSwipe = useCallback(
    (dir: SwipeDirection) => {
      if (swipeInFlightRef.current) return;
      if (!remaining[0] || sessionRemaining <= 0 || !discoverySession?.allowed) return;
      // A mounted top card owns the swipe: when it refuses (fly-out already
      // running) the press is dropped, never turned into a second commit with a
      // different direction. Only commit directly when there is no card handle.
      const handle = topCardRef.current;
      if (handle) {
        handle.swipe(dir);
        return;
      }
      void handleCommit(dir);
    },
    [discoverySession?.allowed, handleCommit, remaining, sessionRemaining],
  );

  const handleUndo = useCallback(async () => {
    const last = lastEventRef.current;
    if (!last || swipedIds.length === 0) return;
    if (undoInFlightRef.current === last.eventId) return;
    undoInFlightRef.current = last.eventId;
    try {
      await undoSwipe.mutateAsync(last);
      // A newer swipe may have completed while the remote/local undo settled.
      // Never remove that newer card or decrement its session quota.
      if (lastEventRef.current?.eventId !== last.eventId) return;
      lastEventRef.current = null;
      setCanUndo(false);
      setSeenTarget(null);
      sessionActionsRef.current = sessionActionsRef.current.filter(
        (action) => action.id !== last.titleId,
      );
      setSwipedIds((prev) => prev.slice(0, -1));
      setSessionSwipeCount((count) => Math.max(0, count - 1));
      if (last.direction === 'right' || last.direction === 'up') {
        setSavedCount((count) => Math.max(0, count - 1));
      }
    } finally {
      if (undoInFlightRef.current === last.eventId) undoInFlightRef.current = null;
    }
  }, [swipedIds.length, undoSwipe]);

  const pillShown = forYou || !!activeMood;
  const moodLabel = activeMood ? t(`filters.moods.${activeMood}`, activeMood) : '';
  const syncingStatus = t('deck.syncingCount', {
    count: stats.queued,
    defaultValue_one: 'Syncing {{count}} swipe…',
    defaultValue_other: 'Syncing {{count}} swipes…',
  });
  const headerStatus = !isOnline
    ? t('deck.offlineStatus', 'Offline · swipes are saved on this device')
    : stats.queued > 0
      ? syncingStatus
      : stats.lastError
        ? t('deck.syncIssue', 'Saved offline. Retrying sync…')
        : diagnostics?.isRelaxed
          ? t('deck.relaxedStatus', 'Broadened filters for more picks')
          : diagnostics?.isFallback
            ? t('deck.degradedStatus', 'Limited offline picks')
            : pillShown
              ? undefined
              : t('deck.readyStatus', '{{count}} picks ready', { count: remaining.length });

  // The header + filter bar stay mounted while the deck (re)loads after a filter
  // change; only the card area swaps to a skeleton.
  const deckHeader = (
    <AppHeader
      title="Flixy"
      status={isLoading || isHydratingQueue ? undefined : headerStatus}
      right={
        <>
          {forYou && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('deck.editForYouFilter', 'For You mode is active')}
              accessibilityState={{ selected: true }}
              onPress={() => setShowFilters(true)}
              style={{
                backgroundColor: 'rgba(255,77,28,0.15)',
                borderWidth: 1,
                borderColor: 'rgba(255,77,28,0.3)',
                paddingHorizontal: 10,
                minHeight: 44,
                borderRadius: 20,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <Sparkles size={11} color={colors.accent} strokeWidth={2.4} />
              <Text style={{ fontSize: 11, fontFamily: fonts.bodySemi, color: colors.accent }}>
                {t('filters.forYouLabel', 'For You')}
              </Text>
            </Pressable>
          )}
          {!forYou && activeMood && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('deck.editMoodFilter', 'Edit active mood filter: {{mood}}', {
                mood: moodLabel,
              })}
              accessibilityState={{ selected: true }}
              onPress={() => setShowFilters(true)}
              style={{
                backgroundColor: 'rgba(255,77,28,0.15)',
                borderWidth: 1,
                borderColor: 'rgba(255,77,28,0.3)',
                paddingHorizontal: 10,
                minHeight: 44,
                borderRadius: 20,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <Text style={{ fontSize: 11, fontFamily: fonts.bodySemi, color: colors.accent }}>
                {moodLabel}
              </Text>
              <X size={12} color={colors.accent} strokeWidth={2.4} />
            </Pressable>
          )}
          <Pressable
            onPress={() => {
              if (blindDateGate.allowed) {
                toggleBlindDate();
                return;
              }
              events.premiumFeatureBlocked('blind_date');
              router.push({ pathname: '/(app)/paywall', params: { surface: 'blind_date' } });
            }}
            testID="deck-blind-date-button"
            accessibilityRole="button"
            accessibilityLabel={t('deck.toggleBlindDate', 'Toggle blind date mode')}
            accessibilityHint={
              blindDateGate.allowed ? undefined : t('deck.premiumHint', 'Premium feature')
            }
            accessibilityState={{ selected: blindDate }}
            style={{
              width: 44,
              height: 44,
              borderRadius: 18,
              backgroundColor: blindDate ? 'rgba(255,77,28,0.15)' : 'rgba(255,255,255,0.06)',
              borderWidth: 1,
              borderColor: blindDate ? 'rgba(255,77,28,0.3)' : 'rgba(255,255,255,0.09)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {blindDate ? (
              <EyeOff size={17} color={colors.accent} strokeWidth={2.1} />
            ) : (
              <Eye size={17} color="rgba(245,245,240,0.7)" strokeWidth={2.1} />
            )}
            {blindDateGate.allowed ? null : (
              <View
                style={{
                  position: 'absolute',
                  right: 2,
                  bottom: 2,
                  width: 14,
                  height: 14,
                  borderRadius: 7,
                  backgroundColor: colors.surface3,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Lock size={8} color={colors.accent} strokeWidth={2.6} />
              </View>
            )}
          </Pressable>

          <Pressable
            onPress={() => router.push('/(app)/trailers')}
            testID="deck-trailers-button"
            accessibilityRole="button"
            accessibilityLabel={t('deck.openTrailers', 'Open trailers')}
            style={{
              width: 44,
              height: 44,
              borderRadius: 18,
              backgroundColor: 'rgba(255,255,255,0.06)',
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.09)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Clapperboard size={17} color="rgba(245,245,240,0.7)" strokeWidth={2.1} />
          </Pressable>

          <Pressable
            onPress={() => setShowFilters(true)}
            testID="deck-filter-button"
            accessibilityRole="button"
            accessibilityLabel={
              activeFilterCount > 0
                ? t('deck.openFiltersActive', 'Open filters, {{count}} active', {
                    count: activeFilterCount,
                  })
                : t('deck.openFilters', 'Open filters')
            }
            style={{
              width: 44,
              height: 44,
              borderRadius: 18,
              backgroundColor:
                activeFilterCount > 0 ? 'rgba(255,77,28,0.15)' : 'rgba(255,255,255,0.06)',
              borderWidth: 1,
              borderColor: activeFilterCount > 0 ? 'rgba(255,77,28,0.3)' : 'rgba(255,255,255,0.09)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Settings2
              size={17}
              color={activeFilterCount > 0 ? colors.accent : 'rgba(245,245,240,0.7)'}
              strokeWidth={2.1}
            />
            {activeFilterCount > 0 ? (
              <View
                style={{
                  position: 'absolute',
                  top: -4,
                  right: -4,
                  minWidth: 16,
                  height: 16,
                  paddingHorizontal: 4,
                  borderRadius: 8,
                  backgroundColor: colors.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 10, fontFamily: fonts.bodyBold, color: colors.onAccent }}>
                  {activeFilterCount}
                </Text>
              </View>
            ) : null}
          </Pressable>
        </>
      }
    />
  );

  const filterSheet = (
    <FilterSheet
      visible={showFilters}
      onClose={() => setShowFilters(false)}
      advancedAllowed={advancedFiltersGate.allowed}
      onAdvancedBlocked={() => {
        events.premiumFeatureBlocked('advanced_filters');
        setShowFilters(false);
        router.push({ pathname: '/(app)/paywall', params: { surface: 'advanced_filters' } });
      }}
    />
  );

  const retrySession = () => {
    sessionKeyRef.current = null;
    startDiscoverySession.reset();
    const retryId = ++discoveryRequestRef.current;
    void startDiscoverySession
      .mutateAsync({
        mode: sessionMode,
        requestedCards: 12,
      })
      .then((result) => {
        // Mode toggled while retrying: drop the stale result.
        if (retryId !== discoveryRequestRef.current) return;
        sessionKeyRef.current = sessionMode;
        setSessionSwipeCount(0);
        setDiscoverySession(result);
      })
      .catch(() => undefined);
  };

  if (
    isLoading ||
    isHydratingQueue ||
    startDiscoverySession.isPending ||
    (!discoverySession && !startDiscoverySession.isError)
  ) {
    return (
      <Screen scroll={false}>
        {deckHeader}
        <DeckLoadingState
          title={t('deck.loadingTitle', "Finding tonight's picks")}
          hint={t('deck.loadingHint', 'Composing your deck…')}
          slowHint={t('deck.loadingSlow', 'This is taking longer than usual.')}
          retryLabel={t('common.retry')}
          onRetry={() => {
            if (!discoverySession && !startDiscoverySession.isPending) {
              retrySession();
              return;
            }
            void refetch();
          }}
        />
        {filterSheet}
      </Screen>
    );
  }

  if (startDiscoverySession.isError || !discoverySession) {
    return (
      <Screen scroll={false}>
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            padding: 28,
            gap: 14,
          }}
        >
          <AlertTriangle size={30} color={colors.left} />
          <Text
            style={{
              color: colors.text,
              fontFamily: fonts.display,
              fontSize: 28,
              textAlign: 'center',
            }}
          >
            {t('deck.sessionError.title', 'Your reel could not start.')}
          </Text>
          <Text
            style={{
              color: colors.textMuted,
              fontFamily: fonts.body,
              textAlign: 'center',
              lineHeight: 20,
            }}
          >
            {t(
              'deck.sessionError.body',
              'Check your connection, then try opening a fresh discovery session.',
            )}
          </Text>
          <Button
            label={t('common.retry')}
            fullWidth={false}
            loading={startDiscoverySession.isPending}
            onPress={retrySession}
          />
        </View>
      </Screen>
    );
  }

  if (isError) {
    const detailMessage = error instanceof Error ? error.message : null;
    const friendlyMessage = isOnline
      ? t('deck.error.loadFailed', "We couldn't load your picks. Please try again in a moment.")
      : t('deck.error.offline', 'You appear to be offline. Reconnect and try again.');
    return (
      <Screen scroll={false}>
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
            padding: 28,
          }}
        >
          <View
            style={{
              width: 74,
              height: 74,
              borderRadius: 24,
              backgroundColor: 'rgba(224,92,75,0.12)',
              borderWidth: 1,
              borderColor: 'rgba(224,92,75,0.28)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <AlertTriangle size={30} color={colors.left} strokeWidth={1.9} />
          </View>
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 29,
              color: colors.text,
              textAlign: 'center',
            }}
          >
            {t('deck.errorTitle', 'Connection failed')}
          </Text>
          <Text
            style={{
              maxWidth: 300,
              color: colors.textMuted,
              textAlign: 'center',
              lineHeight: 20,
              fontFamily: fonts.body,
              fontSize: 13,
            }}
          >
            {friendlyMessage}
          </Text>
          <Button
            label={t('common.retry')}
            variant="secondary"
            fullWidth={false}
            loading={retrying}
            onPress={() => {
              if (retrying) return;
              setRetrying(true);
              void Promise.resolve(refetch()).finally(() => setRetrying(false));
            }}
          />
          {detailMessage ? (
            <View style={{ alignItems: 'center', gap: 6, maxWidth: 300 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showErrorDetails }}
                onPress={() => setShowErrorDetails((v) => !v)}
                style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}
              >
                <Text style={{ color: colors.textMuted, fontFamily: fonts.bodySemi, fontSize: 12 }}>
                  {showErrorDetails
                    ? t('deck.error.hideDetails', 'Hide details')
                    : t('deck.error.showDetails', 'Details')}
                </Text>
              </Pressable>
              {showErrorDetails ? (
                <Text
                  selectable
                  style={{
                    color: colors.textDim,
                    fontFamily: fonts.body,
                    fontSize: 11,
                    textAlign: 'center',
                  }}
                >
                  {detailMessage}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      </Screen>
    );
  }

  if (!discoverySession.allowed || sessionRemaining <= 0) {
    return (
      <Screen scroll={false}>
        <DiscoverySessionComplete
          periodEnd={discoverySession.period_end}
          exhausted={!discoverySession.allowed}
          canStartNext={
            discoverySession.allowed &&
            (discoverySession.remaining_sessions == null || discoverySession.remaining_sessions > 0)
          }
          onStartNext={() => {
            startDiscoverySession.reset();
            // Bump the request id so a slower older request (or a mode toggle
            // while this one is in flight) cannot overwrite the newer session.
            const nextId = ++discoveryRequestRef.current;
            const requestMode = sessionMode;
            void startDiscoverySession
              .mutateAsync({
                mode: requestMode,
                requestedCards: 12,
              })
              .then((result) => {
                if (
                  nextId !== discoveryRequestRef.current ||
                  sessionKeyRef.current !== requestMode
                ) {
                  return;
                }
                lastEventRef.current = null;
                setCanUndo(false);
                sessionCacheRef.current.delete(requestMode);
                setSwipedIds([]);
                setSessionSwipeCount(0);
                touchedIdsRef.current.clear();
                setTouchedVersion((n) => n + 1);
                setDiscoverySession(result);
              })
              .catch(() => undefined);
          }}
          onUpgrade={() =>
            router.push({
              pathname: '/(app)/paywall',
              params: { surface: 'daily_session_complete' },
            })
          }
          onOpenWatchlist={() => router.push('/(app)/(tabs)/watchlist')}
        />
      </Screen>
    );
  }

  if (visible.length === 0) {
    const emptyCopy = getDeckEmptyCopy(diagnostics, t);
    const shouldRetryCatalogue =
      diagnostics?.emptyReason === 'live_empty' ||
      diagnostics?.emptyReason === 'query_failed' ||
      diagnostics?.emptyReason === 'supabase_unconfigured';
    const needsPersonalization =
      (prefs?.selected_services?.length ?? 0) === 0 || (prefs?.selected_genres?.length ?? 0) === 0;
    return (
      <Screen scroll={false}>
        <View
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 36 }}
        >
          <View style={{ width: 92, height: 120, alignItems: 'center', justifyContent: 'center' }}>
            <View
              style={{
                position: 'absolute',
                width: 68,
                height: 96,
                borderRadius: 16,
                backgroundColor: 'rgba(245,245,240,0.045)',
                borderWidth: 1,
                borderColor: colors.border,
                transform: [{ rotate: '7deg' }, { translateX: 10 }],
              }}
            />
            <View
              style={{
                width: 74,
                height: 106,
                borderRadius: 18,
                backgroundColor: colors.accentDim,
                borderWidth: 1,
                borderColor: colors.accentBorder,
                alignItems: 'center',
                justifyContent: 'center',
                transform: [{ rotate: '-4deg' }],
              }}
            >
              <Text style={{ fontFamily: fonts.display, fontSize: 40, color: colors.accent }}>
                F
              </Text>
            </View>
          </View>
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 30,
              lineHeight: 34,
              color: colors.text,
              textAlign: 'center',
            }}
          >
            {emptyCopy.title}
          </Text>
          <Text
            style={{
              fontSize: 13,
              color: colors.textMuted,
              textAlign: 'center',
              lineHeight: 20,
              maxWidth: 280,
            }}
          >
            {emptyCopy.hint}
          </Text>
          {needsPersonalization ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('deck.personalizeA11y', 'Personalize your deck')}
              onPress={() => router.push('/(app)/settings-services')}
              style={({ pressed }) => ({
                marginTop: 8,
                paddingHorizontal: 16,
                minHeight: 44,
                borderRadius: 999,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: pressed ? 'rgba(255,77,28,0.18)' : 'rgba(255,77,28,0.12)',
                borderWidth: 1,
                borderColor: colors.accentBorder,
              })}
            >
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  fontSize: 13,
                  color: colors.accent,
                }}
              >
                {t('deck.personalize', 'Personalize your deck')}
              </Text>
              <ArrowRight size={14} color={colors.accent} strokeWidth={2.3} />
            </Pressable>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={emptyCopy.secondaryAccessibilityLabel}
              onPress={() => {
                if (emptyCopy.mode === 'exhausted') {
                  router.push('/(app)/trailers');
                  return;
                }
                resetFilters();
                void refetch();
              }}
              style={({ pressed }) => ({
                minHeight: 44,
                paddingHorizontal: 18,
                borderRadius: 12,
                backgroundColor: pressed ? 'rgba(255,77,28,0.08)' : 'rgba(245,245,240,0.045)',
                borderWidth: 1,
                borderColor: pressed ? colors.accentBorder : colors.border,
                alignItems: 'center',
                justifyContent: 'center',
              })}
            >
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  fontSize: 14,
                  color: colors.textMuted,
                }}
              >
                {emptyCopy.secondaryLabel}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={emptyCopy.primaryAccessibilityLabel}
              onPress={() => {
                if (emptyCopy.mode === 'exhausted') {
                  router.push('/(app)/(tabs)/watchlist');
                } else if (shouldRetryCatalogue) {
                  void refetch();
                } else {
                  setShowFilters(true);
                }
              }}
              style={({ pressed }) => ({
                minHeight: 44,
                paddingHorizontal: 22,
                borderRadius: 12,
                backgroundColor: pressed ? '#E84618' : colors.accent,
                borderWidth: 1,
                borderColor: colors.accentBorder,
                alignItems: 'center',
                justifyContent: 'center',
              })}
            >
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  fontSize: 14,
                  color: colors.text,
                }}
              >
                {emptyCopy.primaryLabel}
              </Text>
            </Pressable>
          </View>
        </View>
        <FilterSheet
          visible={showFilters}
          onClose={() => setShowFilters(false)}
          advancedAllowed={advancedFiltersGate.allowed}
          onAdvancedBlocked={() => {
            events.premiumFeatureBlocked('advanced_filters');
            setShowFilters(false);
            router.push({ pathname: '/(app)/paywall', params: { surface: 'advanced_filters' } });
          }}
        />
      </Screen>
    );
  }

  return (
    <Screen scroll={false}>
      {deckHeader}

      {/* Card stack */}
      <View
        style={{
          flex: 1,
          position: 'relative',
          marginHorizontal: 18,
          marginTop: 4,
        }}
      >
        {visible
          .slice()
          .reverse()
          .map((card, idx) => {
            const indexInStack = visible.length - 1 - idx;
            const isTop = indexInStack === 0;
            const depth = indexInStack;

            return (
              <StackLayer key={`${card.title.id}:${stackEpoch}`} depth={depth} isTop={isTop}>
                <SwipeCard
                  ref={isTop ? topCardRef : undefined}
                  title={card.title}
                  recommendationReason={recommendationReason(card)}
                  cardWidth={cardWidth}
                  cardHeight={cardHeight}
                  onCommit={handleCommit}
                  onTap={() =>
                    router.push({ pathname: '/(app)/title/[id]', params: { id: card.title.id } })
                  }
                  disabled={!isTop}
                  zIndex={10 - depth}
                />
              </StackLayer>
            );
          })}
        {visible[0] ? (
          <Pressable
            testID="deck-not-interested-button"
            accessibilityRole="button"
            accessibilityLabel={t('taste.notInterested', 'Not interested')}
            hitSlop={8}
            onPress={() => {
              notInterestedRef.current = visible[0]?.title.id ?? null;
              handleButtonSwipe('left');
            }}
            style={{ position: 'absolute', top: 12, right: 12, zIndex: 30 }}
          >
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(10,10,11,0.7)',
                borderWidth: 1,
                borderColor: colors.border2,
              }}
            >
              <EyeOff size={18} color={colors.text} strokeWidth={2.2} />
            </View>
          </Pressable>
        ) : null}
      </View>

      {/* Anchored to the undo row so asking for an opinion never moves the layout. */}
      {seenTarget ? (
        <View style={{ height: 0, zIndex: 40 }}>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 4 }}>
            <SeenReactionBar
              key={seenTarget.titleId}
              target={seenTarget}
              onDone={dismissSeenTarget}
            />
          </View>
        </View>
      ) : pulseVisible ? (
        <View style={{ height: 0, zIndex: 40 }}>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 4 }}>
            <FeedPulseBanner
              onSelect={(choice: FeedPulseChoice) => {
                const targetTitle = lastPulseCardRef.current ?? visible[0]?.title ?? null;
                const eventType =
                  choice === 'good'
                    ? 'feed_pulse_good'
                    : choice === 'bad'
                      ? 'feed_pulse_bad'
                      : 'feed_pulse_variety';
                if (targetTitle) {
                  void recordTasteEvent(eventType, targetTitle);
                }
                if (choice === 'bad' || choice === 'variety') {
                  boostVariety();
                }
              }}
              onDismiss={() => setPulseVisible(false)}
            />
          </View>
        </View>
      ) : null}

      {/* Undo row: in the layout flow (never over the card), says what it undoes */}
      <View
        style={{
          minHeight: 40,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 18,
        }}
      >
        {swipeError ? (
          <Text
            accessibilityLiveRegion="polite"
            style={{
              fontSize: 13,
              fontFamily: fonts.bodySemi,
              color: colors.left,
              textAlign: 'center',
            }}
          >
            {t('deck.swipeFailed', "Couldn't save that swipe. Please try again.")}
          </Text>
        ) : canUndo && position > 0 && undoInfo ? (
          <Pressable
            onPress={handleUndo}
            testID="deck-undo-button"
            accessibilityRole="button"
            accessibilityLabel={t('deck.undoA11y', 'Undo last swipe')}
            hitSlop={8}
            style={({ pressed }) => ({
              minHeight: 40,
              maxWidth: '100%',
              paddingHorizontal: 16,
              borderRadius: 20,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: pressed ? 'rgba(30,16,12,0.94)' : 'rgba(245,245,240,0.06)',
              borderWidth: 1,
              borderColor: pressed ? colors.accentBorder : 'rgba(245,245,240,0.16)',
            })}
          >
            <RotateCcw size={16} color={colors.accent} strokeWidth={2.3} />
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                fontSize: 13,
                fontFamily: fonts.bodySemi,
                color: 'rgba(245,245,240,0.82)',
              }}
            >
              {undoInfo.hidden
                ? t('taste.undoHidden', 'Hidden {{title}}', { title: undoInfo.title })
                : undoInfo.dir === 'left'
                  ? t('deck.undoPassed', 'Passed {{title}}', { title: undoInfo.title })
                  : undoInfo.dir === 'down'
                    ? t('deck.undoSeen', 'Seen {{title}}', { title: undoInfo.title })
                    : t('deck.undoSaved', 'Saved {{title}}', { title: undoInfo.title })}
              {' · '}
              {t('deck.undo', 'Undo')}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Action bar */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: deckActionGap,
          paddingHorizontal: actionBarPadding,
          paddingTop: 2,
          paddingBottom: Math.max(14, insets.bottom + 8),
          position: 'relative',
        }}
      >
        <ActionButton
          onPress={() => handleButtonSwipe('left')}
          testID="deck-pass-button"
          label={t('deck.actionPass', 'Pass')}
          accessibilityLabel={t('deck.a11y.pass', 'Pass this title')}
          Icon={X}
          tone="pass"
          size={deckActionSize}
          iconSize={isCompactWidth ? 20 : 21}
          showLabel={showActionLabels}
        />

        <ActionButton
          onPress={() => handleButtonSwipe('down')}
          testID="deck-seen-button"
          label={t('deck.actionSeen', 'Seen')}
          accessibilityLabel={t('deck.a11y.seen', 'Mark this title as seen')}
          Icon={Check}
          tone="seen"
          size={deckActionSize}
          iconSize={isCompactWidth ? 19 : 20}
          showLabel={showActionLabels}
        />

        <ActionButton
          onPress={() => handleButtonSwipe('right')}
          testID="deck-save-button"
          label={t('deck.actionSave', 'Save')}
          accessibilityLabel={t('deck.a11y.save', 'Save this title')}
          Icon={Heart}
          tone="save"
          size={deckSaveSize}
          iconSize={isCompactWidth ? 22 : 24}
          showLabel={showActionLabels}
        />

        <ActionButton
          onPress={() => handleButtonSwipe('up')}
          testID="deck-top-button"
          label={t('deck.actionTop', 'Top')}
          accessibilityLabel={t('deck.a11y.top', 'Mark this title as a top pick')}
          Icon={Star}
          tone="top"
          size={deckActionSize}
          iconSize={isCompactWidth ? 20 : 21}
          showLabel={showActionLabels}
        />

        <ActionButton
          onPress={() => {
            const card = remaining[0];
            if (card) {
              router.push({ pathname: '/(app)/title/[id]', params: { id: card.title.id } });
            }
          }}
          testID="deck-info-button"
          label={t('deck.actionInfo', 'Info')}
          accessibilityLabel={t('deck.a11y.info', 'Open title details')}
          Icon={Info}
          tone="info"
          size={deckActionSize}
          iconSize={isCompactWidth ? 19 : 20}
          showLabel={showActionLabels}
        />
      </View>

      <FilterSheet
        visible={showFilters}
        onClose={() => setShowFilters(false)}
        advancedAllowed={advancedFiltersGate.allowed}
        onAdvancedBlocked={() => {
          events.premiumFeatureBlocked('advanced_filters');
          setShowFilters(false);
          router.push({ pathname: '/(app)/paywall', params: { surface: 'advanced_filters' } });
        }}
      />
      <SaveNudge
        visible={showNudge}
        watchlistCount={Math.max(1, savedCount)}
        onDismiss={() => {
          events.anonymousUpgradeDismissed('deck');
          setShowNudge(false);
          if (authState?.isAnonymous) dismissAnonPrompt();
        }}
      />
    </Screen>
  );
}

type DeckEmptyCopy = {
  mode: 'default' | 'exhausted';
  title: string;
  hint: string;
  primaryLabel: string;
  secondaryLabel: string;
  primaryAccessibilityLabel: string;
  secondaryAccessibilityLabel: string;
};

function getDeckEmptyCopy(diagnostics: DeckDiagnostics | null, t: TFunction): DeckEmptyCopy {
  switch (diagnostics?.emptyReason) {
    case 'filter_overconstrained':
    case 'filtered_empty':
      return {
        mode: 'default',
        title: t('deck.empty.filteredTitle'),
        hint: t('deck.empty.filteredHint'),
        primaryLabel: t('deck.empty.filteredPrimary'),
        secondaryLabel: t('deck.empty.clearFilters'),
        primaryAccessibilityLabel: t('deck.a11y.broadenFilters'),
        secondaryAccessibilityLabel: t('deck.a11y.clearFilters'),
      };
    case 'service_empty':
      return {
        mode: 'default',
        title: t('deck.empty.serviceTitle'),
        hint: t(
          'deck.empty.serviceHintV2',
          "We don't have picks for those services in your region yet. Try adding more services.",
        ),
        primaryLabel: t('deck.empty.servicePrimary'),
        secondaryLabel: t('deck.empty.clearFilters'),
        primaryAccessibilityLabel: t('deck.a11y.changeServices'),
        secondaryAccessibilityLabel: t('deck.a11y.clearFilters'),
      };
    case 'live_empty':
    case 'query_failed':
    case 'supabase_unconfigured':
      return {
        mode: 'default',
        title: t('deck.empty.unreachableTitle', "Can't load picks right now"),
        hint: t(
          'deck.empty.unreachableHint',
          'We could not load new picks. Check your connection and try again.',
        ),
        primaryLabel: t('common.retry'),
        secondaryLabel: t('deck.empty.clearFilters'),
        primaryAccessibilityLabel: t('deck.a11y.retryPicks', 'Retry loading picks'),
        secondaryAccessibilityLabel: t('deck.a11y.clearFilters'),
      };
    case 'exhausted':
      return {
        mode: 'exhausted',
        title: t('deck.empty.exhaustedTitle'),
        hint: t(
          'deck.empty.exhaustedHintV2',
          "You've swiped through every pick we have for now. Revisit your watchlist or watch a few trailers while new titles arrive.",
        ),
        primaryLabel: t('deck.empty.openWatchlist', 'Open watchlist'),
        secondaryLabel: t('deck.empty.tryTrailers', 'Watch trailers'),
        primaryAccessibilityLabel: t('deck.a11y.openWatchlist', 'Open your watchlist'),
        secondaryAccessibilityLabel: t('deck.a11y.openTrailers', 'Open trailers'),
      };
    default:
      return {
        mode: 'default',
        title: t('deck.empty.defaultTitle'),
        hint: t('deck.empty.defaultHint'),
        primaryLabel: t('deck.empty.filters'),
        secondaryLabel: t('deck.empty.reset'),
        primaryAccessibilityLabel: t('deck.a11y.openDeckFilters'),
        secondaryAccessibilityLabel: t('deck.a11y.resetFilters', 'Reset deck filters and retry'),
      };
  }
}

// Slow-load threshold: after this the skeleton offers a manual retry.
const LOADING_TIMEOUT_MS = 12000;

function DeckLoadingState({
  title,
  hint,
  slowHint,
  retryLabel,
  onRetry,
}: {
  title: string;
  hint: string;
  slowHint: string;
  retryLabel: string;
  onRetry: () => void;
}) {
  const pulse = useRef(new Animated.Value(0.55)).current;
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.55,
          duration: 700,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), LOADING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View
      accessible
      accessibilityLabel={`${title}. ${hint}`}
      accessibilityState={{ busy: true }}
      accessibilityLiveRegion="polite"
      style={{
        flex: 1,
        marginHorizontal: 18,
        marginTop: 4,
        paddingBottom: 24,
        gap: 12,
      }}
    >
      <Animated.View
        style={{
          flex: 1,
          opacity: pulse,
          borderRadius: 24,
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.border,
          overflow: 'hidden',
        }}
      >
        <View style={{ flex: 1, backgroundColor: '#18181B' }} />
        <View style={{ padding: 20, gap: 10 }}>
          <View
            style={{ height: 10, width: '42%', borderRadius: 5, backgroundColor: colors.surface3 }}
          />
          <View
            style={{ height: 30, width: '76%', borderRadius: 8, backgroundColor: colors.surface3 }}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View
              style={{ height: 24, width: 72, borderRadius: 7, backgroundColor: colors.surface2 }}
            />
            <View
              style={{ height: 24, width: 86, borderRadius: 7, backgroundColor: colors.surface2 }}
            />
          </View>
        </View>
      </Animated.View>
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Text style={{ fontFamily: fonts.bodySemi, color: colors.text, fontSize: 14 }}>
          {title}
        </Text>
        <Text style={{ fontFamily: fonts.body, color: colors.textMuted, fontSize: 12 }}>
          {slow ? slowHint : hint}
        </Text>
        {slow ? (
          <Button label={retryLabel} variant="secondary" fullWidth={false} onPress={onRetry} />
        ) : null}
      </View>
    </View>
  );
}

function formatCountdown(seconds: number, t: TFunction) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return t('deck.complete.timeHM', '{{h}}h {{m}}m', { h, m });
  if (m > 0) return t('deck.complete.timeMS', '{{m}}m {{s}}s', { m, s });
  return t('deck.complete.timeS', '{{s}}s', { s });
}

function DiscoverySessionComplete({
  periodEnd,
  exhausted,
  canStartNext,
  onStartNext,
  onUpgrade,
  onOpenWatchlist,
}: {
  periodEnd: string;
  exhausted: boolean;
  canStartNext: boolean;
  onStartNext: () => void;
  onUpgrade: () => void;
  onOpenWatchlist: () => void;
}) {
  const { t } = useTranslation();
  const [timeLeft, setTimeLeft] = useState(() => {
    const diff = new Date(periodEnd).getTime() - Date.now();
    return Math.max(0, Math.floor(diff / 1000));
  });

  useEffect(() => {
    const diff = new Date(periodEnd).getTime() - Date.now();
    setTimeLeft(Math.max(0, Math.floor(diff / 1000)));

    const timer = setInterval(() => {
      setTimeLeft(() => {
        const nextDiff = new Date(periodEnd).getTime() - Date.now();
        const nextTime = Math.max(0, Math.floor(nextDiff / 1000));
        if (nextTime <= 0) {
          clearInterval(timer);
        }
        return nextTime;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [periodEnd]);

  const showStartNext = canStartNext || timeLeft <= 0;
  const exploreLabel = t('deck.complete.explorePlans', 'Explore Flixy plans');

  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 28,
        gap: 14,
      }}
    >
      <View
        style={{
          width: 76,
          height: 76,
          borderRadius: 24,
          backgroundColor: colors.accentDim,
          borderWidth: 1,
          borderColor: colors.accentBorder,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Clapperboard size={31} color={colors.accent} strokeWidth={1.8} />
      </View>
      <Text
        style={{
          fontFamily: fonts.display,
          fontSize: 31,
          lineHeight: 35,
          color: colors.text,
          textAlign: 'center',
        }}
      >
        {exhausted
          ? t('deck.complete.titleToday', "Today's reel is complete.")
          : t('deck.complete.titleDone', 'That reel is complete.')}
      </Text>
      <Text
        style={{
          maxWidth: 310,
          color: colors.textMuted,
          fontFamily: fonts.body,
          lineHeight: 20,
          textAlign: 'center',
        }}
      >
        {exhausted
          ? timeLeft > 0
            ? t(
                'deck.complete.nextIn',
                "Your next daily reel opens in {{time}}. Unlock unlimited discovery when you're ready.",
                { time: formatCountdown(timeLeft, t) },
              )
            : t('deck.complete.nextReady', 'Your next daily reel is ready! Start a fresh reel now.')
          : t(
              'deck.complete.bodyDone',
              'Start a fresh reel, revisit your picks, or unlock unlimited discovery.',
            )}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={showStartNext ? onStartNext : onUpgrade}
        style={({ pressed }) => ({
          width: '100%',
          maxWidth: 320,
          minHeight: 50,
          borderRadius: 14,
          backgroundColor: pressed ? '#D93E12' : colors.accent,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: 6,
        })}
      >
        <Text style={{ color: colors.onAccent, fontFamily: fonts.bodyBold }}>
          {showStartNext ? t('deck.complete.startAnother', 'Start another reel') : exploreLabel}
        </Text>
      </Pressable>
      {showStartNext ? (
        <Pressable
          accessibilityRole="button"
          onPress={onUpgrade}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 18 }}
        >
          <Text style={{ color: colors.accent, fontFamily: fonts.bodySemi }}>{exploreLabel}</Text>
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={onOpenWatchlist}
        style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 18 }}
      >
        <Text style={{ color: colors.textMuted, fontFamily: fonts.bodySemi }}>
          {t('deck.complete.openWatchlist', 'Open watchlist')}
        </Text>
      </Pressable>
    </View>
  );
}

// Stack depth drives scale/offset through one animated value so the next card
// eases forward (200ms) instead of popping when the top card leaves.
function StackLayer({
  depth,
  isTop,
  children,
}: {
  depth: number;
  isTop: boolean;
  children: ReactNode;
}) {
  const anim = useRef(new Animated.Value(depth)).current;
  useEffect(() => {
    Animated.timing(anim, {
      toValue: depth,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [depth, anim]);
  const scale = anim.interpolate({ inputRange: [0, 1, 2], outputRange: [1, 0.96, 0.92] });
  const translateY = anim.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 10, 20] });
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        transform: [{ scale }, { translateY }],
        zIndex: 10 - depth,
        pointerEvents: isTop ? 'auto' : 'none',
      }}
    >
      {children}
    </Animated.View>
  );
}

function sameStringArray(left: string[], right: string[]) {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}
