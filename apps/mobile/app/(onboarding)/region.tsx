import * as Localization from 'expo-localization';
import { router } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { LanguageCodeSchema, RegionCodeSchema } from '@flixy/shared';

import { OnboardingProgress } from '../../src/components/OnboardingProgress';
import { Screen } from '../../src/components/Screen';
import { Text } from '../../src/components/Text';
import { useUpdateProfileRegion } from '../../src/features/onboarding/hooks';
import i18n, { isLanguageEnabled } from '../../src/i18n';
import { logger } from '../../src/lib/logger';
import { colors, fonts } from '../../src/theme/tokens';

const REGIONS = ['US', 'TR', 'BG', 'ES', 'DE', 'FR', 'BR'] as const;
const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'bg', label: 'Български' },
  { code: 'es', label: 'Español' },
  { code: 'de', label: 'Deutsch' },
  { code: 'fr', label: 'Français' },
  { code: 'pt-BR', label: 'Português (BR)' },
];

// AA kontrast icin muted metin rengi (>= 0.6 alpha).
const MUTED_AA = colors.textMuted;

export default function RegionStep() {
  const { t } = useTranslation();
  const detected = useMemo(() => {
    const loc = Localization.getLocales()[0];
    const region = (loc?.regionCode ?? 'US').toUpperCase();
    const language = loc?.languageCode ?? 'en';
    const validLanguage = LanguageCodeSchema.safeParse(language).success ? language : 'en';
    return {
      region: RegionCodeSchema.safeParse(region).success ? region : 'US',
      // Only land on a language the user can actually use today.
      language: isLanguageEnabled(validLanguage) ? validLanguage : 'en',
    };
  }, []);

  const [region, setRegion] = useState(detected.region);
  const [language, setLanguage] = useState(detected.language);
  const update = useUpdateProfileRegion();

  const onContinue = () => {
    update.mutate(
      { region, language },
      {
        onSuccess: () => {
          void i18n.changeLanguage(language);
          router.push('/(onboarding)/services');
        },
        onError: (error) => {
          logger.warn('onboarding region save failed', {
            message: error instanceof Error ? error.message : String(error),
          });
        },
      },
    );
  };

  return (
    <Screen scroll={false}>
      <OnboardingProgress current={0} total={4} />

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
          {t('onboarding.regionHeadline', 'Where are you\nwatching from?')}
        </Text>
        <Text
          style={{
            fontSize: 13,
            color: MUTED_AA,
            lineHeight: 20,
            marginBottom: 24,
            fontFamily: fonts.body,
          }}
        >
          {t('onboarding.regionHelp', 'This helps us show titles available in your region.')}
        </Text>

        <Text
          style={{
            fontSize: 11,
            fontFamily: fonts.bodySemi,
            letterSpacing: 1.2,
            textTransform: 'uppercase',
            color: MUTED_AA,
            marginBottom: 10,
          }}
        >
          {t('onboarding.regionLabel', 'Region')}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 24 }}>
          {REGIONS.map((r) => {
            const isOn = r === region;
            return (
              <Pressable
                key={r}
                accessibilityRole="radio"
                accessibilityLabel={r}
                accessibilityState={{ checked: isOn, selected: isOn }}
                onPress={() => setRegion(r)}
                style={{
                  height: 44,
                  paddingHorizontal: 16,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: isOn ? colors.accentBorder : colors.border,
                  backgroundColor: isOn ? colors.accentDim : colors.surface,
                  justifyContent: 'center',
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontFamily: fonts.bodyMedium,
                    color: isOn ? colors.text : MUTED_AA,
                  }}
                >
                  {r}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text
          style={{
            fontSize: 11,
            fontFamily: fonts.bodySemi,
            letterSpacing: 1.2,
            textTransform: 'uppercase',
            color: MUTED_AA,
            marginBottom: 10,
          }}
        >
          {t('onboarding.languageLabel', 'Language')}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {LANGUAGES.map((l) => {
            const isOn = l.code === language;
            const enabled = isLanguageEnabled(l.code);
            return (
              <Pressable
                key={l.code}
                accessibilityRole="radio"
                accessibilityLabel={
                  enabled ? l.label : `${l.label}, ${t('onboarding.comingSoon', 'Coming soon')}`
                }
                accessibilityState={{ checked: isOn, selected: isOn, disabled: !enabled }}
                disabled={!enabled}
                onPress={() => enabled && setLanguage(l.code)}
                style={{
                  height: 44,
                  paddingHorizontal: 16,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: isOn ? colors.accentBorder : colors.border,
                  backgroundColor: isOn ? colors.accentDim : colors.surface,
                  justifyContent: 'center',
                  opacity: enabled ? 1 : 0.6,
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontFamily: fonts.bodyMedium,
                    color: isOn ? colors.text : MUTED_AA,
                  }}
                >
                  {l.label}
                </Text>
                {enabled ? null : (
                  <Text style={{ fontSize: 10, fontFamily: fonts.bodyMedium, color: MUTED_AA }}>
                    {t('onboarding.comingSoon', 'Coming soon')}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ paddingHorizontal: 20, paddingBottom: 32, marginTop: 'auto' }}>
        {update.isError ? (
          <Text
            accessibilityRole="alert"
            style={{
              color: colors.left,
              fontSize: 13,
              lineHeight: 18,
              textAlign: 'center',
              marginBottom: 12,
              fontFamily: fonts.body,
            }}
          >
            {t('onboarding.regionSaveError', 'We could not save your choice. Please try again.')}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: update.isPending, busy: update.isPending }}
          disabled={update.isPending}
          onPress={onContinue}
          style={{
            width: '100%',
            height: 54,
            backgroundColor: colors.accent,
            borderRadius: 14,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            opacity: update.isPending ? 0.7 : 1,
          }}
        >
          <Text
            style={{
              fontFamily: fonts.bodySemi,
              fontSize: 16,
              color: colors.onAccent,
            }}
          >
            {update.isError ? t('common.retry', 'Try again') : t('common.continue', 'Continue')}
          </Text>
          <ArrowRight size={18} color={colors.onAccent} strokeWidth={2.4} />
        </Pressable>
      </View>
    </Screen>
  );
}
