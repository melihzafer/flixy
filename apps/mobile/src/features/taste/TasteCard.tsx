import { Image } from 'expo-image';
import { Sparkles } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { buildPublicSnapshot, buildTasteProfile } from '@flixy/shared';

import { Button } from '../../components/Button';
import { Text } from '../../components/Text';
import { FALLBACK_STREAMING_SERVICES } from '../../lib/fallbackCatalogue';
import { colors, fonts } from '../../theme/tokens';
import { genreLabel } from '../catalogue/genreLabels';
import { useUserPreferences } from '../onboarding/hooks';
import { useProfile } from '../profile/hooks';
import { posterUrlForWidth } from '../watchlist/components/posterUrl';
import type { WatchlistEntry } from '../watchlist/hooks';
import { AskAiSheet } from './AskAiSheet';
import { PublicPageSheet } from './PublicPageSheet';
import { usePublicPage } from './publicPage';

const POSTERS = 6;

/** "Your taste" portfolio on the profile tab, with the AI hand-off. */
export function TasteCard({ entries }: { entries: WatchlistEntry[] }) {
  const { t } = useTranslation();
  const { data: profile } = useProfile();
  const { data: prefs } = useUserPreferences();
  const [asking, setAsking] = useState(false);
  const [sharing, setSharing] = useState(false);

  const taste = useMemo(
    () =>
      buildTasteProfile(
        entries.flatMap(({ item, title }) =>
          title
            ? [
                {
                  title: title.title,
                  year: title.releaseYear,
                  kind: title.kind,
                  genres: title.genres,
                  posterUrl: title.posterUrl,
                  priority: item.priority,
                  watchedAt: item.watchedAt ?? null,
                  rating: item.rating,
                  reaction: item.reaction,
                },
              ]
            : [],
        ),
      ),
    [entries],
  );

  const services = (prefs?.selected_services ?? []).map(
    (id) => FALLBACK_STREAMING_SERVICES.find((s) => s.id === id)?.name ?? id,
  );
  const empty = taste.topGenres.length === 0;
  const snapshot = buildPublicSnapshot(taste, {
    name: profile?.display_name,
    region: profile?.region,
    genreName: (id) => genreLabel(t, id),
  });
  // Never auto-publish a half-loaded library: wait for every title's details.
  const ready = !!profile && entries.length > 0 && entries.every((e) => !!e.title);
  const publicPage = usePublicPage(snapshot, ready);
  const posters = taste.loved.filter((e) => e.posterUrl).slice(0, POSTERS);
  const moviePercent = Math.round(taste.movieShare * 100);

  return (
    <View
      testID="taste-card"
      style={{
        marginHorizontal: 16,
        marginBottom: 16,
        padding: 16,
        gap: 12,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: colors.accentBorder,
        backgroundColor: colors.surface,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Sparkles size={16} color={colors.accent} strokeWidth={2.3} />
        <Text
          accessibilityRole="header"
          style={{ fontFamily: fonts.display, fontSize: 20, color: colors.text }}
        >
          {t('taste.card.title', 'Your taste')}
        </Text>
      </View>

      {empty ? (
        <Text style={{ fontSize: 13, lineHeight: 19, color: colors.textMuted }}>
          {t(
            'taste.card.empty',
            'Save a few titles or rate what you have seen, and your taste shows up here.',
          )}
        </Text>
      ) : (
        <>
          <Text style={{ fontSize: 12, color: colors.textMuted }}>
            {[
              t('taste.card.rated', 'Rated: {{count}}', { count: taste.ratedCount }),
              taste.averageRating != null
                ? t('taste.card.average', 'Average: {{score}}', {
                    score: taste.averageRating.toFixed(1),
                  })
                : null,
              t('taste.card.split', '{{movies}}% movies · {{series}}% series', {
                movies: moviePercent,
                series: 100 - moviePercent,
              }),
            ]
              .filter(Boolean)
              .join('  ·  ')}
          </Text>

          <View style={{ gap: 6 }}>
            {taste.topGenres.map((genre) => (
              <View key={genre.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text numberOfLines={1} style={{ width: 96, fontSize: 13, color: colors.text }}>
                  {genreLabel(t, genre.id)}
                </Text>
                <View
                  style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.surface3 }}
                >
                  <View
                    style={{
                      height: 8,
                      borderRadius: 4,
                      width: `${Math.max(6, genre.share * 100)}%`,
                      backgroundColor: colors.accent,
                    }}
                  />
                </View>
              </View>
            ))}
          </View>

          {posters.length > 0 ? (
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontFamily: fonts.bodySemi, color: colors.textMuted }}>
                {t('taste.loved', 'Loved it')}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {posters.map((entry) => (
                  <View
                    key={`${entry.title}-${entry.year}`}
                    style={{
                      width: 48,
                      height: 72,
                      borderRadius: 8,
                      overflow: 'hidden',
                      backgroundColor: colors.surface3,
                    }}
                  >
                    <Image
                      source={{ uri: posterUrlForWidth(entry.posterUrl as string, 154) }}
                      accessibilityLabel={entry.title}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      style={{ width: '100%', height: '100%' }}
                    />
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </>
      )}

      <Button
        testID="taste-ask-ai"
        label={t('taste.ai.title', 'Ask an AI')}
        disabled={empty}
        onPress={() => setAsking(true)}
      />
      <Button
        testID="taste-share"
        variant="secondary"
        label={
          publicPage.url
            ? t('taste.public.isPublic', 'Public page: on')
            : t('taste.public.title', 'Share my taste')
        }
        disabled={empty && !publicPage.url}
        onPress={() => setSharing(true)}
      />
      <PublicPageSheet
        visible={sharing}
        page={publicPage}
        suggestedHandle={profile?.handle}
        onClose={() => setSharing(false)}
      />
      <AskAiSheet
        link={publicPage.url}
        visible={asking}
        profile={taste}
        region={profile?.region}
        services={services}
        onClose={() => setAsking(false)}
      />
    </View>
  );
}
