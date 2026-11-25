import { router } from 'expo-router';
import { Bookmark, Heart, X } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../../src/components/Button';
import { Screen } from '../../src/components/Screen';
import { Text } from '../../src/components/Text';
import { colors, fonts } from '../../src/theme/tokens';

/**
 * Onboarding girisi: (auth)/welcome zaten marka ekranini gosteriyor, bu yuzden
 * burada wordmark tekrarlanmaz; kisa bir "nasil calisir" tanitimi gosterilir.
 */
export default function OnboardingWelcome() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const steps = [
    { key: 'save', Icon: Heart, color: colors.accent, text: t('onboarding.introSave') },
    { key: 'skip', Icon: X, color: colors.textMuted, text: t('onboarding.introSkip') },
    { key: 'list', Icon: Bookmark, color: colors.accent, text: t('onboarding.introList') },
  ];
  return (
    <Screen scroll={false}>
      <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 20, gap: 24 }}>
        <Text
          style={{
            fontFamily: fonts.display,
            fontSize: 30,
            color: colors.text,
            lineHeight: 36,
          }}
        >
          {t('onboarding.introTitle')}
        </Text>
        <View style={{ gap: 16 }}>
          {steps.map(({ key, Icon, color, text }) => (
            <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 14,
                  backgroundColor: colors.accentDim,
                  borderWidth: 1,
                  borderColor: colors.accentBorder,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon size={20} color={color} strokeWidth={2.2} />
              </View>
              <Text
                style={{
                  flex: 1,
                  fontFamily: fonts.body,
                  fontSize: 15,
                  lineHeight: 22,
                  color: colors.text,
                }}
              >
                {text}
              </Text>
            </View>
          ))}
        </View>
      </View>

      <View style={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 16 }}>
        <Button
          label={t('common.getStarted', 'Get started')}
          onPress={() => router.push('/(onboarding)/region')}
        />
      </View>
    </Screen>
  );
}
