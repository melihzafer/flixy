import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, ChevronLeft, Heart, Play, Share2, Star, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import YoutubePlayer, { PLAYER_STATES } from 'react-native-youtube-iframe';

import { ActionButton } from '../../../src/components/ActionButton';
import { Screen } from '../../../src/components/Screen';
import { ShareCardModal } from '../../../src/components/ShareCardModal';
import { Text } from '../../../src/components/Text';
import { toTitleDisplay } from '../../../src/features/catalogue/display';
import { useTitle } from '../../../src/features/catalogue/hooks';
import { useProfile } from '../../../src/features/profile/hooks';
import { useRecordSwipe } from '../../../src/features/swipe/hooks';
import { TitleOpinion } from '../../../src/features/taste/TitleOpinion';
import { useRecordTasteEvent } from '../../../src/features/taste/hooks';
import { events } from '../../../src/features/telemetry/events';
import {
  useRemoveFromWatchlist,
  useRestoreToWatchlist,
  useSetPriority,
  useUnmarkWatched,
  useWatchlist,
} from '../../../src/features/watchlist/hooks';
import { FALLBACK_STREAMING_SERVICES } from '../../../src/lib/fallbackCatalogue';
import { titleShareLinks } from '../../../src/lib/share';
import { colors, fonts } from '../../../src/theme/tokens';

const SYNOPSIS_COLLAPSED_LINES = 5;
const SYNOPSIS_LONG_THRESHOLD = 240;
const CAST_LIMIT = 12;
const FEEDBACK_MS = 4000;

type Feedback = { message: string; undo?: { id: string; titleId: string } };

/** Skorlar locale'e gore formatlanir (tr: "7,5"); Intl yoksa toFixed'e duser. */
function formatScore(value: number, language: string): string {
  try {
    return new Intl.NumberFormat(language, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return value.toFixed(1);
  }
}

export default function TitleDetail() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: title, isLoading, isError, error, refetch } = useTitle(id ?? null);
  const recordSwipe = useRecordSwipe();
  const recordTasteEvent = useRecordTasteEvent();
  const removeFromWatchlist = useRemoveFromWatchlist();
  const restoreToWatchlist = useRestoreToWatchlist();
  const setPriority = useSetPriority();
  const unmarkWatched = useUnmarkWatched();
  const { allEntries } = useWatchlist('all');
  const { data: profile } = useProfile();
  const { width: screenWidth } = useWindowDimensions();
  const [showShareCard, setShowShareCard] = useState(false);
  const [trailerStarted, setTrailerStarted] = useState(false);
  const [trailerPlaying, setTrailerPlaying] = useState(false);
  const [trailerPlayerError, setTrailerPlayerError] = useState(false);
  const [trailerOpenError, setTrailerOpenError] = useState(false);
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [override, setOverride] = useState<{
    saved?: boolean;
    top?: boolean;
    seen?: boolean;
  }>({});

  const titleId = title?.id;

  // Watchlist uyeligi: ekrandaki aksiyonlar mevcut durumu yansitir.
  const watchEntry = titleId
    ? (allEntries.find((entry) => entry.item.titleId === titleId)?.item ?? null)
    : null;
  const entrySignature = `${watchEntry?.id ?? ''}|${watchEntry?.priority ?? ''}|${
    watchEntry?.watchedAt ?? ''
  }`;
  // Sunucu/yerel veri gercek duruma ulasinca iyimser (optimistic) gecici durumu birak.
  // biome-ignore lint/correctness/useExhaustiveDependencies: imza degisince sifirlanir
  useEffect(() => {
    setOverride({});
  }, [entrySignature]);

  const isSaved = override.saved ?? (!!watchEntry && !watchEntry.watchedAt);
  const isTop = override.top ?? watchEntry?.priority === 'top';
  const isSeen = override.seen ?? !!watchEntry?.watchedAt;

  const showFeedback = useCallback((next: Feedback) => {
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    setFeedback(next);
    feedbackTimer.current = setTimeout(() => setFeedback(null), FEEDBACK_MS);
  }, []);
  useEffect(
    () => () => {
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    },
    [],
  );

  // Taste olaylari yalniz baslik id'si degisince tetiklenir; refetch'te title
  // nesnesi degisse bile 'open_details' tekrar sayilmaz.
  const titleRef = useRef(title);
  titleRef.current = title;
  const recordTasteEventRef = useRef(recordTasteEvent);
  recordTasteEventRef.current = recordTasteEvent;

  useEffect(() => {
    if (id) events.detailViewed(id);
  }, [id]);

  useEffect(() => {
    const current = titleRef.current;
    if (titleId && current) void recordTasteEventRef.current('open_details', current);
  }, [titleId]);

  useEffect(() => {
    const current = titleRef.current;
    if (titleId && current && !current.trailerKey) {
      events.detailTrailerMissing({
        titleId: current.id,
        tmdbId: current.tmdbId,
        kind: current.kind,
      });
    }
  }, [titleId]);

  const topOffset = Math.max(16, insets.top, StatusBar.currentHeight ?? 0) + 12;

  const handleBack = () => {
    // router.back() is a no-op when there is no history (e.g. opened from a
    // notification deep link or as the first route), which would strand the
    // user on this screen. Fall back to the deck in that case.
    if (router.canGoBack()) router.back();
    else router.replace('/(app)');
  };

  const backButton = (
    <Pressable
      onPress={handleBack}
      testID="detail-back-button"
      style={({ pressed }) => ({
        position: 'absolute',
        top: topOffset,
        left: 16,
        zIndex: 99,
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: pressed ? 'rgba(10,10,11,0.9)' : 'rgba(10,10,11,0.72)',
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.3)',
        alignItems: 'center',
        justifyContent: 'center',
      })}
      accessibilityRole="button"
      accessibilityLabel={t('common.back', 'Back')}
    >
      <ChevronLeft size={20} color={colors.text} strokeWidth={2.2} />
    </Pressable>
  );

  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Screen scroll={false}>
          <View
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              tone="muted"
              style={{ fontFamily: fonts.bodyMedium, fontSize: 14 }}
              accessibilityLiveRegion="polite"
            >
              {t('common.loading')}
            </Text>
          </View>
        </Screen>
        {backButton}
      </View>
    );
  }

  if (isError || !title) {
    // 404 / bilinmeyen id: baglanti hatasi degil, baslik yok.
    const status = (error as { status?: number } | null)?.status;
    const notFound = status === 404 || (!isError && !title);
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Screen scroll={false}>
          <View
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 14,
              padding: 24,
            }}
          >
            <Text
              style={{
                color: colors.text,
                fontFamily: fonts.bodySemi,
                fontSize: 16,
                textAlign: 'center',
              }}
              accessibilityRole="header"
            >
              {notFound
                ? t('detail.notFound', 'Not found')
                : t('detail.loadFailed', "Couldn't load this title")}
            </Text>
            <Text
              style={{
                color: colors.textMuted,
                fontFamily: fonts.body,
                fontSize: 13,
                textAlign: 'center',
                lineHeight: 19,
              }}
            >
              {notFound
                ? t(
                    'detail.notFoundHint',
                    'This title may have been removed or the link is out of date.',
                  )
                : t('detail.loadFailedHint', 'Check your connection and try again.')}
            </Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              {notFound ? null : (
                <Pressable
                  onPress={() => refetch()}
                  accessibilityRole="button"
                  accessibilityLabel={t('common.retry')}
                  testID="detail-retry-button"
                  style={({ pressed }) => ({
                    minHeight: 44,
                    justifyContent: 'center',
                    paddingHorizontal: 20,
                    backgroundColor: pressed ? colors.surface3 : colors.surface2,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: colors.border2,
                  })}
                >
                  <Text style={{ color: colors.text, fontFamily: fonts.bodySemi, fontSize: 13 }}>
                    {t('common.retry')}
                  </Text>
                </Pressable>
              )}
              <Pressable
                onPress={handleBack}
                accessibilityRole="button"
                accessibilityLabel={t('common.back', 'Back')}
                testID="detail-error-back-button"
                style={({ pressed }) => ({
                  minHeight: 44,
                  justifyContent: 'center',
                  paddingHorizontal: 20,
                  backgroundColor: pressed ? colors.surface3 : colors.surface2,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: colors.border2,
                })}
              >
                <Text style={{ color: colors.text, fontFamily: fonts.bodySemi, fontSize: 13 }}>
                  {t('common.back', 'Back')}
                </Text>
              </Pressable>
            </View>
          </View>
        </Screen>
        {backButton}
      </View>
    );
  }

  const display = toTitleDisplay(title);
  const isSeries = title.kind === 'tv';
  const typeLabel = isSeries ? t('detail.series', 'Series') : t('detail.movie', 'Movie');
  // i18next v3 JSON: tekil `key`, cogul `key_plural`. count === 1 icin default metin tekil.
  const seasonsLabel =
    isSeries && display.numberOfSeasons
      ? t('detail.seasonCount', {
          count: display.numberOfSeasons,
          defaultValue: display.numberOfSeasons === 1 ? '{{count}} season' : '{{count}} seasons',
        })
      : null;
  const episodesLabel =
    isSeries && display.numberOfEpisodes
      ? t('detail.episodeCount', {
          count: display.numberOfEpisodes,
          defaultValue: display.numberOfEpisodes === 1 ? '{{count}} episode' : '{{count}} episodes',
        })
      : null;
  const creditNames =
    title.kind === 'tv' ? display.creators : display.director ? [display.director] : [];
  const creditLabel =
    creditNames.length > 0
      ? `${
          isSeries ? t('detail.createdBy', 'Created by') : t('detail.directedBy', 'Dir.')
        } ${creditNames.join(', ')}`
      : null;
  const metaParts = [
    typeLabel,
    display.year?.toString(),
    isSeries ? seasonsLabel : display.runtime,
    isSeries ? episodesLabel : null,
    display.rating,
  ].filter((part): part is string => !!part);
  const serviceNameById = new Map(
    FALLBACK_STREAMING_SERVICES.map((service) => [service.id, service.name]),
  );

  const userRegion = profile?.region?.toUpperCase() ?? 'US';

  // Filter to user's region first
  const regionMatches = title.availability.filter((a) => a.region.toUpperCase() === userRegion);
  // Bolgede hicbir sonuc yoksa diger bolgeleri goster, ama acikca isaretle.
  const usingRegionFallback = regionMatches.length === 0 && title.availability.length > 0;
  const filteredAvailability = usingRegionFallback ? title.availability : regionMatches;

  // Deduplicate by serviceId + offerType (+ region when showing other regions)
  const availability: typeof title.availability = [];
  const seenKeys = new Set<string>();
  for (const offer of filteredAvailability) {
    const key = `${offer.serviceId}-${offer.offerType}${usingRegionFallback ? `-${offer.region}` : ''}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      availability.push(offer);
    }
  }
  const hasUnlinkedOffer = availability.some((offer) => !offer.deepLink);
  const offerLabel = (offerType: string) => t(`detail.offer.${offerType}`, offerType);

  const synopsisText = display.synopsis ?? null;
  const synopsisIsLong = !!synopsisText && synopsisText.length > SYNOPSIS_LONG_THRESHOLD;
  const castNames = display.cast.slice(0, CAST_LIMIT);

  const busy =
    recordSwipe.isPending ||
    removeFromWatchlist.isPending ||
    setPriority.isPending ||
    unmarkWatched.isPending ||
    restoreToWatchlist.isPending;

  const failFeedback = () =>
    showFeedback({
      message: t('detail.actionFailed', 'Something went wrong. Please try again.'),
    });

  const recordAction = (
    dir: 'left' | 'right' | 'up' | 'down',
    next: { saved?: boolean; top?: boolean; seen?: boolean },
    message: string,
  ) => {
    // genres feed the on-device taste signal; without them a detail-screen
    // Save/Pass taught the recommender nothing.
    recordSwipe.mutate(
      {
        titleId: title.id,
        direction: dir,
        deckPosition: 0,
        genres: title.genres,
      },
      {
        onSuccess: () => {
          setOverride((prev) => ({ ...prev, ...next }));
          showFeedback({ message });
        },
        onError: failFeedback,
      },
    );
  };

  const onPass = () => recordAction('left', {}, t('detail.feedback.passed', 'Passed'));

  const onNotInterested = () => {
    recordAction('left', {}, t('taste.hiddenForever', "Got it. You won't see this again."));
    void recordTasteEvent('not_interested', title);
  };

  const onSave = () => {
    if (isSaved && watchEntry) {
      // Zaten kayitli: ikinci dokunus listeden cikarir (geri alinabilir).
      const target = { id: watchEntry.id, titleId: watchEntry.titleId };
      removeFromWatchlist.mutate(target, {
        onSuccess: () => {
          setOverride((prev) => ({ ...prev, saved: false, top: false }));
          showFeedback({
            message: t('watchlist.removedToast', 'Removed from watchlist'),
            undo: target,
          });
        },
        onError: failFeedback,
      });
      return;
    }
    recordAction(
      'right',
      { saved: true, seen: false },
      t('detail.feedback.saved', 'Saved to your watchlist'),
    );
  };

  const onTop = () => {
    if (isTop && watchEntry) {
      setPriority.mutate(
        { id: watchEntry.id, titleId: watchEntry.titleId, priority: 'normal' },
        {
          onSuccess: () => {
            setOverride((prev) => ({ ...prev, top: false }));
            showFeedback({ message: t('detail.feedback.topRemoved', 'Removed from top picks') });
          },
          onError: failFeedback,
        },
      );
      return;
    }
    recordAction(
      'up',
      { saved: true, top: true, seen: false },
      t('detail.feedback.top', 'Marked as a top pick'),
    );
  };

  const onSeen = () => {
    if (isSeen && watchEntry) {
      unmarkWatched.mutate(
        { id: watchEntry.id, titleId: watchEntry.titleId },
        {
          onSuccess: () => {
            setOverride((prev) => ({ ...prev, seen: false }));
            showFeedback({ message: t('detail.feedback.unseen', 'Marked as not seen') });
          },
          onError: failFeedback,
        },
      );
      return;
    }
    recordAction(
      'down',
      { seen: true, saved: false, top: false },
      t('detail.feedback.seen', 'Marked as seen'),
    );
  };

  const handleUndoRemove = () => {
    const pending = feedback?.undo;
    if (!pending) return;
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    setFeedback(null);
    restoreToWatchlist.mutate(pending, {
      onSuccess: () => setOverride((prev) => ({ ...prev, saved: true })),
      onError: failFeedback,
    });
  };

  const openOnYouTube = async (url: string) => {
    setTrailerOpenError(false);
    try {
      await Linking.openURL(url);
    } catch {
      setTrailerOpenError(true);
    }
  };

  const openTrailer = async () => {
    if (!title.trailerKey) return;
    events.trailerOpened(title.id);
    void recordTasteEvent('watch_trailer', title);

    if (Platform.OS === 'web') {
      await openOnYouTube(`https://www.youtube.com/watch?v=${title.trailerKey}`);
      return;
    }

    // Native: oynatici (WebView) ancak kullanici dokununca yuklenir.
    setTrailerPlayerError(false);
    setTrailerStarted(true);
    setTrailerPlaying(true);
  };

  const searchTrailerOnYouTube = () => {
    const query = [display.title, display.year?.toString(), 'trailer'].filter(Boolean).join(' ');
    void openOnYouTube(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`);
  };

  const openAvailability = async (offer: (typeof title.availability)[number]) => {
    if (!offer.deepLink) return;
    events.availabilityOpened({
      titleId: title.id,
      serviceId: offer.serviceId,
      offerType: offer.offerType,
    });
    try {
      await Linking.openURL(offer.deepLink);
    } catch {
      showFeedback({
        message: t('detail.openServiceError', "Can't open {{service}} right now.", {
          service: serviceNameById.get(offer.serviceId) ?? offer.serviceId,
        }),
      });
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  };

  const shareLinks = titleShareLinks(title);

  const openShareCard = () => {
    events.titleShared({ titleId: title.id, hasImage: !!display.posterUrl });
    setShowShareCard(true);
  };

  const playerWidth = Math.min(screenWidth, 720) - 28;
  const trailerPosterUrl = display.backdropUrl ?? display.posterUrl;
  const trailerButtonStyle = {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentDim,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  } as const;

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: '#0A0A0B',
      }}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          { paddingBottom: insets.bottom + 32 },
          Platform.OS === 'web'
            ? { alignSelf: 'center', maxWidth: 720, width: '100%' as const }
            : null,
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.accent}
          />
        }
      >
        {/* Hero */}
        <View style={{ height: 280, position: 'relative' }}>
          <LinearGradient
            colors={display.gradient as unknown as readonly [string, string, string, string]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          />
          {display.posterUrl ? (
            <Image
              source={{ uri: display.posterUrl }}
              contentFit="cover"
              transition={180}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                opacity: 0.72,
              }}
            />
          ) : null}
          <LinearGradient
            colors={['transparent', 'rgba(10,10,11,0.75)', '#0A0A0B']}
            style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '100%' }}
          />
          <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: 14, gap: 3 }}>
            <Text
              style={{
                fontFamily: fonts.display,
                fontSize: 24,
                color: colors.text,
                lineHeight: 26,
              }}
              numberOfLines={2}
              accessibilityRole="header"
            >
              {display.title}
            </Text>
            <Text
              numberOfLines={2}
              style={{
                fontSize: 12,
                color: 'rgba(245,245,240,0.75)',
              }}
            >
              {metaParts.join(' · ')}
            </Text>
            {creditLabel ? (
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 12,
                  color: 'rgba(245,245,240,0.75)',
                }}
              >
                {creditLabel}
              </Text>
            ) : null}
          </View>
        </View>

        {/* Action row */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            paddingHorizontal: 14,
            paddingTop: 12,
            paddingBottom: 8,
          }}
        >
          <ActionButton
            Icon={X}
            label={t('deck.actionPass', 'Pass')}
            accessibilityLabel={t('detail.a11y.pass', 'Pass this title')}
            tone="pass"
            size={48}
            iconSize={20}
            testID="detail-pass-button"
            onPress={onPass}
            disabled={busy}
            showLabel
          />
          <ActionButton
            Icon={Heart}
            label={isSaved ? t('detail.saved', 'Saved') : t('deck.actionSave', 'Save')}
            accessibilityLabel={
              isSaved
                ? t('detail.a11y.unsave', 'Saved. Tap to remove from your watchlist')
                : t('detail.a11y.save', 'Save this title')
            }
            tone="save"
            size={54}
            iconSize={23}
            testID="detail-save-button"
            onPress={onSave}
            disabled={busy}
            selected={isSaved}
            showLabel
          />
          <ActionButton
            Icon={Star}
            label={t('deck.actionTop', 'Top')}
            accessibilityLabel={
              isTop
                ? t('detail.a11y.untop', 'Top pick. Tap to remove')
                : t('detail.a11y.top', 'Mark this title as a top pick')
            }
            tone="top"
            size={48}
            iconSize={20}
            testID="detail-top-button"
            onPress={onTop}
            disabled={busy}
            selected={isTop}
            showLabel
          />
          <ActionButton
            Icon={Check}
            label={t('deck.actionSeen', 'Seen')}
            accessibilityLabel={
              isSeen
                ? t('detail.a11y.unseen', 'Seen. Tap to mark as not seen')
                : t('detail.a11y.seen', 'Mark this title as seen')
            }
            tone="seen"
            size={48}
            iconSize={20}
            testID="detail-seen-button"
            onPress={onSeen}
            disabled={busy}
            selected={isSeen}
            showLabel
          />
        </View>

        {!isSeen && !isSaved ? (
          <Pressable
            testID="detail-not-interested-button"
            accessibilityRole="button"
            onPress={onNotInterested}
            disabled={busy}
            style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ fontSize: 13, color: colors.textMuted, fontFamily: fonts.bodySemi }}>
              {t('taste.notInterested', 'Not interested')}
            </Text>
          </Pressable>
        ) : null}

        {isSeen && title ? (
          <TitleOpinion
            titleId={title.id}
            title={display.title}
            reaction={watchEntry?.reaction}
            rating={watchEntry?.rating}
            crowdRating={title.imdbRating}
          />
        ) : null}

        {/* Body */}
        <View style={{ paddingHorizontal: 14 }}>
          {/* Scores */}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <ScorePill
              value={display.score != null ? formatScore(display.score, i18n.language) : '—'}
              label={t('detail.imdb', 'IMDb')}
              color={colors.accent}
              naLabel={t('detail.scoreUnavailable', 'not available')}
            />
            <ScorePill
              value={display.rt ? `${display.rt}%` : '—'}
              label={t('detail.rtScore', 'RT Score')}
              color="#fa4a2c"
              naLabel={t('detail.scoreUnavailable', 'not available')}
            />
            <ScorePill
              value={display.genres[0] ?? '—'}
              label={t('detail.genre', 'Genre')}
              color={colors.text}
              naLabel={t('detail.scoreUnavailable', 'not available')}
              small
            />
          </View>

          {/* Synopsis */}
          <SectionLabel>{t('detail.synopsis', 'Synopsis')}</SectionLabel>
          <Text
            numberOfLines={synopsisExpanded ? undefined : SYNOPSIS_COLLAPSED_LINES}
            style={{
              fontSize: 13,
              color: 'rgba(245,245,240,0.65)',
              lineHeight: 20,
              fontFamily: fonts.body,
            }}
          >
            {synopsisText ?? t('detail.noSynopsis', 'No synopsis available.')}
          </Text>
          {synopsisIsLong ? (
            <Pressable
              onPress={() => setSynopsisExpanded((v) => !v)}
              accessibilityRole="button"
              accessibilityState={{ expanded: synopsisExpanded }}
              testID="detail-synopsis-toggle"
              hitSlop={8}
              style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}
            >
              <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.accent }}>
                {synopsisExpanded ? t('detail.less', 'Less') : t('detail.more', 'More')}
              </Text>
            </Pressable>
          ) : null}

          <SectionLabel>{t('detail.trailer', 'Trailer')}</SectionLabel>
          {title.trailerKey ? (
            <View style={{ marginTop: 8 }}>
              {Platform.OS === 'web' ? (
                <>
                  <Pressable
                    onPress={() => void openTrailer()}
                    testID="detail-trailer-button"
                    accessibilityRole="button"
                    accessibilityLabel={t('detail.watchOnYouTube')}
                    style={trailerButtonStyle}
                  >
                    <Play size={13} color={colors.accent} strokeWidth={2.2} />
                    <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text }}>
                      {t('detail.watchOnYouTube')}
                    </Text>
                  </Pressable>
                  {trailerOpenError ? (
                    <Text
                      style={{
                        marginTop: 7,
                        color: colors.left,
                        fontFamily: fonts.body,
                        fontSize: 12,
                        textAlign: 'center',
                      }}
                    >
                      {t('detail.trailerOpenError')}
                    </Text>
                  ) : null}
                </>
              ) : trailerPlayerError ? (
                <>
                  <Text
                    style={{
                      marginBottom: 8,
                      color: colors.textMuted,
                      fontFamily: fonts.body,
                      fontSize: 12,
                    }}
                  >
                    {t('detail.trailerPlayError', "The trailer couldn't be played here.")}
                  </Text>
                  <Pressable
                    onPress={() =>
                      void openOnYouTube(`https://www.youtube.com/watch?v=${title.trailerKey}`)
                    }
                    testID="detail-trailer-button"
                    accessibilityRole="button"
                    accessibilityLabel={t('detail.watchOnYouTube')}
                    style={trailerButtonStyle}
                  >
                    <Play size={13} color={colors.accent} strokeWidth={2.2} />
                    <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text }}>
                      {t('detail.watchOnYouTube')}
                    </Text>
                  </Pressable>
                  {trailerOpenError ? (
                    <Text
                      style={{
                        marginTop: 7,
                        color: colors.left,
                        fontFamily: fonts.body,
                        fontSize: 12,
                        textAlign: 'center',
                      }}
                    >
                      {t('detail.trailerOpenError')}
                    </Text>
                  ) : null}
                </>
              ) : trailerStarted ? (
                <YoutubePlayer
                  videoId={title.trailerKey}
                  height={Math.round(playerWidth * (9 / 16))}
                  width={playerWidth}
                  play={trailerPlaying}
                  forceAndroidAutoplay
                  initialPlayerParams={{ preventFullScreen: false }}
                  onChangeState={(state: PLAYER_STATES) => {
                    if (state === PLAYER_STATES.PLAYING) setTrailerPlaying(true);
                    else if (state === PLAYER_STATES.PAUSED || state === PLAYER_STATES.ENDED)
                      setTrailerPlaying(false);
                  }}
                  onError={() => {
                    setTrailerPlaying(false);
                    setTrailerStarted(false);
                    setTrailerPlayerError(true);
                  }}
                  webViewStyle={{ borderRadius: 12, overflow: 'hidden' }}
                />
              ) : (
                <Pressable
                  onPress={() => void openTrailer()}
                  testID="detail-trailer-button"
                  accessibilityRole="button"
                  accessibilityLabel={t('detail.playTrailer', 'Play trailer')}
                  style={{
                    width: playerWidth,
                    height: Math.round(playerWidth * (9 / 16)),
                    borderRadius: 12,
                    overflow: 'hidden',
                    backgroundColor: colors.surface2,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {trailerPosterUrl ? (
                    <Image
                      source={{ uri: trailerPosterUrl }}
                      contentFit="cover"
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        opacity: 0.7,
                      }}
                    />
                  ) : null}
                  <View
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: 28,
                      backgroundColor: 'rgba(10,10,11,0.7)',
                      borderWidth: 1.5,
                      borderColor: colors.accentBorder,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Play size={22} color={colors.accent} strokeWidth={2.2} />
                  </View>
                </Pressable>
              )}
            </View>
          ) : (
            <View style={{ marginTop: 8, gap: 8 }}>
              <Text style={{ fontSize: 12, color: colors.textMuted, fontFamily: fonts.body }}>
                {t('detail.trailerMissing', 'No trailer on file yet.')}
              </Text>
              <Pressable
                onPress={searchTrailerOnYouTube}
                testID="detail-trailer-search-button"
                accessibilityRole="button"
                accessibilityLabel={t('detail.searchTrailer', 'Search trailer on YouTube')}
                style={trailerButtonStyle}
              >
                <Play size={13} color={colors.accent} strokeWidth={2.2} />
                <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text }}>
                  {t('detail.searchTrailer', 'Search trailer on YouTube')}
                </Text>
              </Pressable>
              {trailerOpenError ? (
                <Text
                  style={{
                    color: colors.left,
                    fontFamily: fonts.body,
                    fontSize: 12,
                    textAlign: 'center',
                  }}
                >
                  {t('detail.trailerOpenError')}
                </Text>
              ) : null}
            </View>
          )}

          {/* Cast */}
          <SectionLabel>{t('detail.cast', 'Cast')}</SectionLabel>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 7, paddingBottom: 2 }}
          >
            {castNames.length > 0 ? (
              castNames.map((c) => (
                <View
                  key={c}
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.05)',
                    borderRadius: 7,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      color: 'rgba(245,245,240,0.6)',
                      fontFamily: fonts.body,
                    }}
                  >
                    {c}
                  </Text>
                </View>
              ))
            ) : (
              <Text style={{ fontSize: 12, color: colors.textMuted }}>
                {t('detail.castEmpty', 'Cast details are not available yet.')}
              </Text>
            )}
          </ScrollView>

          {/* Availability */}
          <SectionLabel>{t('detail.availability', 'Where to watch')}</SectionLabel>
          {usingRegionFallback ? (
            <Text
              style={{
                fontSize: 12,
                color: colors.textMuted,
                fontFamily: fonts.body,
                marginBottom: 8,
              }}
            >
              {t(
                'detail.regionFallback',
                'Not available in your region ({{region}}) yet. Showing other regions.',
                { region: userRegion },
              )}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
            {availability.length > 0 ? (
              availability.map((offer) => {
                const disabled = !offer.deepLink;
                const serviceName = serviceNameById.get(offer.serviceId) ?? offer.serviceId;
                const regionSuffix = usingRegionFallback ? ` (${offer.region.toUpperCase()})` : '';
                return (
                  <Pressable
                    key={`${offer.serviceId}-${offer.offerType}-${offer.region}`}
                    onPress={() => openAvailability(offer)}
                    disabled={disabled}
                    testID={`detail-availability-${offer.serviceId}`}
                    accessibilityRole="button"
                    accessibilityLabel={t(
                      'detail.a11y.openService',
                      'Open {{service}} ({{offer}})',
                      {
                        service: `${serviceName}${regionSuffix}`,
                        offer: offerLabel(offer.offerType),
                      },
                    )}
                    accessibilityState={{ disabled }}
                    style={{
                      minHeight: 36,
                      paddingHorizontal: 11,
                      paddingVertical: 7,
                      borderRadius: 9,
                      backgroundColor: 'rgba(255,255,255,0.05)',
                      borderWidth: 1,
                      borderColor: disabled ? 'rgba(255,255,255,0.09)' : colors.accentBorder,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <Play
                      size={12}
                      color={disabled ? colors.textMuted : colors.accent}
                      strokeWidth={2.2}
                    />
                    <Text
                      style={{
                        fontSize: 12,
                        fontFamily: fonts.bodyMedium,
                        color: disabled ? colors.textMuted : colors.text,
                      }}
                    >
                      {serviceName} · {offerLabel(offer.offerType)}
                      {regionSuffix}
                    </Text>
                  </Pressable>
                );
              })
            ) : (
              <Text style={{ fontSize: 12, color: colors.textMuted }}>
                {t('detail.noAvailability', 'No availability for your region yet.')}
              </Text>
            )}
          </View>
          {hasUnlinkedOffer ? (
            <Text
              style={{
                fontSize: 11,
                color: colors.textDim,
                fontFamily: fonts.body,
                marginTop: 8,
              }}
            >
              {t('detail.noLinkHint', 'Greyed-out services have no direct link yet.')}
            </Text>
          ) : null}
        </View>
      </ScrollView>

      {backButton}

      <Pressable
        onPress={openShareCard}
        testID="detail-share-button"
        style={({ pressed }) => ({
          position: 'absolute',
          top: topOffset,
          right: 16,
          zIndex: 99,
          width: 44,
          height: 44,
          borderRadius: 22,
          backgroundColor: pressed ? 'rgba(255,77,28,0.9)' : colors.accent,
          borderWidth: 1.5,
          borderColor: colors.accentBorder,
          alignItems: 'center',
          justifyContent: 'center',
        })}
        accessibilityRole="button"
        accessibilityLabel={t('detail.share', 'Share this title with Flixy')}
      >
        <Share2 size={18} color={colors.onAccent} strokeWidth={2.4} />
      </Pressable>

      {feedback ? (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            left: 14,
            right: 14,
            bottom: insets.bottom + 16,
            zIndex: 100,
            alignItems: 'center',
          }}
        >
          <View
            accessibilityLiveRegion="polite"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
              maxWidth: 520,
              paddingHorizontal: 16,
              minHeight: 48,
              borderRadius: 12,
              backgroundColor: colors.surface3,
              borderWidth: 1,
              borderColor: colors.border2,
            }}
          >
            <Text
              style={{
                flexShrink: 1,
                color: colors.text,
                fontFamily: fonts.bodyMedium,
                fontSize: 13,
              }}
            >
              {feedback.message}
            </Text>
            {feedback.undo ? (
              <Pressable
                onPress={handleUndoRemove}
                accessibilityRole="button"
                testID="detail-undo-button"
                hitSlop={8}
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <Text style={{ color: colors.accent, fontFamily: fonts.bodySemi, fontSize: 13 }}>
                  {t('deck.undo', 'Undo')}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      <ShareCardModal
        visible={showShareCard}
        onClose={() => setShowShareCard(false)}
        display={display}
        shareUrl={shareLinks.webUrl}
        trailerUrl={shareLinks.trailerUrl}
        onShared={() => {
          if (title) void recordTasteEvent('share_title', title);
        }}
      />
    </View>
  );
}

function ScorePill({
  value,
  label,
  color,
  naLabel,
  small,
}: {
  value: string;
  label: string;
  color: string;
  naLabel: string;
  small?: boolean;
}) {
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${label}: ${value === '—' ? naLabel : value}`}
      style={{
        flex: 1,
        backgroundColor: 'rgba(255,255,255,0.05)',
        borderRadius: 10,
        padding: 9,
        alignItems: 'center',
      }}
    >
      <Text
        style={{
          fontSize: small ? 12 : 18,
          fontFamily: fonts.bodyBold,
          color,
          paddingTop: small ? 3 : 0,
        }}
      >
        {value}
      </Text>
      <Text
        style={{
          fontSize: 9,
          color: 'rgba(245,245,240,0.55)',
          textTransform: 'uppercase',
          letterSpacing: 0.8,
          marginTop: 2,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

function SectionLabel({ children }: { children: string }) {
  return (
    <Text
      style={{
        fontSize: 10,
        fontFamily: fonts.bodySemi,
        letterSpacing: 1.2,
        textTransform: 'uppercase',
        color: 'rgba(245,245,240,0.5)',
        marginTop: 14,
        marginBottom: 7,
      }}
    >
      {children}
    </Text>
  );
}
