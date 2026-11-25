import { useInfiniteQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { ChevronDown, ChevronLeft, Heart, Share2, Volume2, VolumeX, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  type LayoutChangeEvent,
  Platform,
  Pressable,
  View,
  type ViewToken,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import YoutubePlayer, { PLAYER_STATES } from 'react-native-youtube-iframe';

import { Screen } from '../../src/components/Screen';
import { ShareCardModal } from '../../src/components/ShareCardModal';

import { type SwipeEvent, type Title, personalizationScore } from '@flixy/shared';
import { Text } from '../../src/components/Text';
import { useSession } from '../../src/features/auth/useSession';
import { type TitleDisplay, toTitleDisplay } from '../../src/features/catalogue/display';
import { genreLabel } from '../../src/features/catalogue/genreLabels';
import { useDeckExclusions, useTasteSignal } from '../../src/features/deck/hooks';
import { useStartDiscoverySession } from '../../src/features/entitlements/hooks';
import type { DiscoverySessionResult } from '../../src/features/entitlements/types';
import { useUserPreferences } from '../../src/features/onboarding/hooks';
import { useProfile } from '../../src/features/profile/hooks';
import { useRecordSwipe, useUndoSwipe } from '../../src/features/swipe/hooks';
import { isQuickTrailerSkip } from '../../src/features/taste/dwell';
import { useRecordTasteEvent } from '../../src/features/taste/hooks';
import { events } from '../../src/features/telemetry/events';
import { normalizeGenreId } from '../../src/lib/fallbackCatalogue';
import { titleShareLinks } from '../../src/lib/share';
import { discoverTmdbTitles, fetchTmdbTitlesByIdsDetailed } from '../../src/lib/tmdb';
import { colors, fonts } from '../../src/theme/tokens';

/** Upper bound on TMDB discover pages the feed will walk (20 titles/page). */
const MAX_FEED_PAGES = 15;
/** Max wait for taste/exclusions before the feed loads without them. */
const HISTORY_WAIT_MS = 8000;
/** Max wait for the first feed page before we show the retry state. */
const LOAD_TIMEOUT_MS = 20000;
/** Max automatic page pulls per user interaction (mobile-data guard). */
const MAX_AUTO_PULLS = 4;
/** Web has no play signal from the iframe: count a watch after this dwell. */
const WEB_DWELL_MS = 3000;
/** How long the swipe hint stays visible. */
const HINT_MS = 4000;
/** How long the saved toast stays visible. */
const TOAST_MS = 4000;
/** Web: cap the feed column so wide browsers do not stretch the video. */
const WEB_MAX_WIDTH = 720;
/** Origin used for YouTube iframe postMessage commands. */
const YT_ORIGIN = 'https://www.youtube.com';

type ToastState = { titleId: string; kind: 'saved' | 'error' | 'limit' } | null;

class TrailerLimitError extends Error {}

type AllowedSession = Extract<DiscoverySessionResult, { allowed: true }>;

type TrailerSlot = { ok: true; sessionId: string | null } | { ok: false };

// ---- Loading skeleton ------------------------------------------------------
function TrailerSkeleton() {
  const opacity = useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.9, duration: 800, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.4, duration: 800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  const block = (w: number | string, h: number, mt = 0) => (
    <Animated.View
      style={{
        width: w as number,
        height: h,
        borderRadius: 8,
        marginTop: mt,
        backgroundColor: 'rgba(255,255,255,0.08)',
        opacity,
      }}
    />
  );
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      style={{ flex: 1, justifyContent: 'flex-end', padding: 20, paddingBottom: 48 }}
    >
      {block('70%', 30)}
      {block('45%', 12, 12)}
      {block('95%', 14, 14)}
      {block('85%', 14, 8)}
      {block('60%', 14, 8)}
    </View>
  );
}

// ---- A single trailer page -------------------------------------------------
type TrailerPageProps = {
  item: Title;
  index: number;
  isActive: boolean;
  muted: boolean;
  errored: boolean;
  liked: boolean;
  width: number;
  height: number;
  bottomInset: number;
  onLike: (title: Title, index: number) => void;
  onPass: (title: Title, index: number) => void;
  onShare: (title: Title) => void;
  onToggleMute: () => void;
  onOpenDetails: (title: Title) => void;
  onRetry: (titleId: string) => void;
  onSkip: (index: number) => void;
  onPlaying: (title: Title) => void;
  onEnded: (index: number) => void;
  onPlayerError: (titleId: string, error: unknown) => void;
};

const sideBtn = (pressed: boolean) => ({
  width: 48,
  height: 48,
  borderRadius: 24,
  backgroundColor: 'rgba(10,10,11,0.6)',
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.15)',
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
  opacity: pressed ? 0.8 : 1,
  elevation: 3,
});

const TrailerPage = memo(function TrailerPage({
  item,
  index,
  isActive,
  muted,
  errored,
  liked,
  width,
  height,
  bottomInset,
  onLike,
  onPass,
  onShare,
  onToggleMute,
  onOpenDetails,
  onRetry,
  onSkip,
  onPlaying,
  onEnded,
  onPlayerError,
}: TrailerPageProps) {
  const { t } = useTranslation();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const meta = [
    item.releaseYear,
    item.runtimeMinutes
      ? t('units.minutesShort', '{{count}}m', { count: item.runtimeMinutes })
      : null,
    item.imdbRating ? `★ ${item.imdbRating.toFixed(1)}` : null,
  ]
    .filter(Boolean)
    .join('  ·  ');

  const showPlayer = isActive && !errored && !!item.trailerKey;

  // 16:9 cover: the video box must cover the page in both dimensions.
  const playerWidth = Math.max(width, height * (16 / 9));
  const playerHeight = playerWidth * (9 / 16);
  const playerLeft = (width - playerWidth) / 2;
  const playerTop = (height - playerHeight) / 2;

  // Web: keep the iframe src stable and toggle sound through postMessage,
  // otherwise changing `mute` in the URL would reload (restart) the trailer.
  const postMute = useCallback((nextMuted: boolean) => {
    try {
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'command', func: nextMuted ? 'mute' : 'unMute', args: [] }),
        YT_ORIGIN,
      );
    } catch {
      // iframe henüz hazır değil; onLoad tekrar dener
    }
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'web' || !showPlayer) return;
    postMute(muted);
    // Oynatıcı JS'i iframe onLoad'dan sonra hazır olabilir; birkaç kez tekrar dene.
    const timers = [400, 1200, 2500].map((ms) => setTimeout(() => postMute(muted), ms));
    return () => {
      for (const id of timers) clearTimeout(id);
    };
  }, [muted, showPlayer, postMute]);

  const sidePad = Math.max(34, bottomInset + 12);

  return (
    <View
      style={{
        width,
        height,
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: '#000',
      }}
    >
      {/* Cinematic full-screen backdrop / poster fallback */}
      {item.backdropUrl || item.posterUrl ? (
        <Image
          source={{ uri: item.backdropUrl || item.posterUrl || '' }}
          contentFit="cover"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            opacity: 0.35,
          }}
          blurRadius={10}
        />
      ) : (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: '#0a0a0b',
          }}
        />
      )}

      {/* Bottom Gradient overlay — pointerEvents="none" so it doesn't block scroll */}
      <LinearGradient
        colors={[
          'rgba(10,10,11,0.01)',
          'rgba(10,10,11,0.3)',
          'rgba(10,10,11,0.82)',
          'rgba(10,10,11,1)',
        ]}
        locations={[0, 0.25, 0.6, 1]}
        pointerEvents="none"
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '60%' }}
      />

      {/* Inline YouTube player in cover mode */}
      {showPlayer && item.trailerKey ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: playerTop,
            left: playerLeft,
            width: playerWidth,
            height: playerHeight,
            backgroundColor: 'transparent',
          }}
        >
          {Platform.OS === 'web' ? (
            <iframe
              ref={iframeRef}
              src={`https://www.youtube.com/embed/${item.trailerKey}?autoplay=1&mute=1&controls=0&rel=0&modestbranding=1&iv_load_policy=3&enablejsapi=1`}
              style={{
                width: '100%',
                height: '100%',
                border: 'none',
              }}
              allow="autoplay; encrypted-media"
              title={item.title}
              onLoad={() => postMute(muted)}
            />
          ) : (
            <YoutubePlayer
              videoId={item.trailerKey}
              height={playerHeight}
              width={playerWidth}
              play={showPlayer}
              mute={muted}
              forceAndroidAutoplay
              initialPlayerParams={{
                preventFullScreen: true,
                controls: false,
                cc_load_policy: 0,
                rel: 0,
                modestbranding: 1,
                iv_load_policy: 3,
                mute: 1,
              }}
              webViewProps={{
                allowsInlineMediaPlayback: true,
                mediaPlaybackRequiresUserAction: false,
              }}
              onChangeState={(state: PLAYER_STATES) => {
                if (state === PLAYER_STATES.PLAYING) {
                  onPlaying(item);
                } else if (state === PLAYER_STATES.ENDED) {
                  onEnded(index);
                }
              }}
              onError={(e: unknown) => onPlayerError(item.id, e)}
              webViewStyle={{ backgroundColor: 'transparent' }}
            />
          )}
        </View>
      ) : null}

      {/* YouTube error fallback view */}
      {errored && (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(10,10,11,0.85)',
            padding: 24,
            gap: 12,
          }}
        >
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 20,
              color: colors.text,
              textAlign: 'center',
            }}
          >
            {t('trailers.unavailableTitle', 'Trailer Unavailable')}
          </Text>
          <Text
            style={{
              color: colors.textMuted,
              textAlign: 'center',
              fontSize: 13,
              lineHeight: 18,
              maxWidth: 240,
            }}
          >
            {t('trailers.unavailableHint', 'This trailer cannot be played. Skip to the next one.')}
          </Text>

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
            <Pressable
              accessibilityRole="button"
              hitSlop={6}
              onPress={() => onRetry(item.id)}
              style={{
                minHeight: 44,
                minWidth: 88,
                paddingHorizontal: 18,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(255,255,255,0.08)',
                borderRadius: 10,
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.15)',
              }}
            >
              <Text style={{ color: colors.text, fontFamily: fonts.bodySemi, fontSize: 13 }}>
                {t('common.retry', 'Retry')}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              hitSlop={6}
              onPress={() => onSkip(index)}
              style={{
                minHeight: 44,
                minWidth: 88,
                paddingHorizontal: 18,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.accent,
                borderRadius: 10,
              }}
            >
              <Text style={{ color: colors.onAccent, fontFamily: fonts.bodySemi, fontSize: 13 }}>
                {t('trailers.skip', 'Skip')}
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Movie Details Info Overlay (Bottom) — press to open details screen */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('trailers.openDetailsA11y', 'Open details for {{title}}', {
          title: item.title,
        })}
        onPress={() => onOpenDetails(item)}
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 76, // Leave space for side action buttons
          paddingHorizontal: 20,
          paddingBottom: sidePad,
          gap: 8,
        }}
      >
        <Text
          style={{
            color: colors.text,
            fontFamily: fonts.display,
            fontSize: 28,
            lineHeight: 32,
            letterSpacing: -0.5,
          }}
          numberOfLines={2}
        >
          {item.title}
        </Text>

        <Text style={{ fontSize: 12, color: 'rgba(245,245,240,0.6)', fontFamily: fonts.body }}>
          {meta}
        </Text>

        {item.overview ? (
          <Text
            style={{
              fontSize: 13,
              color: 'rgba(245,245,240,0.75)',
              lineHeight: 18,
              fontFamily: fonts.body,
            }}
            numberOfLines={3}
          >
            {item.overview}
          </Text>
        ) : null}

        {/* Genres */}
        <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap', marginTop: 4 }}>
          {item.genres.slice(0, 3).map((g) => (
            <View
              key={g}
              style={{
                height: 20,
                paddingHorizontal: 7,
                borderRadius: 5,
                backgroundColor: 'rgba(255,255,255,0.06)',
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.08)',
                justifyContent: 'center',
              }}
            >
              <Text
                style={{
                  fontSize: 9,
                  fontFamily: fonts.bodyBold,
                  color: colors.textMuted,
                  textTransform: 'capitalize',
                }}
              >
                {genreLabel(t, g)}
              </Text>
            </View>
          ))}
        </View>
      </Pressable>

      {/* Side Floating Action Panel */}
      <View
        style={{
          position: 'absolute',
          bottom: sidePad,
          right: 16,
          gap: 16,
          alignItems: 'center',
        }}
      >
        {/* Like Button — toggles saved state */}
        <Pressable
          onPress={() => onLike(item, index)}
          accessibilityRole="button"
          accessibilityState={{ selected: liked }}
          accessibilityLabel={
            liked
              ? t('trailers.removeWatchlistA11y', 'Remove from Watchlist')
              : t('trailers.addWatchlistA11y', 'Add to Watchlist')
          }
          style={({ pressed }) => ({
            width: 50,
            height: 50,
            borderRadius: 25,
            backgroundColor: liked ? colors.accent : 'rgba(10,10,11,0.6)',
            borderWidth: liked ? 0 : 1,
            borderColor: 'rgba(255,255,255,0.15)',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.8 : 1,
            elevation: 5,
          })}
        >
          {liked ? (
            <Heart size={22} color={colors.onAccent} fill={colors.onAccent} />
          ) : (
            <Heart size={22} color={colors.accent} />
          )}
        </Pressable>

        {/* Pass Button */}
        <Pressable
          onPress={() => onPass(item, index)}
          accessibilityRole="button"
          accessibilityLabel={t('trailers.skipA11y', 'Skip this title')}
          style={({ pressed }) => sideBtn(pressed)}
        >
          <X size={20} color={colors.text} />
        </Pressable>

        {/* Share Button */}
        <Pressable
          onPress={() => onShare(item)}
          accessibilityRole="button"
          accessibilityLabel={t('trailers.shareA11y', 'Share this title')}
          style={({ pressed }) => sideBtn(pressed)}
        >
          <Share2 size={18} color="rgba(245,245,240,0.8)" />
        </Pressable>

        {/* Mute/Unmute Button */}
        <Pressable
          onPress={onToggleMute}
          accessibilityRole="button"
          accessibilityLabel={
            muted
              ? t('trailers.unmuteA11y', 'Unmute trailer')
              : t('trailers.muteA11y', 'Mute trailer')
          }
          style={({ pressed }) => sideBtn(pressed)}
        >
          {muted ? (
            <VolumeX size={18} color="rgba(245,245,240,0.8)" />
          ) : (
            <Volume2 size={18} color="rgba(245,245,240,0.8)" />
          )}
        </Pressable>
      </View>
    </View>
  );
});

export default function TrailersScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { data: profile } = useProfile();
  const region = profile?.region ?? 'US';
  const recordSwipe = useRecordSwipe();
  const undoSwipe = useUndoSwipe();
  const recordTasteEvent = useRecordTasteEvent();
  const playingSinceRef = useRef(new Map<string, number>());
  const listRef = useRef<FlatList<Title>>(null);

  // Mutation / hook nesneleri her render'da değişir; stabil callback'ler için ref.
  const recordSwipeRef = useRef(recordSwipe);
  recordSwipeRef.current = recordSwipe;
  const undoSwipeRef = useRef(undoSwipe);
  undoSwipeRef.current = undoSwipe;
  const recordTasteRef = useRef(recordTasteEvent);
  recordTasteRef.current = recordTasteEvent;

  // DECK-63: trailers kendi 'trailers' keşif oturumunu açar; her like/pass
  // deck ile aynı per-session cards_limit kotasına sayılır.
  const startSession = useStartDiscoverySession();
  const startSessionRef = useRef(startSession);
  startSessionRef.current = startSession;
  const trailerSessionRef = useRef<{ session: AllowedSession; count: number } | null>(null);
  const pendingSessionRef = useRef<Promise<DiscoverySessionResult> | null>(null);
  const acquireSlot = useCallback(async (): Promise<TrailerSlot> => {
    const isUsable = (cur: { session: AllowedSession; count: number } | null) =>
      !!cur &&
      cur.session.allowed &&
      (cur.session.cards_limit == null || cur.count < cur.session.cards_limit) &&
      (!cur.session.period_end || new Date(cur.session.period_end).getTime() > Date.now());
    const take = (cur: { session: AllowedSession; count: number }): TrailerSlot => {
      cur.count += 1;
      return { ok: true, sessionId: cur.session.offline ? null : cur.session.session_id };
    };
    if (trailerSessionRef.current && isUsable(trailerSessionRef.current)) {
      return take(trailerSessionRef.current);
    }
    try {
      if (!pendingSessionRef.current) {
        pendingSessionRef.current = startSessionRef.current
          .mutateAsync({ mode: 'trailers', requestedCards: 12 })
          .finally(() => {
            pendingSessionRef.current = null;
          });
      }
      const result = await pendingSessionRef.current;
      if (!result.allowed) return { ok: false };
      const next = { session: result, count: 0 };
      trailerSessionRef.current = next;
      if (!isUsable(next)) return { ok: false };
      return take(next);
    } catch {
      // Oturum servisine ulaşılamadı: kullanıcıyı engelleme, swipe oturumsuz kaydedilir.
      return { ok: true, sessionId: null };
    }
  }, []);

  const [activeIndex, setActiveIndex] = useState(0);
  // Son kaydırma sayfası; footer sayfasındaysa (>= titles.length) atEnd türetilir.
  const [scrollPage, setScrollPage] = useState(0);
  const [muted, setMuted] = useState(true);
  const [erroredIds, setErroredIds] = useState<Record<string, boolean>>({});
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>({});
  const watchedTitleIdsRef = useRef<Set<string>>(new Set());
  // Re-entrancy / duplicate guards for Like and Pass.
  const likePendingRef = useRef<Set<string>>(new Set());
  const passedRef = useRef<Set<string>>(new Set());
  const likeEventsRef = useRef<Map<string, SwipeEvent>>(new Map());

  // Page size: web caps the column and uses the real container height
  // (window height ignores browser chrome).
  const pageWidth = Platform.OS === 'web' ? Math.min(windowWidth, WEB_MAX_WIDTH) : windowWidth;
  const [layoutHeight, setLayoutHeight] = useState<number | null>(null);
  const height = layoutHeight && layoutHeight > 0 ? layoutHeight : windowHeight;
  const width = pageWidth;
  const onWrapperLayout = useCallback((e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    setLayoutHeight((prev) => (prev === h ? prev : h));
  }, []);

  // ---- For You feed composition -------------------------------------------
  // TikTok-style FYP: an infinite, personalized trailer stream.
  //  - Candidates come from TMDB discover, one page at a time (infinite).
  //  - Already swiped / watchlisted titles never appear (deck exclusions).
  //  - "Never show" genre & language preferences apply here too.
  //  - Each new batch is ranked by the shared taste signal, so the feed
  //    leans toward what the user likes and adapts as they react.
  const { data: session } = useSession();
  const userId = session?.user?.id ?? 'anon';
  const {
    taste,
    isLoading: tasteLoading,
    isError: tasteError,
    refetch: refetchTaste,
  } = useTasteSignal();
  const {
    exclusions,
    isReady: exclusionsReady,
    isError: exclusionsError,
    refetch: refetchExclusions,
  } = useDeckExclusions();
  // History (taste + exclusions) gate: never wait on it forever. On error or
  // after a timeout the feed loads WITHOUT exclusions (append-only, so they
  // apply to later pages once the history query recovers).
  const historyPending = !exclusionsReady || tasteLoading;
  const [historyTimedOut, setHistoryTimedOut] = useState(false);
  // Bumped by Retry so the timeout timers restart (otherwise a retry could spin forever).
  const [historyAttempt, setHistoryAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: historyAttempt restarts the timer on Retry
  useEffect(() => {
    if (!historyPending) {
      setHistoryTimedOut(false);
      return;
    }
    const timer = setTimeout(() => setHistoryTimedOut(true), HISTORY_WAIT_MS);
    return () => clearTimeout(timer);
  }, [historyPending, historyAttempt]);
  const historyGaveUp = historyPending && (historyTimedOut || exclusionsError || tasteError);
  const historyBlocking = historyPending && !historyGaveUp;
  const { data: prefs } = useUserPreferences();

  const blockedGenres = useMemo(
    () => new Set((prefs?.excluded_genres ?? []).map(normalizeGenreId)),
    [prefs?.excluded_genres],
  );
  const blockedLanguages = useMemo(
    () => new Set((prefs?.excluded_languages ?? []).map((l) => l.toLowerCase())),
    [prefs?.excluded_languages],
  );

  const {
    data: pagedData,
    isLoading,
    isError,
    refetch,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey: ['trailers_feed', region, userId],
    enabled: !historyBlocking,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const discovered = await discoverTmdbTitles({
        region,
        kinds: ['movie', 'tv'],
        limit: 20,
        page: pageParam,
      });
      const { titles: fullTitles, failedIds } = await fetchTmdbTitlesByIdsDetailed(
        discovered.map((t) => t.id),
      );
      // Every detail request failed: throw so the query enters its error/retry state.
      if (fullTitles.length === 0 && failedIds.length > 0) {
        throw new Error('Trailer details unavailable.');
      }
      return fullTitles.filter((t) => !!t.trailerKey);
    },
    getNextPageParam: (_lastPage, pages) =>
      pages.length >= MAX_FEED_PAGES ? undefined : pages.length + 1,
    staleTime: 1000 * 60 * 30, // 30 mins cache
  });

  // Append-only feed: new candidates are filtered + taste-ranked, then
  // appended. Items already in the feed never move or disappear — a Like
  // invalidates exclusions, and live-filtering would yank the card the user
  // is looking at.
  const feedRef = useRef<{ key: string; ids: string[]; byId: Map<string, Title> }>({
    key: '',
    ids: [],
    byId: new Map(),
  });
  const titles = useMemo(() => {
    const feedKey = `${region}:${userId}`;
    if (feedRef.current.key !== feedKey) {
      feedRef.current = { key: feedKey, ids: [], byId: new Map() };
    }
    const feed = feedRef.current;
    const known = new Set(feed.ids);
    const fresh: Title[] = [];
    for (const candidate of pagedData?.pages.flat() ?? []) {
      if (known.has(candidate.id)) {
        feed.byId.set(candidate.id, candidate);
        continue;
      }
      known.add(candidate.id);
      if (exclusions.excludeIds.has(candidate.id)) continue;
      if (candidate.genres.some((g) => blockedGenres.has(normalizeGenreId(g)))) continue;
      if (candidate.language && blockedLanguages.has(candidate.language.toLowerCase())) continue;
      fresh.push(candidate);
    }
    if (fresh.length > 0) {
      // Taste first, popularity as the tie-breaker — the FYP ordering.
      fresh.sort(
        (a, b) =>
          personalizationScore(b, taste) +
          0.3 * Math.min(1, b.popularity / 1000) -
          (personalizationScore(a, taste) + 0.3 * Math.min(1, a.popularity / 1000)),
      );
      feed.ids = [...feed.ids, ...fresh.map((t) => t.id)];
      for (const t of fresh) feed.byId.set(t.id, t);
    }
    const list: Title[] = [];
    for (const id of feed.ids) {
      const t = feed.byId.get(id);
      if (t) list.push(t);
    }
    return list;
  }, [pagedData, exclusions.excludeIds, blockedGenres, blockedLanguages, taste, region, userId]);

  const titlesLenRef = useRef(0);
  titlesLenRef.current = titles.length;
  // Türetilmiş: yeni sayfalar eklenince footer'dan çıkılmış sayılır, oynatıcı geri gelir.
  const atEnd = scrollPage >= titles.length;

  // Keep the stream going well before the user reaches the end.
  const maybeFetchMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Automatic pulls are capped per interaction so a fully-filtered feed cannot
  // burn through every page (each page = 1 discover + ~20 detail requests).
  const autoPullsRef = useRef(0);
  const [pullCapped, setPullCapped] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new active index = a new interaction, reset the budget
  useEffect(() => {
    autoPullsRef.current = 0;
    setPullCapped(false);
  }, [activeIndex]);

  useEffect(() => {
    // Covers both "user is near the end" and "the whole first batch was
    // filtered out by exclusions/blocks" — keep pulling (within the cap).
    if (!pagedData || titles.length - activeIndex > 5) return;
    if (!hasNextPage || isFetchingNextPage) return;
    if (autoPullsRef.current >= MAX_AUTO_PULLS) {
      setPullCapped(true);
      return;
    }
    autoPullsRef.current += 1;
    void fetchNextPage();
  }, [activeIndex, titles.length, pagedData, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const feedPending =
    isLoading ||
    historyBlocking ||
    (!pagedData && !isError) ||
    // Everything fetched so far was filtered out but more pages exist —
    // keep the skeleton up instead of flashing an empty/error state.
    (titles.length === 0 && !isError && !pullCapped && (hasNextPage || isFetchingNextPage));

  // Timeout path: never show a skeleton forever.
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: historyAttempt restarts the timer on Retry
  useEffect(() => {
    if (!feedPending) {
      setLoadTimedOut(false);
      return;
    }
    const timer = setTimeout(() => setLoadTimedOut(true), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [feedPending, historyAttempt]);

  useEffect(() => {
    events.trailerFeedOpened();
  }, []);

  // ---- Swipe hint (fades out after a few seconds) -------------------------
  const [hintVisible, setHintVisible] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setHintVisible(false), HINT_MS);
    return () => clearTimeout(timer);
  }, []);

  // ---- Toast ---------------------------------------------------------------
  const [toast, setToast] = useState<ToastState>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((next: NonNullable<ToastState>) => {
    setToast(next);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);
  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(app)');
    }
  };

  const advanceFeed = useCallback(
    (currentIndex: number) => {
      const len = titlesLenRef.current;
      if (currentIndex < len - 1) {
        listRef.current?.scrollToIndex({ index: currentIndex + 1, animated: true });
      } else if (hasNextPage) {
        // Last loaded card: pull more, the footer shows a spinner meanwhile.
        maybeFetchMore();
        listRef.current?.scrollToEnd({ animated: true });
      } else {
        // Truly the end: reveal the "all caught up" footer.
        listRef.current?.scrollToEnd({ animated: true });
      }
    },
    [hasNextPage, maybeFetchMore],
  );

  const undoLike = useCallback((titleId: string) => {
    const ev = likeEventsRef.current.get(titleId);
    likeEventsRef.current.delete(titleId);
    setLikedIds((prev) => {
      const next = { ...prev };
      delete next[titleId];
      return next;
    });
    if (ev) undoSwipeRef.current.mutate(ev);
  }, []);

  const handleLike = useCallback(
    (title: Title, index: number) => {
      // Tapping an already-saved title removes it again (toggle).
      if (likeEventsRef.current.has(title.id)) {
        undoLike(title.id);
        setToast(null);
        return;
      }
      // Re-entrancy guard: ignore rapid taps while the first save is in flight.
      if (likePendingRef.current.has(title.id)) return;
      likePendingRef.current.add(title.id);
      passedRef.current.delete(title.id);
      setLikedIds((prev) => ({ ...prev, [title.id]: true }));
      void acquireSlot()
        .then((slot) => {
          if (!slot.ok) throw new TrailerLimitError();
          return recordSwipeRef.current.mutateAsync({
            titleId: title.id,
            direction: 'right',
            deckPosition: index,
            discoverySessionId: slot.sessionId,
            titleSnapshot: { genres: title.genres, language: title.language, kind: title.kind },
          });
        })
        .then((ev) => {
          likeEventsRef.current.set(title.id, ev);
          // Fire analytics only once the save really succeeded.
          events.trailerFeedSaved({ titleId: title.id });
          events.watchlistAdded(title.id);
          showToast({ titleId: title.id, kind: 'saved' });
        })
        .catch((e) => {
          setLikedIds((prev) => {
            const next = { ...prev };
            delete next[title.id];
            return next;
          });
          showToast({
            titleId: title.id,
            kind: e instanceof TrailerLimitError ? 'limit' : 'error',
          });
        })
        .finally(() => {
          likePendingRef.current.delete(title.id);
        });
      advanceFeed(index);
    },
    [acquireSlot, advanceFeed, showToast, undoLike],
  );

  const handlePass = useCallback(
    (title: Title, index: number) => {
      // Already passed / saved: just move on, never record a duplicate swipe.
      if (
        !passedRef.current.has(title.id) &&
        !likeEventsRef.current.has(title.id) &&
        !likePendingRef.current.has(title.id)
      ) {
        passedRef.current.add(title.id);
        events.trailerFeedSkipped({ titleId: title.id });
        if (isQuickTrailerSkip(playingSinceRef.current.get(title.id), Date.now())) {
          void recordTasteRef.current('quick_pass', title);
        }
        void acquireSlot().then((slot) => {
          // Kota doluysa pas kaydedilmez; kullanıcı yine de kaydırmaya devam eder.
          if (!slot.ok) return;
          recordSwipeRef.current.mutate({
            titleId: title.id,
            direction: 'left',
            deckPosition: index,
            discoverySessionId: slot.sessionId,
            titleSnapshot: { genres: title.genres, language: title.language, kind: title.kind },
          });
        });
      }
      advanceFeed(index);
    },
    [acquireSlot, advanceFeed],
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      if (prev) events.trailerFeedUnmuted();
      else events.trailerFeedMuted();
      return !prev;
    });
  }, []);

  const [shareItem, setShareItem] = useState<{
    display: TitleDisplay;
    url: string | null;
    trailerUrl: string | null;
    titleId: string;
    title: Title;
  } | null>(null);

  const openShareCard = useCallback((title: Title) => {
    const display = toTitleDisplay(title);
    const links = titleShareLinks(title);
    events.titleShared({ titleId: title.id, hasImage: !!display.posterUrl });
    setShareItem({
      display,
      url: links.webUrl,
      trailerUrl: links.trailerUrl,
      titleId: title.id,
      title,
    });
  }, []);

  const openDetails = useCallback(
    (title: Title) => {
      router.push({ pathname: '/(app)/title/[id]', params: { id: title.id } });
    },
    [router],
  );

  const retryTrailer = useCallback((titleId: string) => {
    setErroredIds((prev) => {
      const next = { ...prev };
      delete next[titleId];
      return next;
    });
  }, []);

  const onPlaying = useCallback((title: Title) => {
    if (!playingSinceRef.current.has(title.id)) {
      playingSinceRef.current.set(title.id, Date.now());
    }
    if (!watchedTitleIdsRef.current.has(title.id)) {
      watchedTitleIdsRef.current.add(title.id);
      void recordTasteRef.current('watch_trailer', title);
      events.trailerFeedStarted({ titleId: title.id });
    }
  }, []);

  const onPlayerError = useCallback((titleId: string, e: unknown) => {
    setErroredIds((prev) => ({ ...prev, [titleId]: true }));
    events.trailerFeedError({ titleId, error: String(e) });
  }, []);

  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    if (viewableItems.length > 0 && viewableItems[0]) {
      const index = viewableItems[0].index ?? 0;
      setActiveIndex(index);
    }
  }).current;

  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 80,
  }).current;

  // Footer ("all caught up" / loading) is not a viewable item, so detect it by
  // scroll position and stop the last trailer while the footer is on screen.
  const onMomentumScrollEnd = useCallback(
    (e: { nativeEvent: { contentOffset: { y: number } } }) => {
      const page = Math.round(e.nativeEvent.contentOffset.y / height);
      setScrollPage(page);
    },
    [height],
  );

  const getItemLayout = useCallback(
    (_data: ArrayLike<Title> | null | undefined, index: number) => ({
      length: height,
      offset: height * index,
      index,
    }),
    [height],
  );

  // Web: iframe gives no play signal (autoplay may be blocked), so count a
  // watch only after the trailer has been on screen for a few seconds.
  const activeTitle = titles[activeIndex];
  useEffect(() => {
    if (Platform.OS !== 'web' || atEnd || !activeTitle?.trailerKey) return;
    if (erroredIds[activeTitle.id] || watchedTitleIdsRef.current.has(activeTitle.id)) return;
    const timer = setTimeout(() => onPlaying(activeTitle), WEB_DWELL_MS);
    return () => clearTimeout(timer);
  }, [activeTitle, atEnd, erroredIds, onPlaying]);

  const bottomInset = insets.bottom;

  const renderItem = useCallback(
    ({ item, index }: { item: Title; index: number }) => (
      <TrailerPage
        item={item}
        index={index}
        isActive={index === activeIndex && !atEnd}
        muted={muted}
        errored={!!erroredIds[item.id]}
        liked={!!likedIds[item.id]}
        width={width}
        height={height}
        bottomInset={bottomInset}
        onLike={handleLike}
        onPass={handlePass}
        onShare={openShareCard}
        onToggleMute={toggleMute}
        onOpenDetails={openDetails}
        onRetry={retryTrailer}
        onSkip={advanceFeed}
        onPlaying={onPlaying}
        onEnded={advanceFeed}
        onPlayerError={onPlayerError}
      />
    ),
    [
      activeIndex,
      atEnd,
      muted,
      erroredIds,
      likedIds,
      width,
      height,
      bottomInset,
      handleLike,
      handlePass,
      openShareCard,
      toggleMute,
      openDetails,
      retryTrailer,
      advanceFeed,
      onPlaying,
      onPlayerError,
    ],
  );

  const handleRetry = () => {
    if (exclusionsError || !exclusionsReady) void refetchExclusions();
    if (tasteError) void refetchTaste();
    setHistoryTimedOut(false);
    setLoadTimedOut(false);
    setHistoryAttempt((n) => n + 1);
    void refetch();
  };

  const centered = {
    flex: 1,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    padding: 24,
    gap: 12,
  };

  const primaryBtn = {
    minHeight: 44,
    paddingHorizontal: 22,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: colors.accent,
    borderRadius: 12,
    marginTop: 10,
  };

  // Loading: poster-shaped skeleton (with a timeout path below).
  if (feedPending && !loadTimedOut) {
    return (
      <Screen scroll={false}>
        <View style={{ flex: 1 }}>
          <TrailerSkeleton />
          <Text tone="dim" style={{ fontSize: 12, textAlign: 'center', paddingBottom: 24 }}>
            {t('trailers.loadingHint', 'Curating live trailers feed…')}
          </Text>
        </View>
      </Screen>
    );
  }

  // A failed background refetch/next-page must not replace a feed that already has cards.
  if (titles.length === 0) {
    // Real failure (network/server) or timeout.
    if (isError || loadTimedOut) {
      return (
        <Screen scroll={false}>
          <View style={centered}>
            <Text
              style={{
                fontFamily: fonts.display,
                fontSize: 24,
                color: colors.text,
                textAlign: 'center',
              }}
            >
              {t('trailers.errorTitle', "Couldn't load trailers")}
            </Text>
            <Text style={{ color: colors.textMuted, textAlign: 'center', lineHeight: 20 }}>
              {t('trailers.errorHint', 'Make sure your network is connected and try again.')}
            </Text>
            <Pressable accessibilityRole="button" onPress={handleRetry} style={primaryBtn}>
              <Text style={{ color: colors.onAccent, fontFamily: fonts.bodyBold }}>
                {t('common.retry', 'Retry')}
              </Text>
            </Pressable>
          </View>
        </Screen>
      );
    }
    // Feed exhausted / everything filtered out: not a network problem.
    return (
      <Screen scroll={false}>
        <View style={centered}>
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 24,
              color: colors.text,
              textAlign: 'center',
            }}
          >
            {t('trailers.emptyTitle', "You're all caught up")}
          </Text>
          <Text style={{ color: colors.textMuted, textAlign: 'center', lineHeight: 20 }}>
            {t(
              'trailers.emptyHint',
              'No new trailers match your filters right now. Swipe through the deck for more picks.',
            )}
          </Text>
          <Pressable accessibilityRole="button" onPress={goBack} style={primaryBtn}>
            <Text style={{ color: colors.onAccent, fontFamily: fonts.bodyBold }}>
              {t('trailers.emptyCta', 'Back to the deck')}
            </Text>
          </Pressable>
          {hasNextPage ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                autoPullsRef.current = 0;
                setPullCapped(false);
                maybeFetchMore();
              }}
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 }}
            >
              <Text style={{ color: colors.textMuted, fontFamily: fonts.bodySemi }}>
                {t('trailers.loadMore', 'Look for more')}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </Screen>
    );
  }

  const footer = (
    <View
      style={{
        width,
        height,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        gap: 12,
        backgroundColor: colors.bg,
      }}
    >
      {hasNextPage && isFetchingNextPage ? (
        <ActivityIndicator color={colors.accent} />
      ) : hasNextPage ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            autoPullsRef.current = 0;
            setPullCapped(false);
            maybeFetchMore();
          }}
          style={primaryBtn}
        >
          <Text style={{ color: colors.onAccent, fontFamily: fonts.bodyBold }}>
            {t('trailers.loadMore', 'Look for more')}
          </Text>
        </Pressable>
      ) : (
        <>
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 24,
              color: colors.text,
              textAlign: 'center',
            }}
          >
            {t('trailers.emptyTitle', "You're all caught up")}
          </Text>
          <Text style={{ color: colors.textMuted, textAlign: 'center', lineHeight: 20 }}>
            {t(
              'trailers.endHint',
              "That's every trailer for now. Check back soon or head to the deck.",
            )}
          </Text>
          <Pressable accessibilityRole="button" onPress={goBack} style={primaryBtn}>
            <Text style={{ color: colors.onAccent, fontFamily: fonts.bodyBold }}>
              {t('trailers.emptyCta', 'Back to the deck')}
            </Text>
          </Pressable>
        </>
      )}
    </View>
  );

  const headerTop = Math.max(16, insets.top);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View
        onLayout={onWrapperLayout}
        style={{ flex: 1, width, alignSelf: 'center', backgroundColor: colors.bg }}
      >
        {/* Paged Video/Trailer List */}
        <FlatList
          ref={listRef}
          data={titles}
          keyExtractor={(item) => item.id}
          pagingEnabled
          showsVerticalScrollIndicator={false}
          decelerationRate="fast"
          getItemLayout={getItemLayout}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig}
          onMomentumScrollEnd={onMomentumScrollEnd}
          onEndReached={maybeFetchMore}
          onEndReachedThreshold={3}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          windowSize={3}
          renderItem={renderItem}
          ListFooterComponent={footer}
        />

        {/* Floating Back Button Header */}
        <View
          style={{
            position: 'absolute',
            top: headerTop,
            left: 16,
            right: 16,
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            pointerEvents: 'box-none',
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('trailers.backA11y', 'Back to Discover')}
            hitSlop={12}
            onPress={goBack}
            style={({ pressed }) => ({
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: 'rgba(10,10,11,0.7)',
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.15)',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <ChevronLeft size={22} color={colors.text} strokeWidth={2.4} />
          </Pressable>

          <View
            style={{
              backgroundColor: 'rgba(10,10,11,0.6)',
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.08)',
            }}
          >
            <Text
              style={{
                fontFamily: fonts.bodyBold,
                fontSize: 11,
                color: colors.accent,
                letterSpacing: 0.5,
                textTransform: 'uppercase',
              }}
            >
              {t('trailers.title', 'Trailers')}
            </Text>
          </View>
        </View>

        {/* Saved / error toast with Undo */}
        {toast ? (
          <View
            accessibilityLiveRegion="polite"
            style={{
              position: 'absolute',
              top: headerTop + 56,
              left: 16,
              right: 16,
              alignItems: 'center',
              pointerEvents: 'box-none',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingLeft: 16,
                paddingRight: 6,
                minHeight: 44,
                borderRadius: 14,
                backgroundColor: 'rgba(20,20,22,0.94)',
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.12)',
              }}
            >
              <Text style={{ color: colors.text, fontFamily: fonts.bodySemi, fontSize: 13 }}>
                {toast.kind === 'saved'
                  ? t('trailers.savedToast', 'Saved to watchlist')
                  : toast.kind === 'limit'
                    ? t(
                        'trailers.limitToast',
                        "You've reached today's trailer picks. Come back later to save more.",
                      )
                    : t('trailers.saveFailedToast', "Couldn't save. Try again.")}
              </Text>
              {toast.kind === 'saved' ? (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={6}
                  onPress={() => {
                    undoLike(toast.titleId);
                    setToast(null);
                  }}
                  style={{
                    minHeight: 44,
                    minWidth: 56,
                    justifyContent: 'center',
                    paddingHorizontal: 10,
                  }}
                >
                  <Text style={{ color: colors.accent, fontFamily: fonts.bodyBold, fontSize: 13 }}>
                    {t('trailers.undo', 'Undo')}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* Swipe scroll signifier — top area, fades away after a few seconds */}
        {activeIndex === 0 && hintVisible && !toast && (
          <View
            style={{
              position: 'absolute',
              top: headerTop + 64,
              left: 0,
              right: 0,
              alignItems: 'center',
              pointerEvents: 'none',
              gap: 4,
            }}
          >
            <Text
              style={{
                fontSize: 11,
                fontFamily: fonts.bodyBold,
                color: 'rgba(255,255,255,0.6)',
                textTransform: 'uppercase',
                letterSpacing: 1.5,
              }}
            >
              {t('trailers.swipeUp', 'Swipe Up for Next')}
            </Text>
            <ChevronDown size={16} color="rgba(255,255,255,0.6)" style={{ marginTop: -2 }} />
          </View>
        )}
      </View>

      <ShareCardModal
        visible={!!shareItem}
        onClose={() => setShareItem(null)}
        display={shareItem?.display ?? null}
        shareUrl={shareItem?.url ?? null}
        trailerUrl={shareItem?.trailerUrl ?? null}
        onShared={() => {
          if (shareItem) void recordTasteRef.current('share_title', shareItem.title);
        }}
      />
    </View>
  );
}
