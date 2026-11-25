import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button } from '../../src/components/Button';
import { SelectOption, SettingsPage } from '../../src/components/SettingsPage';
import { Text } from '../../src/components/Text';
import { useUpdateProfileRegion } from '../../src/features/onboarding/hooks';
import { useProfile } from '../../src/features/profile/hooks';
import { colors } from '../../src/theme/tokens';

const REGIONS = [
  { code: 'US', label: 'United States' },
  { code: 'TR', label: 'Türkiye' },
  { code: 'BG', label: 'Bulgaria' },
  { code: 'ES', label: 'Spain' },
  { code: 'DE', label: 'Germany' },
  { code: 'FR', label: 'France' },
  { code: 'BR', label: 'Brazil' },
] as const;

const SKELETON_KEYS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

export default function SettingsRegion() {
  const { t } = useTranslation();
  const { data: profile, isLoading, isError, refetch } = useProfile();
  const update = useUpdateProfileRegion();
  const currentRegion = profile?.region;
  const currentLanguage = profile?.language;

  return (
    <SettingsPage
      title={t('settingsPages.region.title', 'Region')}
      subtitle={t(
        'settingsPages.region.subtitle',
        'Used for streaming availability and catalogue relevance.',
      )}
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
              'settingsPages.region.loadError',
              "Couldn't load your region. Check your connection.",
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
          {REGIONS.map((region) => (
            <SelectOption
              key={region.code}
              label={region.label}
              selected={region.code === currentRegion}
              disabled={update.isPending}
              onPress={() => {
                update.reset();
                update.mutate(
                  { region: region.code, language: currentLanguage },
                  { onSuccess: () => router.back() },
                );
              }}
            />
          ))}
          {update.isError ? (
            <Text accessibilityLiveRegion="polite" style={{ color: colors.left, fontSize: 13 }}>
              {t(
                'settingsPages.region.saveError',
                "Couldn't save your region. Tap a region to try again.",
              )}
            </Text>
          ) : null}
        </>
      )}
    </SettingsPage>
  );
}
