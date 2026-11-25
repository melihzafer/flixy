import { router } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ONBOARDING } from '@flixy/shared';

import { Button } from '../../src/components/Button';
import { Screen } from '../../src/components/Screen';
import { Text } from '../../src/components/Text';
import { genreLabel } from '../../src/features/catalogue/genreLabels';
import { useGenres, useUpdatePreferences } from '../../src/features/onboarding/hooks';
import { FALLBACK_GENRES_PARSED } from '../../src/lib/fallbackCatalogue';
import { colors, fonts } from '../../src/theme/tokens';

function Dots({ current, total }: { current: number; total: number }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: 5,
        marginBottom: 28,
        paddingHorizontal: 20,
        paddingTop: 20,
      }}
    >
      {Array.from({ length: total }, (_, i) => `genre-dot-${i}`).map((key, i) => (
        <View
          key={key}
          style={{
            height: 3,
            borderRadius: 2,
            flex: 1,
            backgroundColor:
              i < current ? colors.accent : i === current ? colors.accentBorder : colors.border2,
          }}
        />
      ))}
    </View>
  );
}

export default function GenresStep() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { data: genres } = useGenres();
  const update = useUpdatePreferences();
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const toggle = (name: string) => {
    const next = new Set(selected);
    if (next.has(name)) {
      next.delete(name);
    } else {
      next.add(name);
    }
    setSelected(next);
  };

  const canContinue = selected.size >= ONBOARDING.MIN_GENRES;

  const onContinue = () => {
    const ids = Array.from(selected).slice(0, ONBOARDING.MAX_GENRES);
    update.mutate(
      { selected_genres: ids },
      { onSuccess: () => router.push('/(onboarding)/cold-start') },
    );
  };

  // Atla: 3 tur kapisi yok; kullanicinin yaptigi kismi secim korunur.
  const onSkip = () => {
    update.mutate(
      { selected_genres: Array.from(selected).slice(0, ONBOARDING.MAX_GENRES) },
      { onSuccess: () => router.push('/(onboarding)/cold-start') },
    );
  };

  const genreOptions = genres ?? FALLBACK_GENRES_PARSED;

  return (
    <Screen scroll={false}>
      <Dots current={2} total={4} />

      <View style={{ paddingHorizontal: 20, flex: 1 }}>
        <Text
          style={{
            fontFamily: fonts.display,
            fontSize: 30,
            color: colors.text,
            lineHeight: 34,
            marginBottom: 8,
          }}
        >
          {t('onboarding.genresHeadline', 'What do you love\nto watch?')}
        </Text>
        <Text
          style={{
            fontSize: 13,
            color: colors.textMuted,
            lineHeight: 20,
            marginBottom: 24,
            fontFamily: fonts.body,
          }}
        >
          {t('onboarding.genresHelpOptional', {
            defaultValue: 'Pick at least {{min}} genres for better picks, or skip for now.',
            min: ONBOARDING.MIN_GENRES,
          })}
        </Text>

        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 7,
            marginBottom: 16,
          }}
        >
          {genreOptions.map((genre) => {
            const isOn = selected.has(genre.id);
            const label = genreLabel(t, genre.id);
            return (
              <Pressable
                key={genre.id}
                onPress={() => toggle(genre.id)}
                accessibilityRole="checkbox"
                accessibilityLabel={label}
                accessibilityState={{ checked: isOn }}
                hitSlop={4}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 14,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: isOn ? colors.accentBorder : colors.border,
                  backgroundColor: isOn ? colors.accentDim : colors.surface,
                  justifyContent: 'center',
                }}
              >
                {isOn ? <Check size={14} color={colors.accent} strokeWidth={2.6} /> : null}
                <Text
                  style={{
                    fontSize: 13,
                    fontFamily: fonts.bodySemi,
                    color: isOn ? colors.text : colors.textMuted,
                  }}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 16, marginTop: 'auto' }}>
        <Button
          label={t('common.continue', 'Continue')}
          onPress={onContinue}
          disabled={!canContinue}
          loading={update.isPending}
        />
        <Pressable
          onPress={onSkip}
          disabled={update.isPending}
          accessibilityRole="button"
          accessibilityLabel={t('onboarding.coldStartSkip', 'Skip for now')}
          hitSlop={8}
          style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 8 }}
        >
          <Text style={{ fontSize: 14, fontFamily: fonts.bodySemi, color: colors.textMuted }}>
            {t('onboarding.coldStartSkip', 'Skip for now')}
          </Text>
        </Pressable>
      </View>
    </Screen>
  );
}
