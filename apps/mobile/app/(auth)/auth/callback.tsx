import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, View } from 'react-native';

import { completeOAuthCallbackUrl } from '@/features/auth/oauthCallback';
import { isPasswordRecoverySession, useSession } from '@/features/auth/useSession';
import { logger } from '@/lib/logger';
import { colors } from '@/theme/tokens';

export default function AuthCallback() {
  const router = useRouter();
  const { t } = useTranslation();
  const url = Linking.useURL();
  const { data: sessionData } = useSession();

  // If a session is already present, immediately redirect to root
  useEffect(() => {
    if (sessionData?.session && !isPasswordRecoverySession()) {
      logger.info('auth.callback: active session detected, redirecting to root');
      router.replace('/');
    }
  }, [sessionData, router]);

  // Handle the incoming callback URL
  useEffect(() => {
    let active = true;

    async function handleCallback() {
      if (!url) return;

      try {
        // Kod/token iceren URL loglanmaz.
        logger.info('auth.callback: processing URL');
        const result = await completeOAuthCallbackUrl(url, 'deep_link');
        if (result.handled && active) {
          if (isPasswordRecoverySession()) {
            // Sifre sifirlama linki: kullaniciyi yeni sifre belirleyecegi ekrana gotur.
            router.replace('/(app)/change-password');
          } else {
            logger.info('auth.callback: session established, redirecting to root');
            router.replace('/');
          }
        }
      } catch (err) {
        logger.warn('auth.callback: failed to complete callback', {
          message: err instanceof Error ? err.message : String(err),
        });
        if (active) {
          router.replace({ pathname: '/(auth)/welcome', params: { error: 'oauth' } });
        }
      }
    }

    void handleCallback();

    return () => {
      active = false;
    };
  }, [url, router]);

  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.bg,
      }}
    >
      <ActivityIndicator
        color={colors.text}
        size="large"
        accessibilityLabel={t('common.loading', 'Loading…')}
      />
    </View>
  );
}
