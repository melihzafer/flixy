import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Search as SearchIcon, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native';

import type { Title } from '@flixy/shared';

import { AppHeader } from '../../../src/components/AppHeader';
import { Screen } from '../../../src/components/Screen';
import { Text } from '../../../src/components/Text';
import { toTitleDisplay } from '../../../src/features/catalogue/display';
import { useTitlesQuery } from '../../../src/features/catalogue/hooks';
import { getSearchUiState, useSearchTitles } from '../../../src/features/search/hooks';
import {
  loadRecentSearches,
  pushRecentSearch,
  saveRecentSearches,
} from '../../../src/features/search/recentSearches';
import { events } from '../../../src/features/telemetry/events';
import { colors, fonts } from '../../../src/theme/tokens';

// SearchRow sabit yükseklikte: 50 poster + 2*7 padding + 1 alt çizgi.
const ROW_HEIGHT = 65;

const keyExtractor = (it: Title) => it.id;
const getItemLayout = (_data: ArrayLike<Title> | null | undefined, index: number) => ({
  length: ROW_HEIGHT,
  offset: ROW_HEIGHT * index,
  index,
});

export default function SearchScreen() {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const qRef = useRef('');
  qRef.current = q;
  const debouncedQuery = useDebouncedValue(q, 260);
  const isTypingSearch =
    q.trim().length >= 2 && debouncedQuery.trim().toLowerCase() !== q.trim().toLowerCase();
  const { data, staleData, isFetching, isError, refetch } = useSearchTitles(debouncedQuery);
  const {
    data: trending,
    isLoading: isTrendingLoading,
    refetch: refetchTrending,
  } = useTitlesQuery({
    limit: 12,
  });
  const [recents, setRecents] = useState<string[]>([]);
  const recentsRef = useRef<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    void loadRecentSearches().then((list) => {
      if (cancelled) return;
      recentsRef.current = list;
      setRecents(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const commitRecents = useCallback((next: string[]) => {
    recentsRef.current = next;
    setRecents(next);
    void saveRecentSearches(next);
  }, []);

  const rememberQuery = useCallback(
    (query: string) => {
      const next = pushRecentSearch(recentsRef.current, query);
      if (next !== recentsRef.current) commitRecents(next);
    },
    [commitRecents],
  );

  const removeRecent = useCallback(
    (query: string) => commitRecents(recentsRef.current.filter((item) => item !== query)),
    [commitRecents],
  );

  // Sonuca dokunulduğunda o anki sorgu "son aramalar"a eklenir.
  const handleOpen = useCallback(() => rememberQuery(qRef.current), [rememberQuery]);

  useEffect(() => {
    if (debouncedQuery.trim().length >= 2 && data && !isFetching && !isTypingSearch) {
      events.searchSubmitted(debouncedQuery.trim(), data.titles.length);
      events.searchQuery({
        queryLength: debouncedQuery.trim().length,
        resultCount: data.titles.length,
        isFallback: data.diagnostics.isFallback,
      });
      if (data.titles.length === 0) {
        events.searchNoResult({
          queryLength: debouncedQuery.trim().length,
          isFallback: data.diagnostics.isFallback,
        });
      }
    }
  }, [debouncedQuery, data, isFetching, isTypingSearch]);

  const showTrending = q.trim().length < 2;
  const hasSearchError = !showTrending && isError && !isFetching && !isTypingSearch;
  const previousTitles = staleData?.titles ?? [];
  const searchState = getSearchUiState({
    query: q,
    isFetching: isFetching || isTypingSearch,
    isError: hasSearchError,
    result: staleData,
  });
  const activeDiagnostics = showTrending ? trending?.diagnostics : staleData?.diagnostics;
  // Önceki sonuçlar yeniden yüklenirken / hata durumunda görünür kalır.
  const results = showTrending ? (trending?.titles ?? []) : previousTitles;
  const retrySearch = () => {
    void (showTrending ? refetchTrending() : refetch());
  };
  // D4: only surface degraded copy when offline (unconfigured) or query failed.
  // `live_empty` is a clean miss — show the "no results" empty state instead.
  const degradedLabel =
    activeDiagnostics?.fallbackReason === 'supabase_unconfigured'
      ? t('search.offlineCatalogue', 'Limited offline results')
      : activeDiagnostics?.fallbackReason === 'query_failed'
        ? t('search.catalogueFallback', 'Searching a smaller set')
        : null;

  const renderItem = useCallback(
    ({ item }: { item: Title }) => <SearchRow title={item} onOpen={handleOpen} />,
    [handleOpen],
  );

  const handleSubmit = () => {
    Keyboard.dismiss();
    rememberQuery(q);
  };

  const listProps = {
    keyExtractor,
    renderItem,
    getItemLayout,
    windowSize: 7,
    initialNumToRender: 12,
    removeClippedSubviews: true,
    keyboardDismissMode: 'on-drag' as const,
    keyboardShouldPersistTaps: 'handled' as const,
    contentContainerStyle: styles.listContent,
  };

  return (
    <Screen scroll={false}>
      <AppHeader title={t('search.title')} />
      <View style={styles.barWrap}>
        {/* Search bar */}
        <View style={styles.bar}>
          <SearchIcon size={17} color={colors.textMuted} strokeWidth={2.1} />
          <TextInput
            value={q}
            onChangeText={setQ}
            onSubmitEditing={handleSubmit}
            placeholder={t('search.placeholderLong', 'Titles, genres, directors…')}
            accessibilityLabel={t('search.inputLabel', 'Search titles, genres, or directors')}
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            style={styles.input}
          />
          {q.length > 0 && (
            <Pressable
              testID="search-clear-button"
              accessibilityRole="button"
              accessibilityLabel={t('search.clear', 'Clear search')}
              onPress={() => setQ('')}
              hitSlop={8}
              style={styles.clearBtn}
            >
              <X size={16} color={colors.textMuted} strokeWidth={2.2} />
            </Pressable>
          )}
        </View>
      </View>

      {showTrending && recents.length > 0 ? (
        <RecentSearches
          title={t('search.recent', 'Recent searches')}
          items={recents}
          removeLabel={(query) =>
            t('search.removeRecent', 'Remove {{query}} from recent searches', { query })
          }
          onSelect={setQ}
          onRemove={removeRecent}
        />
      ) : null}

      {searchState === 'error' && results.length === 0 ? (
        <SearchErrorBlock
          message={t('search.error')}
          hint={t('search.errorHint')}
          retryLabel={t('search.retry', 'Retry search')}
          buttonLabel={t('common.retry')}
          onRetry={retrySearch}
        />
      ) : searchState === 'searching' && results.length === 0 ? (
        <SearchSkeletonList title={t('search.resultsTitle', 'Search results')} />
      ) : showTrending && isTrendingLoading ? (
        <SearchSkeletonList title={t('search.trendingNow', 'Trending now')} />
      ) : showTrending ? (
        <FlatList
          {...listProps}
          data={results.slice(0, 12)}
          ListHeaderComponent={
            <SearchListHeader
              title={t('search.trendingNow', 'Trending now')}
              degradedLabel={degradedLabel}
            />
          }
        />
      ) : searchState === 'empty' || results.length === 0 ? (
        <View style={styles.emptyWrap}>
          <View style={styles.emptyIcon}>
            <SearchIcon size={27} color={colors.textMuted} strokeWidth={1.9} />
          </View>
          {degradedLabel && <Text style={styles.degraded}>{degradedLabel}</Text>}
          <Text style={styles.emptyText}>
            {t('search.noResultsFor', 'No results for "{{query}}"', { query: q })}
          </Text>
          <Text style={styles.emptyTip}>
            {t('search.noResultsTip', 'Check the spelling or try a shorter, more general title.')}
          </Text>
          <Pressable
            testID="search-no-results-clear-button"
            accessibilityRole="button"
            accessibilityLabel={t('search.clear', 'Clear search')}
            onPress={() => setQ('')}
            style={({ pressed }) => [styles.secondaryBtn, pressed && styles.secondaryBtnPressed]}
          >
            <Text style={styles.secondaryBtnText}>{t('search.clear', 'Clear search')}</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          {...listProps}
          data={results}
          ListHeaderComponent={
            <View>
              {searchState === 'error' ? (
                <SearchErrorBlock
                  compact
                  message={t('search.error')}
                  hint={t('search.showingPrevious', 'Showing your previous results')}
                  retryLabel={t('search.retry', 'Retry search')}
                  buttonLabel={t('common.retry')}
                  onRetry={retrySearch}
                />
              ) : null}
              {degradedLabel ? (
                <SearchListHeader
                  title={t('search.resultsTitle', 'Search results')}
                  degradedLabel={degradedLabel}
                />
              ) : null}
            </View>
          }
        />
      )}
    </Screen>
  );
}

function RecentSearches({
  title,
  items,
  removeLabel,
  onSelect,
  onRemove,
}: {
  title: string;
  items: string[];
  removeLabel: (query: string) => string;
  onSelect: (query: string) => void;
  onRemove: (query: string) => void;
}) {
  return (
    <View testID="search-recents" style={styles.recentsWrap}>
      <Text style={[styles.sectionTitle, styles.recentsTitle]}>{title}</Text>
      <View style={styles.chips}>
        {items.map((item) => (
          <View key={item} style={styles.chip}>
            <Pressable
              testID="search-recent-chip"
              accessibilityRole="button"
              accessibilityLabel={item}
              onPress={() => onSelect(item)}
              style={styles.chipLabelBtn}
            >
              <Text numberOfLines={1} style={styles.chipText}>
                {item}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={removeLabel(item)}
              onPress={() => onRemove(item)}
              style={styles.chipRemoveBtn}
            >
              <X size={14} color={colors.textMuted} strokeWidth={2.2} />
            </Pressable>
          </View>
        ))}
      </View>
    </View>
  );
}

function SearchErrorBlock({
  message,
  hint,
  retryLabel,
  buttonLabel,
  onRetry,
  compact = false,
}: {
  message: string;
  hint: string;
  retryLabel: string;
  buttonLabel: string;
  onRetry: () => void;
  compact?: boolean;
}) {
  return (
    <View
      testID="search-error"
      accessibilityRole="alert"
      style={[styles.errorWrap, { padding: compact ? 14 : 24 }]}
    >
      <Text style={styles.errorMessage}>{message}</Text>
      <Text style={styles.errorHint}>{hint}</Text>
      <Pressable
        testID="search-retry-button"
        accessibilityRole="button"
        accessibilityLabel={retryLabel}
        onPress={onRetry}
        style={({ pressed }) => [styles.retryBtn, pressed && styles.retryBtnPressed]}
      >
        <Text style={styles.retryText}>{buttonLabel}</Text>
      </Pressable>
    </View>
  );
}

function useDebouncedValue(value: string, delayMs: number) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);

  return debounced;
}

function SearchSkeletonList({ title }: { title: string }) {
  return (
    <View style={styles.skeletonWrap}>
      <SearchListHeader title={title} degradedLabel={null} />
      {SKELETON_ROWS.map((key) => (
        <View key={key} style={styles.skeletonRow}>
          <View style={styles.skeletonPoster} />
          <View style={styles.skeletonLines}>
            <View style={styles.skeletonLineA} />
            <View style={styles.skeletonLineB} />
          </View>
        </View>
      ))}
    </View>
  );
}

const SKELETON_ROWS = [
  'search-skeleton-1',
  'search-skeleton-2',
  'search-skeleton-3',
  'search-skeleton-4',
  'search-skeleton-5',
  'search-skeleton-6',
  'search-skeleton-7',
  'search-skeleton-8',
] as const;

function SearchListHeader({
  title,
  degradedLabel,
}: {
  title: string;
  degradedLabel: string | null;
}) {
  return (
    <View style={styles.listHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {degradedLabel && <Text style={styles.degraded}>{degradedLabel}</Text>}
    </View>
  );
}

const SearchRow = memo(function SearchRow({
  title,
  onOpen,
}: {
  title: Title;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const display = toTitleDisplay(title);
  return (
    <Pressable
      testID="search-result-row"
      accessibilityRole="button"
      accessibilityLabel={
        display.year
          ? t('search.openDetailsYear', 'Open {{title}} details, {{year}}', {
              title: display.title,
              year: display.year,
            })
          : t('search.openDetails', 'Open {{title}} details', { title: display.title })
      }
      onPress={() => {
        onOpen();
        events.searchResultOpened(title.id);
        router.push({ pathname: '/(app)/title/[id]', params: { id: title.id } });
      }}
      style={styles.row}
    >
      {display.posterUrl ? (
        <Image
          source={{ uri: display.posterUrl }}
          accessibilityLabel={display.title}
          style={[styles.poster, { backgroundColor: display.gradient[0] }]}
        />
      ) : (
        <View
          accessible={false}
          style={[styles.poster, styles.posterFallback, { backgroundColor: display.gradient[0] }]}
        />
      )}
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {display.title}
        </Text>
        <Text style={styles.rowMeta}>
          {display.year} · {display.genres[0] ?? display.kind}
        </Text>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  barWrap: { paddingHorizontal: 20, paddingTop: 4 },
  bar: {
    height: 48,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 13,
    marginBottom: 22,
  },
  input: {
    flex: 1,
    minHeight: 44,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 14,
    padding: 0,
  },
  clearBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: { paddingBottom: 24 },
  recentsWrap: { paddingHorizontal: 20, marginBottom: 16 },
  recentsTitle: { marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface2,
  },
  chipLabelBtn: {
    minHeight: 44,
    justifyContent: 'center',
    flexShrink: 1,
    paddingLeft: 14,
    paddingRight: 4,
  },
  chipText: { fontSize: 13, color: colors.text },
  chipRemoveBtn: {
    width: 40,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyWrap: { alignItems: 'center', paddingTop: 40, paddingHorizontal: 24, gap: 10 },
  emptyIcon: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyText: { fontSize: 14, color: colors.text, textAlign: 'center' },
  emptyTip: { fontSize: 13, lineHeight: 19, color: colors.textMuted, textAlign: 'center' },
  degraded: { fontSize: 12, color: colors.accent },
  secondaryBtn: {
    minHeight: 44,
    marginTop: 6,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border2,
  },
  secondaryBtnPressed: { backgroundColor: colors.surface3 },
  secondaryBtnText: { fontFamily: fonts.bodySemi, color: colors.text },
  errorWrap: { alignItems: 'center', gap: 10 },
  errorMessage: { color: colors.left, textAlign: 'center' },
  errorHint: { color: colors.textMuted, textAlign: 'center', lineHeight: 20 },
  retryBtn: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border2,
  },
  retryBtnPressed: { backgroundColor: colors.surface3 },
  retryText: { fontFamily: fonts.bodySemi, color: colors.text },
  skeletonWrap: { paddingTop: 2 },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 7,
    paddingHorizontal: 20,
  },
  skeletonPoster: { width: 36, height: 50, borderRadius: 6, backgroundColor: colors.surface2 },
  skeletonLines: { flex: 1, gap: 7 },
  skeletonLineA: { width: '62%', height: 13, borderRadius: 7, backgroundColor: colors.surface3 },
  skeletonLineB: { width: '36%', height: 9, borderRadius: 5, backgroundColor: colors.surface2 },
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 12,
    fontFamily: fonts.bodySemi,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 7,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.04)',
  },
  poster: { width: 36, height: 50, borderRadius: 6 },
  posterFallback: { overflow: 'hidden' },
  rowText: { flex: 1 },
  rowTitle: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.text },
  rowMeta: { fontSize: 12, color: colors.textMuted, marginTop: 1 },
});
