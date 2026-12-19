import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';

import { Text } from '../../../components/Text';
import { WebModal } from '../../../components/WebModal';
import { colors, fonts } from '../../../theme/tokens';
import { genreLabel, humanizeGenreId } from '../../catalogue/genreLabels';
import type { TypeFilter, WatchlistSort } from '../watchlistView';

export const TYPE_FILTERS: { id: TypeFilter; label: string }[] = [
  { id: 'all', label: 'watchlist.filter.all' },
  { id: 'movie', label: 'watchlist.filter.movies' },
  { id: 'tv', label: 'watchlist.filter.series' },
];

export const SORTS: { id: WatchlistSort; label: string; fallback: string }[] = [
  { id: 'recent', label: 'watchlist.sortRecent', fallback: 'Recently added' },
  { id: 'az', label: 'watchlist.sortAz', fallback: 'A to Z' },
  { id: 'year', label: 'watchlist.sortYear', fallback: 'Newest release' },
  { id: 'rating', label: 'watchlist.sortRating', fallback: 'Top rated' },
  { id: 'mine', label: 'watchlist.sortMine', fallback: 'My score, high first' },
  { id: 'mineAsc', label: 'watchlist.sortMineAsc', fallback: 'My score, low first' },
];

// 'sci_fi' -> 'Sci fi': katalogda genres.* / servis adi yoksa okunabilir yedek metin.
const humanizeId = humanizeGenreId;

function FilterSectionLabel({ label }: { label: string }) {
  return (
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
      {label}
    </Text>
  );
}

function FilterChip({
  label,
  active,
  onPress,
  testID,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={
        active ? t('watchlist.chipSelected', '{{label}}, selected', { label }) : label
      }
      onPress={onPress}
      style={{
        minHeight: 44,
        paddingHorizontal: 14,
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
        {label}
      </Text>
    </Pressable>
  );
}

export function WatchlistFilterSheet({
  visible,
  onClose,
  onReset,
  typeFilter,
  onTypeChange,
  sort,
  onSortChange,
  genres,
  genreFilter,
  onToggleGenre,
  services,
  serviceNames,
  serviceFilter,
  onToggleService,
}: {
  visible: boolean;
  onClose: () => void;
  onReset: () => void;
  typeFilter: TypeFilter;
  onTypeChange: (value: TypeFilter) => void;
  sort: WatchlistSort;
  onSortChange: (value: WatchlistSort) => void;
  genres: string[];
  genreFilter: Set<string>;
  onToggleGenre: (genre: string) => void;
  services: string[];
  serviceNames: Map<string, string>;
  serviceFilter: Set<string>;
  onToggleService: (serviceId: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <WebModal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('common.dismiss', 'Dismiss')}
        onPress={onClose}
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          accessibilityViewIsModal
          style={{
            maxHeight: '80%',
            backgroundColor: colors.surface,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderWidth: 1,
            borderColor: 'rgba(255,77,28,0.12)',
            paddingTop: 10,
            paddingBottom: 26,
          }}
        >
          <View
            style={{
              alignSelf: 'center',
              width: 36,
              height: 4,
              borderRadius: 2,
              backgroundColor: 'rgba(255,255,255,0.18)',
              marginBottom: 6,
            }}
          />
          <ScrollView style={{ paddingHorizontal: 18 }} contentContainerStyle={{ gap: 14 }}>
            <Text
              style={{
                fontFamily: fonts.display,
                fontSize: 20,
                color: colors.text,
                textAlign: 'center',
              }}
            >
              {t('watchlist.filterSort', 'Filter & sort')}
            </Text>

            <FilterSectionLabel label={t('watchlist.typeLabel', 'Type')} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {TYPE_FILTERS.map((option) => (
                <FilterChip
                  key={option.id}
                  testID={`watchlist-type-${option.id}`}
                  label={t(option.label)}
                  active={typeFilter === option.id}
                  onPress={() => onTypeChange(option.id)}
                />
              ))}
            </View>

            <FilterSectionLabel label={t('watchlist.sortLabel', 'Sort')} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {SORTS.map((option) => (
                <FilterChip
                  key={option.id}
                  testID={`watchlist-sort-${option.id}`}
                  label={t(option.label, option.fallback)}
                  active={sort === option.id}
                  onPress={() => onSortChange(option.id)}
                />
              ))}
            </View>

            {genres.length > 0 ? (
              <>
                <FilterSectionLabel label={t('watchlist.genresLabel', 'Genres')} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {genres.map((genre) => (
                    <FilterChip
                      key={genre}
                      testID={`watchlist-genre-${genre}`}
                      label={genreLabel(t, genre)}
                      active={genreFilter.has(genre)}
                      onPress={() => onToggleGenre(genre)}
                    />
                  ))}
                </View>
              </>
            ) : null}

            {services.length > 0 ? (
              <>
                <FilterSectionLabel label={t('watchlist.servicesLabel', 'Services')} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {services.map((serviceId) => (
                    <FilterChip
                      key={serviceId}
                      testID={`watchlist-service-${serviceId}`}
                      label={serviceNames.get(serviceId) ?? humanizeId(serviceId)}
                      active={serviceFilter.has(serviceId)}
                      onPress={() => onToggleService(serviceId)}
                    />
                  ))}
                </View>
              </>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <Pressable
                accessibilityRole="button"
                onPress={onReset}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: 'rgba(255,255,255,0.05)',
                  borderWidth: 1,
                  borderColor: colors.border,
                  opacity: pressed ? 0.85 : 1,
                })}
              >
                <Text style={{ fontFamily: fonts.bodySemi, color: colors.text, fontSize: 14 }}>
                  {t('watchlist.clearFilters', 'Clear')}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                testID="watchlist-filters-apply"
                onPress={onClose}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors.accent,
                  opacity: pressed ? 0.85 : 1,
                })}
              >
                <Text style={{ fontFamily: fonts.bodyBold, color: colors.onAccent, fontSize: 14 }}>
                  {t('common.done', 'Done')}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </WebModal>
  );
}
