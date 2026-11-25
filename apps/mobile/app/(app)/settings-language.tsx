import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button } from '../../src/components/Button';
import { SelectOption, SettingsPage } from '../../src/components/SettingsPage';
import { Text } from '../../src/components/Text';
import { useUpdateProfileRegion } from '../../src/features/onboarding/hooks';
import { useProfile } from '../../src/features/profile/hooks';
import i18n, { isLanguageEnabled } from '../../src/i18n';
import { colors } from '../../src/theme/tokens';

const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'bg', label: 'Български' },
  { code: 'es', label: 'Español' },
  { code: 'de', label: 'Deutsch' },
  { code: 'fr', label: 'Français' },
  { code: 'pt-BR', label: 'Português (Brasil)' },
] as const;

const SKELETON_KEYS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

export default function SettingsLanguage() {
  const { t } = useTranslation();
  const { data: profile, isLoading, isError, refetch } = useProfile();
  const update = useUpdateProfileRegion();
  const currentRegion = profile?.region;
  const currentLanguage = profile?.language;

  return (
    <SettingsPage
      title={t('settingsPages.language.title', 'Language')}
      subtitle={t('settingsPages.language.subtitle', 'Controls app copy and catalogue preference.')}
    >
      {isLoading ? (
        <View accessibilityLabel={t('common.loading', 'Loading')} style={{ gap: 8 }}>
          {SKELETON_KEYS.map((key) => (
            <View
              key={key}
              style={{
                minHeight: 56,
                borderRadius: 14,
                backgroundColor: 'rgba(245,245,240,0.06)',
              }}
            />
          ))}
        </View>
      ) : isError || !currentRegion || !currentLanguage ? (
        <View style={{ gap: 8 }}>
          <Text tone="muted">
            {t(
              'settingsPages.language.loadError',
              "Couldn't load your language. Check your connection.",
            )}
          </Text>
          <Button
            label={t('common.retry', 'Try again')}
            variant="secondary"
            onPress={() => refetch()}
          />
        </View>
      ) : (
        <>
          {LANGUAGES.map((language) => {
            const enabled = isLanguageEnabled(language.code);
            return (
              <SelectOption
                key={language.code}
                label={language.label}
                description={enabled ? undefined : t('common.comingSoon', 'Soon')}
                selected={language.code === currentLanguage}
                disabled={!enabled || update.isPending}
                onPress={() => {
                  if (!enabled) return;
                  update.reset();
                  update.mutate(
                    { region: currentRegion, language: language.code },
                    {
                      onSuccess: () => {
                        void i18n.changeLanguage(language.code);
                        router.back();
                      },
                    },
                  );
                }}
              />
            );
          })}
          {update.isError ? (
            <Text accessibilityLiveRegion="polite" style={{ color: colors.left, fontSize: 13 }}>
              {t(
                'settingsPages.language.saveError',
                "Couldn't save your language. Tap a language to try again.",
              )}
            </Text>
          ) : null}
        </>
      )}
    </SettingsPage>
  );
}
