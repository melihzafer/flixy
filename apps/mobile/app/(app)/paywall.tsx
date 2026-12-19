import { router, useLocalSearchParams } from 'expo-router';
import { Check, Clock3, Crown, Infinity as InfinityIcon } from 'lucide-react-native';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { Button } from '../../src/components/Button';
import { Screen } from '../../src/components/Screen';
import { Text } from '../../src/components/Text';
import { PLAN_CARDS } from '../../src/features/entitlements/constants';
import { events } from '../../src/features/telemetry/events';
import { colors, fonts } from '../../src/theme/tokens';

export default function PaywallScreen() {
  const { surface = 'upgrade' } = useLocalSearchParams<{ surface?: string }>();
  const { t } = useTranslation();

  useEffect(() => {
    events.paywallViewed(surface);
  }, [surface]);

  return (
    <Screen scroll>
      <View style={{ paddingHorizontal: 18, paddingTop: 14, paddingBottom: 36, gap: 22 }}>
        <View
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <Text style={{ color: colors.accent, fontFamily: fonts.bodySemi, letterSpacing: 1.2 }}>
            FLIXY
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('paywall.closeA11y', 'Close upgrade plans')}
            // router.back() is a no-op when there is no history (e.g. opened
            // from a deep link); fall back so Close never strands the user.
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(app)'))}
            hitSlop={12}
            style={{
              minHeight: 44,
              minWidth: 44,
              justifyContent: 'center',
              alignItems: 'flex-end',
            }}
          >
            <Text style={{ color: colors.textMuted, fontFamily: fonts.bodySemi }}>
              {t('paywall.close', 'Close')}
            </Text>
          </Pressable>
        </View>

        <View style={{ gap: 8 }}>
          <Text
            style={{ color: colors.text, fontFamily: fonts.display, fontSize: 38, lineHeight: 42 }}
          >
            {t('paywall.title', 'Keep the reel moving.')}
          </Text>
          <Text style={{ color: colors.textMuted, fontFamily: fonts.body, lineHeight: 21 }}>
            {t(
              'paywall.subtitle',
              'Choose unlimited discovery, or make every recommendation sharper.',
            )}
          </Text>
        </View>

        {PLAN_CARDS.map((plan) => {
          const isGold = plan.id === 'gold';
          const isFuture = !plan.purchasable;
          return (
            <View
              key={plan.id}
              testID={`paywall-plan-${plan.id}`}
              style={{
                borderRadius: 18,
                borderWidth: 1,
                borderColor: isGold ? colors.accentBorder : colors.border,
                backgroundColor: isGold ? colors.accentDim : colors.surface,
                padding: 18,
                gap: 13,
                opacity: isFuture ? 0.72 : 1,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {isFuture ? (
                  <Clock3 size={19} color={colors.textMuted} />
                ) : isGold ? (
                  <Crown size={19} color={colors.accent} />
                ) : (
                  <InfinityIcon size={19} color={colors.text} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontFamily: fonts.bodyBold, fontSize: 18 }}>
                    {t(`paywall.plans.${plan.id}.headline`, plan.headline)}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontFamily: fonts.body, marginTop: 3 }}>
                    {t(`paywall.plans.${plan.id}.subtext`, plan.subtext)}
                  </Text>
                </View>
                {'badge' in plan && plan.badge ? (
                  <Text
                    style={{
                      color: isFuture ? colors.textMuted : colors.accent,
                      fontFamily: fonts.bodySemi,
                      fontSize: 11,
                    }}
                  >
                    {t(`paywall.plans.${plan.id}.badge`, plan.badge)}
                  </Text>
                ) : null}
              </View>
              <View style={{ gap: 7 }}>
                {plan.benefits.map((benefit, index) => (
                  <View
                    key={benefit}
                    style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}
                  >
                    <Check size={14} color={isFuture ? colors.textMuted : colors.accent} />
                    <Text style={{ color: colors.textMuted, fontFamily: fonts.body, fontSize: 12 }}>
                      {t(`paywall.plans.${plan.id}.benefit${index + 1}`, benefit)}
                    </Text>
                  </View>
                ))}
              </View>
              {plan.purchasable ? (
                // Mağaza faturalandırması bağlanana kadar satın alma yok:
                // sahte akış yerine devre dışı "Yakında" etiketi gösterilir.
                <Button
                  label={t('paywall.comingSoon', 'Coming soon')}
                  variant={isGold ? 'primary' : 'secondary'}
                  disabled
                />
              ) : null}
            </View>
          );
        })}
      </View>
    </Screen>
  );
}
