import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { ONBOARDING } from '@flixy/shared';

import { Button } from '../../src/components/Button';
import { SettingsPage } from '../../src/components/SettingsPage';
import { Text } from '../../src/components/Text';
import { genreLabel } from '../../src/features/catalogue/genreLabels';
import {
  useGenres,
  useUpdatePreferences,
  useUserPreferences,
} from '../../src/features/onboarding/hooks';
import { FALLBACK_GENRES_PARSED } from '../../src/lib/fallbackCatalogue';
import { colors, fonts } from '../../src/theme/tokens';

export default function EditGenresScreen() {
  const { t } = useTranslation();
  const { data: genres } = useGenres();
  const { data: prefs } = useUserPreferences();
  const update = useUpdatePreferences();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [blocked, setBlocked] = useState<Set<string>>(new Set());
  const hydratedRef = useRef(false);

  useEffect(() => {
    if (!prefs || hydratedRef.current) return;
    setSelected(new Set(prefs?.selected_genres ?? []));
    setBlocked(new Set(prefs?.excluded_genres ?? []));
    hydratedRef.current = true;
  }, [prefs]);

  // Tek liste, her çip için üçlü durum: kapalı -> göster -> asla gösterme -> kapalı
  const toggle = (id: string) => {
    if (selected.has(id)) {
      setSelected((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
      setBlocked((current) => new Set(current).add(id));
      return;
    }
    if (blocked.has(id)) {
      setBlocked((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
      return;
    }
    if (selected.size < ONBOARDING.MAX_GENRES) {
      setSelected((current) => new Set(current).add(id));
    } else {
      // Üst sınıra ulaşıldı: "göster" atlanır, doğrudan "asla gösterme"
      setBlocked((current) => new Set(current).add(id));
    }
  };

  const save = () => {
    update.reset();
    update.mutate(
      {
        selected_genres: Array.from(selected).slice(0, ONBOARDING.MAX_GENRES),
        excluded_genres: Array.from(blocked),
      },
      { onSuccess: () => router.back() },
    );
  };

  const canSave = selected.size >= ONBOARDING.MIN_GENRES;
  const genreOptions = genres ?? FALLBACK_GENRES_PARSED;

  return (
    <SettingsPage
      title={t('settings.genres', 'Genres')}
      subtitle={t(
        'settingsPages.genres.subtitle',
        'Pick {{min}}-{{max}} genres you like. Discover will still leave room for surprises.',
        {
          min: ONBOARDING.MIN_GENRES,
          max: ONBOARDING.MAX_GENRES,
        },
      )}
    >
      <View style={{ gap: 4 }}>
        <Text style={{ fontFamily: fonts.bodySemi, color: colors.text }}>
          {t('settingsPages.genres.showMe', 'Show me ({{count}})', { count: selected.size })}
          {'  ·  '}
          {t('settingsPages.genres.neverShow', 'Never show ({{count}})', { count: blocked.size })}
        </Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.textMuted }}>
          {t('settingsPages.genres.tapHint', 'Tap a genre to cycle: show, never show, off.')}
        </Text>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {genreOptions.map((genre) => {
          const state = selected.has(genre.id) ? 'show' : blocked.has(genre.id) ? 'never' : 'off';
          const label = genreLabel(t, genre.id);
          const stateLabel =
            state === 'show'
              ? t('settingsPages.genres.stateShow', 'Show')
              : state === 'never'
                ? t('settingsPages.genres.stateNever', 'Never show')
                : t('settingsPages.genres.stateOff', 'Off');
          return (
            <Pressable
              key={genre.id}
              testID={`settings-genre-${genre.id}`}
              accessibilityRole="button"
              accessibilityState={{ selected: state !== 'off' }}
              accessibilityLabel={`${label}, ${stateLabel}`}
              onPress={() => toggle(genre.id)}
              style={{
                minHeight: 44,
                paddingHorizontal: 12,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: state === 'off' ? colors.border : colors.accentBorder,
                backgroundColor:
                  state === 'show'
                    ? 'rgba(255,77,28,0.14)'
                    : state === 'never'
                      ? 'rgba(245,245,240,0.08)'
                      : 'rgba(245,245,240,0.035)',
                justifyContent: 'center',
              }}
            >
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  fontSize: 13,
                  color: state === 'off' ? colors.textMuted : colors.text,
                  textDecorationLine: state === 'never' ? 'line-through' : 'none',
                }}
              >
                {label}
                {state === 'never' ? ` · ${stateLabel}` : ''}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={{ gap: 8 }}>
        {!canSave ? (
          <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.textMuted }}>
            {t(
              'settingsPages.genres.needMore',
              'Pick at least {{min}} genres to save ({{count}} so far).',
              {
                min: ONBOARDING.MIN_GENRES,
                count: selected.size,
              },
            )}
          </Text>
        ) : null}
        {update.isError ? (
          <Text
            accessibilityLiveRegion="polite"
            style={{ fontFamily: fonts.body, fontSize: 13, color: colors.left }}
          >
            {t(
              'settingsPages.genres.saveError',
              "Couldn't save your genres. Tap Save to try again.",
            )}
          </Text>
        ) : null}
        <Button
          testID="settings-genres-save"
          label={t('settingsPages.genres.save', 'Save genres')}
          onPress={save}
          loading={update.isPending}
          disabled={!canSave}
        />
        <Button
          label={t('settingsPages.genres.cancel', 'Cancel')}
          variant="ghost"
          onPress={() => router.back()}
        />
      </View>
    </SettingsPage>
  );
}
