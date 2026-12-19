import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Screen } from '../../src/components/Screen';
import { Text } from '../../src/components/Text';
import { useSession } from '../../src/features/auth/useSession';
import { useUpdatePreferences } from '../../src/features/onboarding/hooks';
import { track } from '../../src/lib/analytics';
import { logger } from '../../src/lib/logger';
import {
  requestPermissionOnly,
  requestPushPermissionAndRegister,
} from '../../src/lib/notifications';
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
      {Array.from({ length: total }, (_, i) => `notifications-dot-${i}`).map((key, i) => (
        <View
          key={key}
          style={{
            height: 3,
            borderRadius: 2,
            flex: 1,
            backgroundColor:
              i < current
                ? colors.accent
                : i === current
                  ? 'rgba(255,77,28,0.5)'
                  : 'rgba(255,255,255,0.1)',
          }}
        />
      ))}
    </View>
  );
}

export default function NotificationsStep() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const update = useUpdatePreferences();
  const { data: session } = useSession();
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const working = busy || update.isPending;

  const finish = (enabled: boolean) => {
    setSaveFailed(false);
    update.mutate(
      {
        notifications_enabled: enabled,
        onboarding_completed_at: new Date().toISOString(),
      },
      {
        onSuccess: () => router.replace('/(app)'),
        onError: (e) => {
          logger.warn('notifications.finish failed', { message: (e as Error).message });
          setSaveFailed(true);
        },
      },
    );
  };

  const onAllow = async () => {
    if (working) return;
    setBusy(true);
    setDenied(false);
    try {
      const userId = session?.user?.id;
      if (userId) {
        const token = await requestPushPermissionAndRegister(userId);
        if (token) finish(true);
        else setDenied(true);
      } else {
        const granted = await requestPermissionOnly();
        if (granted) finish(true);
        else setDenied(true);
      }
    } catch (e) {
      logger.warn('notifications.request failed', { message: (e as Error).message });
      setDenied(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll={false}>
      <Dots current={4} total={5} />

      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 20,
          gap: 14,
        }}
      >
        <View
          style={{
            width: 82,
            height: 82,
            borderRadius: 26,
            backgroundColor: colors.accentDim,
            borderWidth: 1,
            borderColor: colors.accentBorder,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text
            allowFontScaling={false}
            style={{
              fontFamily: fonts.display,
              fontSize: 38,
              lineHeight: 44,
              color: colors.accent,
              textAlign: 'center',
              includeFontPadding: false,
              textAlignVertical: 'center',
            }}
          >
            F
          </Text>
        </View>
        <Text
          style={{
            fontFamily: fonts.display,
            fontSize: 28,
            color: colors.text,
            textAlign: 'center',
            lineHeight: 34,
            maxWidth: 320,
            paddingHorizontal: 8,
          }}
        >
          {t('onboarding.notificationsTitle', 'Stay in the loop')}
        </Text>
        <Text
          style={{
            fontSize: 13,
            color: 'rgba(245,245,240,0.45)',
            textAlign: 'center',
            lineHeight: 20,
            maxWidth: 280,
            fontFamily: fonts.body,
          }}
        >
          {t(
            'onboarding.notificationsHelp',
            "We'll let you know when titles leave your services, or when something new lands that you'll love.",
          )}
        </Text>
        {denied ? (
          <View style={{ alignItems: 'center', gap: 8 }}>
            <Text
              style={{
                fontSize: 13,
                color: colors.left,
                textAlign: 'center',
                lineHeight: 20,
                maxWidth: 300,
                fontFamily: fonts.body,
              }}
            >
              {t(
                'onboarding.notificationsDenied',
                'Notifications are off. You can turn them on any time in your phone settings.',
              )}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                Linking.openSettings().catch((e) =>
                  logger.warn('notifications.openSettings failed', { message: String(e) }),
                );
              }}
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}
            >
              <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: colors.accent }}>
                {t('onboarding.notificationsOpenSettings', 'Open settings')}
              </Text>
            </Pressable>
          </View>
        ) : null}
        {saveFailed ? (
          <Text
            style={{
              fontSize: 13,
              color: colors.left,
              textAlign: 'center',
              lineHeight: 20,
              maxWidth: 300,
              fontFamily: fonts.body,
            }}
          >
            {t('onboarding.notificationsSaveFailed', "We couldn't save that. Please try again.")}
          </Text>
        ) : null}
      </View>

      <View
        style={{
          paddingHorizontal: 20,
          paddingBottom: 0,
          gap: 10,
        }}
      >
        <Pressable
          accessibilityRole="button"
          onPress={onAllow}
          disabled={working}
          style={{
            width: '100%',
            height: 54,
            backgroundColor: colors.accent,
            borderRadius: 14,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: working ? 0.7 : 1,
          }}
        >
          <Text
            style={{
              fontFamily: fonts.bodySemi,
              fontSize: 16,
              color: colors.onAccent,
            }}
          >
            {t('onboarding.notificationsEnable', 'Enable notifications')}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('onboarding.notificationsSkip', 'Maybe later')}
          hitSlop={8}
          disabled={working}
          onPress={() => {
            track('onboarding_notifications_dismissed');
            finish(false);
          }}
          style={{
            width: '100%',
            minHeight: 44,
            paddingVertical: 16,
            marginBottom: insets.bottom + 16,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text
            style={{
              fontFamily: fonts.body,
              fontSize: 14,
              color: 'rgba(245,245,240,0.6)',
            }}
          >
            {t('onboarding.notificationsSkip', 'Maybe later')}
          </Text>
        </Pressable>
      </View>
    </Screen>
  );
}
