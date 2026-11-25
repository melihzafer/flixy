import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Dices, SlidersHorizontal, Sparkles, Star, Users } from 'lucide-react-native';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, SectionList, View } from 'react-native';

import type { Title } from '@flixy/shared';
import { AppHeader } from '../../../src/components/AppHeader';
import { Button } from '../../../src/components/Button';
import { Screen } from '../../../src/components/Screen';
import { ShareCardModal } from '../../../src/components/ShareCardModal';
import { Text } from '../../../src/components/Text';
import { UndoSnackbar, useSnackbarQueue } from '../../../src/components/UndoSnackbar';
import { type TitleDisplay, toTitleDisplay } from '../../../src/features/catalogue/display';
import { useProfile } from '../../../src/features/profile/hooks';
import { RatingSheet } from '../../../src/features/taste/RatingSheet';
import { useRecordTasteEvent } from '../../../src/features/taste/hooks';
import {
  RouletteModal,
  useRoulette,
} from '../../../src/features/watchlist/components/RouletteModal';
import {
  type RowAction,
  RowActionSheet,
} from '../../../src/features/watchlist/components/RowActionSheet';
import { WatchlistFilterSheet } from '../../../src/features/watchlist/components/WatchlistFilterSheet';
import {
  UnresolvedRow,
  WatchlistRow,
} from '../../../src/features/watchlist/components/WatchlistRow';
import {
  type WatchlistEntry,
  type WatchlistFilter,
  useMarkWatched,
  useRemoveFromWatchlist,
  useRestoreToWatchlist,
  useSetOpinion,
  useSetPriority,
  useUnmarkWatched,
  useWatchlist,
} from '../../../src/features/watchlist/hooks';
import {
  type TypeFilter,
  type ValidEntry,
  type WatchlistSort,
  buildRoulettePool,
  buildWatchlistView,
  countActiveFilters,
} from '../../../src/features/watchlist/watchlistView';
import { track } from '../../../src/lib/analytics';
import { FALLBACK_STREAMING_SERVICES } from '../../../src/lib/fallbackCatalogue';
import { titleShareLinks } from '../../../src/lib/share';
import { colors, fonts } from '../../../src/theme/tokens';

const FILTERS: { id: WatchlistFilter; label: string }[] = [
  { id: 'all', label: 'watchlist.filter.all' },
  { id: 'top', label: 'watchlist.filter.top' },
  { id: 'watched', label: 'watchlist.filter.watched' },
];

// "Together" kartindaki pick sayisi planner varsayilaniyla (useState(5)) ayni tutulur.
const DEFAULT_PICK_BUDGET = 5;

// Bu sayidan fazla kayit varsa karar blogu tek satira iner (liste daha cok yer alir).
const COMPACT_DECISION_THRESHOLD = 8;

type ListRow = { kind: 'entry'; entry: ValidEntry } | { kind: 'unresolved'; entry: WatchlistEntry };
type ListSection = {
  key: 'top' | 'norm' | 'watched' | 'unresolved';
  title: string;
  data: ListRow[];
};

export default function WatchlistScreen() {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<WatchlistFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [sort, setSort] = useState<WatchlistSort>('recent');
  const [genreFilter, setGenreFilter] = useState<Set<string>>(new Set());
  const [serviceFilter, setServiceFilter] = useState<Set<string>>(new Set());
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [actionEntry, setActionEntry] = useState<ValidEntry | null>(null);
  // `queue` = rapid-rate mode: saving jumps to the next unrated title.
  const [rateTarget, setRateTarget] = useState<{ entry: ValidEntry; queue: boolean } | null>(null);
  const setOpinion = useSetOpinion();
  const recordTasteEvent = useRecordTasteEvent();
  const openRating = useCallback((entry: ValidEntry) => setRateTarget({ entry, queue: false }), []);
  const [shareItem, setShareItem] = useState<{
    display: TitleDisplay;
    url: string;
    trailerUrl: string | null;
    title: ValidEntry['title'];
  } | null>(null);
  const { entries, counts, isLoading, isError, refetch } = useWatchlist(filter);
  const queryClient = useQueryClient();
  // The hook's refetch only reloads the saved rows; title details failures need their own retry.
  const retryAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['titles', 'byIds'] });
    void refetch();
  };
  const markWatched = useMarkWatched();
  const unmarkWatched = useUnmarkWatched();
  const removeFromWatchlist = useRemoveFromWatchlist();
  const restoreToWatchlist = useRestoreToWatchlist();
  const setPriority = useSetPriority();

  // Geri alinabilir islemler (remove, watched, top) icin kuyruklu snackbar:
  // ust uste iki islem yapilirsa ikisi de geri alinabilir kalir.
  const { items: snackbarItems, push: pushSnackbar, dismiss: dismissSnackbar } = useSnackbarQueue();
  const notify = useCallback(
    (message: string, action?: { label: string; run: () => void }) =>
      pushSnackbar(action ? { kind: 'notice', message, action } : { kind: 'notice', message }),
    [pushSnackbar],
  );

  // mutateAsync: ust uste yapilan islemlerde her cagrinin kendi sonucu islenir
  // (mutate'in per-call callback'leri yalnizca son cagri icin calisir).
  const runMutation = async (
    run: () => Promise<unknown>,
    onDone: () => void,
    failMessage: string,
  ) => {
    try {
      await run();
    } catch {
      notify(failMessage);
      return;
    }
    onDone();
  };
  const actionFailed = t('watchlist.actionFailed', "Couldn't save that. Please try again.");
  const undoFailed = t('watchlist.undoFailed', "Couldn't restore that title.");
  const undoLabel = t('watchlist.undo', 'Undo');

  const handleRemove = (entry: { item: { id: string; titleId: string } }) => {
    const target = { id: entry.item.id, titleId: entry.item.titleId };
    void runMutation(
      () => removeFromWatchlist.mutateAsync(target),
      () => {
        track('watchlist_row_action', { action: 'remove' });
        pushSnackbar({
          kind: 'undo',
          message: t('watchlist.removedToast', 'Removed from watchlist'),
          action: {
            label: undoLabel,
            run: () => {
              restoreToWatchlist.mutateAsync(target).catch(() => notify(undoFailed));
            },
          },
        });
      },
      t('watchlist.removeFailed', "Couldn't remove that title. Please try again."),
    );
  };

  const handleToggleWatched = (entry: ValidEntry) => {
    const target = { id: entry.item.id, titleId: entry.item.titleId };
    const wasWatched = !!entry.item.watchedAt;
    void runMutation(
      () => (wasWatched ? unmarkWatched.mutateAsync(target) : markWatched.mutateAsync(target)),
      () => {
        track('watchlist_row_action', { action: 'mark_watched', watched: wasWatched ? 1 : 0 });
        pushSnackbar({
          kind: 'undo',
          message: wasWatched
            ? t('watchlist.unwatchedToast', 'Moved back to your saved titles')
            : t('watchlist.watchedToast', 'Marked as watched'),
          action: {
            label: undoLabel,
            run: () => {
              (wasWatched ? markWatched : unmarkWatched)
                .mutateAsync(target)
                .catch(() => notify(undoFailed));
            },
          },
        });
      },
      actionFailed,
    );
  };

  const handleTogglePriority = (entry: ValidEntry) => {
    const target = { id: entry.item.id, titleId: entry.item.titleId };
    const wasTop = entry.item.priority === 'top';
    void runMutation(
      () => setPriority.mutateAsync({ ...target, priority: wasTop ? 'normal' : 'top' }),
      () => {
        track('watchlist_row_action', {
          action: 'mark_top',
          watched: entry.item.watchedAt ? 1 : 0,
        });
        pushSnackbar({
          kind: 'undo',
          message: wasTop
            ? t('watchlist.topOffToast', 'Removed from top picks')
            : t('watchlist.topOnToast', 'Added to top picks'),
          action: {
            label: undoLabel,
            run: () => {
              setPriority
                .mutateAsync({ ...target, priority: wasTop ? 'top' : 'normal' })
                .catch(() => notify(undoFailed));
            },
          },
        });
      },
      actionFailed,
    );
  };

  const openShare = (title: Title) => {
    const display = toTitleDisplay(title);
    const links = titleShareLinks(title);
    track('watchlist_row_action', { action: 'share' });
    setShareItem({
      display,
      url: links.webUrl,
      trailerUrl: links.trailerUrl,
      title,
    });
  };

  const runRowAction = (action: RowAction, entry: ValidEntry) => {
    setActionEntry(null);
    if (action === 'mark_watched') handleToggleWatched(entry);
    else if (action === 'mark_top') handleTogglePriority(entry);
    else if (action === 'remove') handleRemove(entry);
    else openShare(entry.title);
  };

  const viewFilters = useMemo(
    () => ({ typeFilter, genreFilter, serviceFilter, sort }),
    [typeFilter, genreFilter, serviceFilter, sort],
  );
  const view = useMemo(() => buildWatchlistView(entries, viewFilters), [entries, viewFilters]);
  const advancedFilterCount = countActiveFilters(viewFilters);

  // Servis chip'leri: katalogdan ad, kullanicinin bolgesine gore sinirli liste.
  // Secili (aktif) bir servis bolge disi olsa bile gorunur kalir ki kaldirilabilsin.
  const { data: profile } = useProfile();
  const serviceNames = useMemo(
    () => new Map(FALLBACK_STREAMING_SERVICES.map((s) => [s.id, s.name])),
    [],
  );
  const sheetServices = useMemo(() => {
    const region = profile?.region;
    const regional = new Set(
      FALLBACK_STREAMING_SERVICES.filter((s) => !region || s.regions.includes(region)).map(
        (s) => s.id,
      ),
    );
    return view.availableServices.filter((id) => regional.has(id) || serviceFilter.has(id));
  }, [view.availableServices, profile?.region, serviceFilter]);
  // Sort tek basina sonuc gizlemez; "eslesme yok" durumu yalnizca gizleyen filtrelerle.
  const hidingFilters = typeFilter !== 'all' || genreFilter.size > 0 || serviceFilter.size > 0;

  // Hepsini sifirla: durum chip'i, tur, genre, servis ve siralama.
  const resetAllFilters = () => {
    setFilter('all');
    setTypeFilter('all');
    setGenreFilter(new Set());
    setServiceFilter(new Set());
    setSort('recent');
  };

  // Streaming Roulette: durum + zamanlayici useRoulette icinde.
  const roulette = useRoulette();
  const closeRoulette = roulette.close;

  const toggleGenre = (genre: string) =>
    setGenreFilter((current) => {
      const next = new Set(current);
      if (next.has(genre)) next.delete(genre);
      else next.add(genre);
      return next;
    });
  const toggleService = (serviceId: string) =>
    setServiceFilter((current) => {
      const next = new Set(current);
      if (next.has(serviceId)) next.delete(serviceId);
      else next.add(serviceId);
      return next;
    });

  const startRoulette = () => {
    roulette.clearTimer();
    // Havuz, ekranda gorunen (tum filtrelerden gecen) izlenmemis basliklardir.
    const pool = buildRoulettePool(view.validEntries);

    if (pool.length === 0) {
      // Modal aciksa (Spin Again) havuz bosaldiysa kapat, bildirim gorunsun.
      closeRoulette();
      const showAll = { label: t('watchlist.showAll', 'Show all'), run: resetAllFilters };
      if (filter === 'watched') {
        notify(
          t(
            'watchlist.rouletteEmptyWatched',
            'Roulette picks from titles you have not watched yet. Switch to All to spin.',
          ),
          showAll,
        );
      } else if (advancedFilterCount > 0 || filter === 'top') {
        notify(t('watchlist.rouletteNoMatch', 'No unwatched titles match your filters.'), showAll);
      } else if (counts.all > 0) {
        notify(
          t(
            'watchlist.rouletteAllWatched',
            'You have watched everything you saved. Add more titles to spin.',
          ),
        );
      } else {
        notify(t('watchlist.rouletteEmpty', 'Add some titles to your watchlist first!'));
      }
      return;
    }

    roulette.spin(pool);
  };

  const openTitle = useCallback((entry: ValidEntry) => {
    router.push({ pathname: '/(app)/title/[id]', params: { id: entry.title.id } });
  }, []);

  const sections = useMemo<ListSection[]>(() => {
    const toRows = (list: ValidEntry[]): ListRow[] =>
      list.map((entry) => ({ kind: 'entry', entry }));
    const all: ListSection[] = [
      { key: 'top', title: t('watchlist.sectionTop', 'Top Picks'), data: toRows(view.top) },
      {
        key: 'norm',
        title:
          view.top.length > 0
            ? t('watchlist.sectionWatchlist', 'Watchlist')
            : t('watchlist.sectionSaved', 'Saved'),
        data: toRows(view.norm),
      },
      {
        key: 'watched',
        title: t('watchlist.sectionWatched', 'Watched'),
        data: toRows(view.watched),
      },
      {
        key: 'unresolved',
        title: t('watchlist.sectionUnresolved', 'Unavailable'),
        data: view.unresolved.map((entry): ListRow => ({ kind: 'unresolved', entry })),
      },
    ];
    return all.filter((s) => s.data.length > 0);
  }, [view, t]);

  if (isLoading) {
    return (
      <Screen scroll={false}>
        <AppHeader title={t('watchlist.title')} />
        <WatchlistSkeleton
          label={t('common.loading')}
          hint={t('watchlist.loadingHint', 'Syncing your saved titles…')}
        />
      </Screen>
    );
  }

  if (isError) {
    return (
      <Screen scroll={false}>
        <View
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 }}
        >
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 24,
              color: colors.text,
              textAlign: 'center',
            }}
          >
            {t('watchlist.errorTitle', 'Watchlist did not load')}
          </Text>
          <Text style={{ color: colors.textMuted, textAlign: 'center', lineHeight: 20 }}>
            {t(
              'watchlist.errorHint',
              'Check your connection and try again. Your saved titles are kept on your account.',
            )}
          </Text>
          <Button
            label={t('common.retry')}
            accessibilityLabel={t('watchlist.retry', 'Retry loading watchlist')}
            fullWidth={false}
            style={{ minWidth: 180, marginTop: 8 }}
            onPress={retryAll}
          />
        </View>
      </Screen>
    );
  }

  const compactDecision = counts.all > COMPACT_DECISION_THRESHOLD;

  const listHeader = (
    <>
      <AppHeader
        title={t('watchlist.title')}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {entries.length > 0 && (
              <Pressable
                onPress={() => setFilterSheetOpen(true)}
                testID="watchlist-filter-sheet-button"
                accessibilityRole="button"
                accessibilityLabel={
                  advancedFilterCount > 0
                    ? t('watchlist.filterSortActive', 'Filter & sort, {{count}} active', {
                        count: advancedFilterCount,
                      })
                    : t('watchlist.filterSort', 'Filter & sort')
                }
                hitSlop={10}
                style={({ pressed }) => ({
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  backgroundColor:
                    advancedFilterCount > 0 ? 'rgba(255,77,28,0.16)' : 'rgba(255,255,255,0.06)',
                  borderWidth: 1,
                  borderColor:
                    advancedFilterCount > 0 ? colors.accentBorder : 'rgba(255,255,255,0.09)',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed ? 0.85 : 1,
                })}
              >
                <SlidersHorizontal
                  size={16}
                  color={advancedFilterCount > 0 ? colors.accent : 'rgba(245,245,240,0.75)'}
                  strokeWidth={2.2}
                />
                {advancedFilterCount > 0 && (
                  <View
                    style={{
                      position: 'absolute',
                      top: -5,
                      right: -5,
                      minWidth: 18,
                      height: 18,
                      borderRadius: 9,
                      paddingHorizontal: 4,
                      backgroundColor: colors.accent,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text
                      allowFontScaling={false}
                      style={{
                        fontSize: 11,
                        lineHeight: 14,
                        color: colors.onAccent,
                        fontFamily: fonts.bodyBold,
                      }}
                    >
                      {advancedFilterCount}
                    </Text>
                  </View>
                )}
              </Pressable>
            )}
            {/* Tek sayac: toplam baslik sayisi yalnizca burada gosterilir. */}
            <View
              style={{
                backgroundColor: 'rgba(255,255,255,0.06)',
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 12,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  color: colors.textMuted,
                  fontFamily: fonts.bodySemi,
                }}
              >
                {t('watchlist.titlesCount', '{{count}} titles', { count: counts.all })}
              </Text>
            </View>
          </View>
        }
      />

      {counts.all > 0 && (
        <View style={{ marginHorizontal: 16, marginTop: 4, marginBottom: 6, gap: 10 }}>
          {!compactDecision && (
            <View style={{ gap: 3 }}>
              <Text
                style={{
                  fontFamily: fonts.display,
                  fontSize: 25,
                  lineHeight: 29,
                  color: colors.text,
                }}
              >
                {t('watchlist.decisionTitle', 'What are we watching?')}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={2}>
                {t(
                  'watchlist.decisionSubtitle',
                  '{{count}} unwatched titles are ready for a decision.',
                  { count: counts.unwatched },
                )}
              </Text>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <DecisionCard
              compact={compactDecision}
              icon={<Sparkles size={18} color={colors.onAccent} strokeWidth={2} />}
              title={t('watchlist.decisionTonight', 'Tonight')}
              subtitle={t('watchlist.decisionTonightHint', 'Pick from three')}
              accent
              onPress={() =>
                router.push({ pathname: '/(app)/watchlist-planner', params: { mode: 'tonight' } })
              }
            />
            <DecisionCard
              compact={compactDecision}
              icon={<Users size={18} color={colors.text} strokeWidth={2} />}
              title={t('watchlist.decisionTogether', 'Together')}
              subtitle={t('watchlist.decisionTogetherPicks', '{{count}} picks each', {
                count: DEFAULT_PICK_BUDGET,
              })}
              onPress={() =>
                router.push({
                  pathname: '/(app)/watchlist-planner',
                  params: { mode: 'together' },
                })
              }
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <QuickAction
              testID="watchlist-roulette-button"
              icon={<Dices size={15} color={colors.accent} strokeWidth={2.1} />}
              label={t('watchlist.decisionSurprise', 'Surprise me')}
              onPress={startRoulette}
            />
            <QuickAction
              testID="watchlist-triage-button"
              label={t('watchlist.decisionTriage', 'Triage backlog')}
              onPress={() => router.push('/(app)/watchlist-triage')}
            />
          </View>
        </View>
      )}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingVertical: 10 }}
      >
        {FILTERS.map((it) => {
          const active = filter === it.id;
          return (
            <Pressable
              key={it.id}
              testID={`watchlist-filter-${it.id}`}
              accessibilityRole="button"
              accessibilityLabel={t(it.label)}
              accessibilityState={{ selected: active }}
              onPress={() => setFilter(it.id)}
              style={{
                minHeight: 44,
                minWidth: 44,
                paddingHorizontal: 16,
                borderRadius: 999,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: active ? 'rgba(255,77,28,0.16)' : 'rgba(245,245,240,0.04)',
                borderWidth: 1,
                borderColor: active ? colors.accentBorder : colors.border,
              }}
            >
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  fontSize: 13,
                  color: active ? colors.text : colors.textMuted,
                }}
              >
                {t(it.label)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {advancedFilterCount > 0 && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            paddingHorizontal: 20,
            paddingBottom: 4,
          }}
        >
          <Text style={{ flex: 1, color: colors.textMuted, fontSize: 12 }} numberOfLines={2}>
            {t('watchlist.filtersActive', '{{count}} filters active', {
              count: advancedFilterCount,
            })}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('watchlist.clearFilters', 'Clear')}
            testID="watchlist-filters-clear-inline"
            onPress={resetAllFilters}
            style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: 'center' }}
          >
            <Text style={{ color: colors.accent, fontFamily: fonts.bodySemi, fontSize: 13 }}>
              {t('watchlist.clearFilters', 'Clear')}
            </Text>
          </Pressable>
        </View>
      )}
    </>
  );

  const listFooter =
    sections.length > 0 ? null : hidingFilters ? (
      <View style={{ alignItems: 'center', gap: 12, padding: 40 }}>
        <Text
          style={{
            fontSize: 13,
            color: colors.textMuted,
            textAlign: 'center',
            lineHeight: 20,
          }}
        >
          {t(
            'watchlist.noMatches',
            'No titles match your filters. Clear them to see your full watchlist.',
          )}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={resetAllFilters}
          style={({ pressed }) => ({
            minHeight: 44,
            paddingHorizontal: 18,
            borderRadius: 999,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(255,77,28,0.14)',
            borderWidth: 1,
            borderColor: colors.accentBorder,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text }}>
            {t('watchlist.clearFilters', 'Clear')}
          </Text>
        </Pressable>
      </View>
    ) : (
      <WatchlistEmptyState filter={filter} />
    );

  const unrated =
    filter === 'watched'
      ? view.watched.filter((e) => e.item.rating == null && !e.item.reaction)
      : [];

  const saveRating = (rating: number | null) => {
    if (!rateTarget) return;
    const { entry, queue } = rateTarget;
    const next = queue ? unrated.find((e) => e.item.id !== entry.item.id) : undefined;
    setRateTarget(next ? { entry: next, queue } : null);
    void runMutation(
      () => setOpinion.mutateAsync({ titleId: entry.item.titleId, opinion: { rating } }),
      () => {},
      t('taste.saveFailed', "Couldn't save your rating. Please try again."),
    );
  };

  return (
    <>
      <Screen scroll={false}>
        <SectionList<ListRow, ListSection>
          sections={sections}
          keyExtractor={(row) => row.entry.item.id}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          initialNumToRender={10}
          windowSize={7}
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: snackbarItems.length > 0 ? 88 : 24 }}
          ListHeaderComponent={
            <>
              {listHeader}
              {unrated.length > 0 ? (
                <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
                  <Button
                    testID="watchlist-rate-queue"
                    variant="secondary"
                    label={t('taste.rateQueue', 'Rate your seen titles ({{count}})', {
                      count: unrated.length,
                    })}
                    onPress={() => {
                      const first = unrated[0];
                      if (first) setRateTarget({ entry: first, queue: true });
                    }}
                  />
                </View>
              ) : null}
            </>
          }
          ListFooterComponent={listFooter}
          renderSectionHeader={({ section }) => (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 20,
                marginTop: 14,
                marginBottom: 6,
                backgroundColor: colors.bg,
              }}
            >
              <Text
                accessibilityRole="header"
                style={{
                  fontSize: 11,
                  fontFamily: fonts.bodySemi,
                  letterSpacing: 1.2,
                  textTransform: 'uppercase',
                  color: colors.textMuted,
                }}
              >
                {section.title}
              </Text>
              {section.key === 'top' && (
                <Star size={12} color="rgba(245,200,66,0.7)" strokeWidth={2.1} />
              )}
            </View>
          )}
          renderItem={({ item: row }) =>
            row.kind === 'entry' ? (
              <WatchlistRow
                entry={row.entry}
                onPress={openTitle}
                onOpenActions={setActionEntry}
                onRate={openRating}
              />
            ) : (
              <UnresolvedRow entry={row.entry} onRemove={handleRemove} />
            )
          }
        />
      </Screen>

      {/* Tek paylasilan satir aksiyon sheet'i (satir basina Modal yok). */}
      <RowActionSheet
        entry={actionEntry}
        onClose={() => setActionEntry(null)}
        onAction={runRowAction}
      />

      <RatingSheet
        visible={!!rateTarget}
        title={rateTarget?.entry.title.title ?? ''}
        initial={rateTarget?.entry.item.rating}
        crowdRating={rateTarget?.entry.title.imdbRating}
        onClose={() => setRateTarget(null)}
        onSave={saveRating}
      />

      <WatchlistFilterSheet
        visible={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        onReset={resetAllFilters}
        typeFilter={typeFilter}
        onTypeChange={setTypeFilter}
        sort={sort}
        onSortChange={setSort}
        genres={view.availableGenres}
        genreFilter={genreFilter}
        onToggleGenre={toggleGenre}
        services={sheetServices}
        serviceNames={serviceNames}
        serviceFilter={serviceFilter}
        onToggleService={toggleService}
      />

      <ShareCardModal
        visible={!!shareItem}
        onClose={() => setShareItem(null)}
        display={shareItem?.display ?? null}
        shareUrl={shareItem?.url ?? null}
        trailerUrl={shareItem?.trailerUrl ?? null}
        onShared={() => {
          if (shareItem) void recordTasteEvent('share_title', shareItem.title);
        }}
      />

      <RouletteModal
        visible={roulette.visible}
        spinning={roulette.spinning}
        candidate={roulette.candidate}
        onClose={closeRoulette}
        onSpin={startRoulette}
      />

      <UndoSnackbar
        items={snackbarItems}
        onDismiss={dismissSnackbar}
        bottomOffset={8}
        moreLabel={(count) => t('watchlist.moreToUndo', '{{count}} more can be undone', { count })}
      />
    </>
  );
}

/** Yukleme iskeleti: poster + iki satir (izole spinner yerine icerik alani iskeleti). */
function WatchlistSkeleton({ label, hint }: { label: string; hint: string }) {
  const block = { backgroundColor: 'rgba(245,245,240,0.07)', borderRadius: 6 } as const;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={{ flex: 1, paddingTop: 8 }}
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <View
          key={i}
          style={{
            marginHorizontal: 16,
            marginBottom: 10,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: 'rgba(245,245,240,0.035)',
            padding: 12,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            opacity: 1 - i * 0.14,
          }}
        >
          <View style={{ ...block, width: 52, height: 74, borderRadius: 10 }} />
          <View style={{ flex: 1, gap: 9 }}>
            <View style={{ ...block, height: 16, width: '70%' }} />
            <View style={{ ...block, height: 11, width: '40%' }} />
            <View style={{ ...block, height: 14, width: '25%' }} />
          </View>
        </View>
      ))}
      <Text tone="dim" style={{ textAlign: 'center', marginTop: 6 }}>
        {hint}
      </Text>
    </View>
  );
}

function DecisionCard({
  icon,
  title,
  subtitle,
  onPress,
  accent = false,
  compact = false,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  onPress: () => void;
  accent?: boolean;
  compact?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: compact ? 56 : 88,
        borderRadius: 16,
        padding: compact ? 10 : 13,
        backgroundColor: accent ? colors.accent : colors.surface2,
        borderWidth: 1,
        borderColor: accent ? colors.accent : colors.border2,
        justifyContent: compact ? 'flex-start' : 'space-between',
        flexDirection: compact ? 'row' : 'column',
        alignItems: compact ? 'center' : 'stretch',
        gap: compact ? 10 : 0,
        opacity: pressed ? 0.82 : 1,
      })}
    >
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 10,
          backgroundColor: accent ? 'rgba(23,8,6,0.16)' : colors.surface3,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {icon}
      </View>
      <View style={{ gap: 2, marginTop: compact ? 0 : 8, flexShrink: 1 }}>
        <Text
          style={{
            color: accent ? colors.onAccent : colors.text,
            fontFamily: fonts.bodyBold,
            fontSize: 14,
          }}
        >
          {title}
        </Text>
        {!compact && (
          <Text style={{ color: accent ? 'rgba(23,8,6,0.86)' : colors.textMuted, fontSize: 11 }}>
            {subtitle}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

function QuickAction({
  icon,
  label,
  onPress,
  testID,
}: { icon?: ReactNode; label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 44,
        borderRadius: 12,
        paddingHorizontal: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 6,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      {icon}
      <Text style={{ color: colors.textMuted, fontFamily: fonts.bodySemi, fontSize: 12 }}>
        {label}
      </Text>
    </Pressable>
  );
}

function WatchlistEmptyState({ filter }: { filter: WatchlistFilter }) {
  const { t } = useTranslation();
  const copy =
    filter === 'watched'
      ? t('watchlist.emptyWatched', 'Mark a saved title as watched and it will settle here.')
      : filter === 'top'
        ? t(
            'watchlist.emptyTopHint',
            'Swipe up on a film in Discover, or choose "Mark as top pick" from a title\'s menu.',
          )
        : t('watchlist.emptyAll', 'Swipe right on films you want to watch. They will appear here.');
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', gap: 12, padding: 40 }}>
      <View
        style={{
          width: 82,
          height: 116,
          borderRadius: 18,
          backgroundColor: 'rgba(255,77,28,0.12)',
          borderWidth: 1,
          borderColor: colors.accentBorder,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ rotate: '-3deg' }],
        }}
      >
        <Text
          allowFontScaling={false}
          style={{
            fontFamily: fonts.display,
            fontSize: 38,
            lineHeight: 44,
            color: colors.accent,
            textAlign: 'center',
            includeFontPadding: false,
            textAlignVertical: 'center',
          }}
        >
          F
        </Text>
      </View>
      <Text
        style={{
          fontFamily: fonts.display,
          fontSize: 26,
          lineHeight: 30,
          color: colors.text,
          textAlign: 'center',
        }}
      >
        {t('watchlist.emptyTitle', 'Your watchlist is waiting')}
      </Text>
      <Text
        style={{
          fontSize: 13,
          color: colors.textMuted,
          textAlign: 'center',
          lineHeight: 20,
        }}
      >
        {copy}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('watchlist.emptyCtaLabel', 'Go to Discover to add titles')}
        onPress={() => router.push('/(app)/deck')}
        style={({ pressed }) => ({
          minHeight: 44,
          paddingHorizontal: 18,
          borderRadius: 999,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.accent,
          opacity: pressed ? 0.82 : 1,
        })}
      >
        <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.onAccent }}>
          {t('watchlist.emptyCta', 'Start swiping')}
        </Text>
      </Pressable>
    </View>
  );
}
