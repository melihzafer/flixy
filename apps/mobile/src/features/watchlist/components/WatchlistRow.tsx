import { Image } from 'expo-image';
import { MoreVertical, Star, X } from 'lucide-react-native';
import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { Text } from '../../../components/Text';
import { colors, fonts } from '../../../theme/tokens';
import { toTitleDisplay } from '../../catalogue/display';
import type { WatchlistEntry } from '../hooks';
import type { ValidEntry } from '../watchlistView';
import { posterUrlForWidth } from './posterUrl';

export const WatchlistRow = memo(function WatchlistRow({
  entry,
  onPress,
  onOpenActions,
  onRate,
}: {
  entry: ValidEntry;
  onPress: (entry: ValidEntry) => void;
  onOpenActions: (entry: ValidEntry) => void;
  onRate: (entry: ValidEntry) => void;
}) {
  const { t } = useTranslation();
  const display = useMemo(() => toTitleDisplay(entry.title), [entry.title]);
  const watched = !!entry.item.watchedAt;
  const { rating, reaction } = entry.item;
  const scoreLabel =
    rating != null
      ? `${rating.toFixed(1)}/10`
      : reaction === 'loved'
        ? t('taste.loved', 'Loved it')
        : reaction === 'liked'
          ? t('taste.liked', 'Liked it')
          : reaction === 'disliked'
            ? t('taste.disliked', 'Not for me')
            : t('taste.rate', 'Rate');
  const primaryService =
    display.services[0] ?? t('watchlist.availabilityUnknown', 'Availability unknown');
  const isSeries = display.kind === 'tv';
  const typeLabel = isSeries ? t('detail.series', 'Series') : t('detail.movie', 'Movie');
  const seasonsLabel =
    isSeries && display.numberOfSeasons
      ? t('detail.seasons', '{{count}} seasons', { count: display.numberOfSeasons })
      : null;

  return (
    <Pressable
      onPress={() => onPress(entry)}
      testID="watchlist-row"
      accessibilityRole="button"
      accessibilityLabel={
        watched
          ? t('watchlist.rowLabelWatched', '{{title}}, watched, {{service}}', {
              title: display.title,
              service: primaryService,
            })
          : t('watchlist.rowLabelSaved', '{{title}}, saved, {{service}}', {
              title: display.title,
              service: primaryService,
            })
      }
      style={({ pressed }) => ({
        marginHorizontal: 16,
        marginBottom: 10,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: pressed ? colors.accentBorder : 'rgba(255,77,28,0.1)',
        backgroundColor: pressed ? 'rgba(255,77,28,0.08)' : 'rgba(245,245,240,0.035)',
        padding: 12,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View
          style={{
            width: 52,
            height: 74,
            borderRadius: 10,
            overflow: 'hidden',
            backgroundColor: display.gradient[0],
            borderWidth: 1,
            borderColor: 'rgba(245,245,240,0.08)',
          }}
        >
          {display.posterUrl ? (
            <Image
              source={{ uri: posterUrlForWidth(display.posterUrl, 154) }}
              contentFit="cover"
              transition={150}
              cachePolicy="memory-disk"
              recyclingKey={entry.title.id}
              style={{ width: '100%', height: '100%' }}
            />
          ) : (
            <View
              style={{
                width: '100%',
                height: '100%',
                backgroundColor: display.gradient[0],
              }}
            />
          )}
        </View>

        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={{
              fontFamily: fonts.bodyMedium,
              fontSize: 17,
              color: colors.text,
              lineHeight: 21,
              marginBottom: 3,
            }}
            numberOfLines={2}
          >
            {display.title}
          </Text>
          <Text
            style={{
              fontSize: 12,
              color: colors.textMuted,
              marginBottom: 7,
            }}
            numberOfLines={1}
          >
            {[display.year, seasonsLabel ?? display.runtime].filter(Boolean).join(' · ')}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Badge label={typeLabel} accent />
            <Badge label={watched ? t('watchlist.badgeWatched', 'Watched') : primaryService} />
            {entry.item.priority === 'top' && <Badge label={t('watchlist.badgeTop', 'Top pick')} />}
          </View>
        </View>

        {watched ? (
          <Pressable
            testID="watchlist-row-rate"
            accessibilityRole="button"
            accessibilityLabel={`${t('taste.yourScore', 'Your score')}: ${scoreLabel}`}
            onPress={(e) => {
              e.stopPropagation();
              onRate(entry);
            }}
            style={{ minHeight: 44, minWidth: 44, justifyContent: 'center' }}
          >
            <View style={{ alignItems: 'center', gap: 2, maxWidth: 72 }}>
              <Star size={16} color={colors.up} strokeWidth={2.2} />
              <Text
                numberOfLines={1}
                style={{ fontSize: 11, fontFamily: fonts.bodySemi, color: colors.text }}
              >
                {scoreLabel}
              </Text>
            </View>
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('watchlist.openActions', 'Open actions for {{title}}', {
            title: display.title,
          })}
          hitSlop={6}
          onPress={(e) => {
            e.stopPropagation();
            onOpenActions(entry);
          }}
          style={({ pressed }) => ({
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? 'rgba(255,255,255,0.08)' : 'transparent',
          })}
        >
          <MoreVertical color="rgba(245,245,240,0.78)" size={18} strokeWidth={2.1} />
        </Pressable>
      </View>
    </Pressable>
  );
});

/** Basligi cozulemeyen kayit: sayac ile liste tutarli kalsin, kullanici yine de kaldirabilsin. */
export function UnresolvedRow({
  entry,
  onRemove,
}: {
  entry: WatchlistEntry;
  onRemove: (entry: WatchlistEntry) => void;
}) {
  const { t } = useTranslation();
  return (
    <View
      testID="watchlist-row-unresolved"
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
      }}
    >
      <View
        style={{
          width: 52,
          height: 74,
          borderRadius: 10,
          backgroundColor: 'rgba(245,245,240,0.07)',
        }}
      />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 16, color: colors.text }}>
          {t('watchlist.unresolvedTitle', 'Title unavailable')}
        </Text>
        <Text style={{ fontSize: 12, color: colors.textMuted }}>
          {t('watchlist.unresolvedHint', 'Still loading, or no longer in the catalogue.')}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('watchlist.sheet.remove', 'Remove from watchlist')}
        onPress={() => onRemove(entry)}
        style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}
      >
        <X size={18} color="rgba(245,245,240,0.78)" />
      </Pressable>
    </View>
  );
}

function Badge({ label, accent = false }: { label: string; accent?: boolean }) {
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        backgroundColor: accent ? 'rgba(255,77,28,0.16)' : 'rgba(255,255,255,0.07)',
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: accent ? 'rgba(255,77,28,0.32)' : 'rgba(245,245,240,0.08)',
      }}
    >
      <Text
        style={{
          fontSize: 11,
          fontFamily: fonts.bodySemi,
          color: accent ? 'rgba(255,150,120,0.95)' : 'rgba(245,245,240,0.75)',
          maxWidth: 180,
          textTransform: accent ? 'uppercase' : 'none',
          letterSpacing: accent ? 0.3 : 0,
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}
