import { router } from 'expo-router';
import { ArrowRight, Check } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';

import { Screen } from '../../src/components/Screen';
import { Text } from '../../src/components/Text';
import { useStreamingServices, useUpdatePreferences } from '../../src/features/onboarding/hooks';
import { useProfile } from '../../src/features/profile/hooks';
import { FALLBACK_STREAMING_SERVICES } from '../../src/lib/fallbackCatalogue';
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
      {Array.from({ length: total }, (_, i) => `service-dot-${i}`).map((key, i) => (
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

export default function ServicesStep() {
  const { t } = useTranslation();
  const {
    data: profile,
    isLoading: isProfileLoading,
    isError: isProfileError,
    refetch: refetchProfile,
  } = useProfile();
  // Profil yuklendiyse ama bolge yoksa varsayilan US ile devam et (sonsuz yukleme olmasin).
  const region = profile?.region ?? (isProfileLoading || isProfileError ? undefined : 'US');
  const { data: services } = useStreamingServices(region);
  const update = useUpdatePreferences();
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const toggle = (name: string) => {
    const next = new Set(selected);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    setSelected(next);
  };

  const onContinue = () => {
    const ids = Array.from(selected);
    update.mutate(
      { selected_services: ids },
      { onSuccess: () => router.push('/(onboarding)/genres') },
    );
  };

  // "Yayin servisim yok": bos secimle devam et.
  const onSkipServices = () => {
    update.mutate(
      { selected_services: [] },
      { onSuccess: () => router.push('/(onboarding)/genres') },
    );
  };

  const serviceOptions =
    services ??
    FALLBACK_STREAMING_SERVICES.filter((service) => service.regions.includes(region ?? 'US'));

  return (
    <Screen scroll={false}>
      <Dots current={1} total={4} />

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
          {t('onboarding.servicesHeadline', 'What are you\nsubscribed to?')}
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
          {t('onboarding.servicesHelp', 'Pick every service you have access to.')}
        </Text>

        {isProfileError ? (
          <View style={{ gap: 12, alignItems: 'flex-start' }}>
            <Text tone="muted">
              {t('onboarding.servicesLoadFailed', "We couldn't load services for your region.")}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => refetchProfile()}
              style={{
                minHeight: 44,
                paddingHorizontal: 16,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.border2,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.text }}>
                {t('common.retry', 'Try again')}
              </Text>
            </Pressable>
          </View>
        ) : isProfileLoading || !region ? (
          <Text tone="muted">
            {t('onboarding.servicesLoading', 'Loading services for your region…')}
          </Text>
        ) : (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 8,
              paddingBottom: 12,
            }}
            showsVerticalScrollIndicator={false}
          >
            {serviceOptions.map((service) => {
              const isOn = selected.has(service.id);
              return (
                <Pressable
                  key={service.id}
                  onPress={() => toggle(service.id)}
                  style={{
                    width: '48%',
                    minHeight: 54,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: isOn ? colors.accentBorder : colors.border,
                    backgroundColor: isOn ? colors.accentDim : colors.surface,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'flex-start',
                    gap: 8,
                    paddingHorizontal: 12,
                  }}
                >
                  <View
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: isOn ? colors.accent : colors.border2,
                      backgroundColor: isOn ? colors.accent : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {isOn ? <Check size={12} color={colors.onAccent} strokeWidth={3} /> : null}
                  </View>
                  <Text
                    style={{
                      fontSize: 13,
                      fontFamily: fonts.bodyMedium,
                      color: isOn ? colors.text : colors.textMuted,
                      flex: 1,
                    }}
                    numberOfLines={1}
                  >
                    {service.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>

      <View style={{ paddingHorizontal: 20, paddingBottom: 32, marginTop: 'auto', gap: 4 }}>
        <Pressable
          onPress={onContinue}
          disabled={selected.size === 0 || update.isPending || isProfileLoading || !region}
          style={{
            width: '100%',
            height: 54,
            backgroundColor: colors.accent,
            borderRadius: 14,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            opacity:
              selected.size === 0 || update.isPending || isProfileLoading || !region ? 0.3 : 1,
          }}
        >
          <Text
            style={{
              fontFamily: fonts.bodySemi,
              fontSize: 16,
              color: colors.onAccent,
            }}
          >
            {t('common.continue', 'Continue')}
          </Text>
          <ArrowRight size={18} color={colors.onAccent} strokeWidth={2.4} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={onSkipServices}
          disabled={update.isPending || isProfileLoading || !region}
          hitSlop={8}
          style={{
            minHeight: 44,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: update.isPending ? 0.5 : 1,
          }}
        >
          <Text style={{ fontFamily: fonts.body, fontSize: 14, color: colors.textMuted }}>
            {t('onboarding.servicesNone', "I don't use streaming")}
          </Text>
        </Pressable>
      </View>
    </Screen>
  );
}
