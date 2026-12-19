import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect } from 'react';
import { Alert, Linking, Platform } from 'react-native';

import i18n from '../../i18n';
import { track } from '../../lib/analytics';
import { logger } from '../../lib/logger';
import { requestPermissionOnly, requestPushPermissionAndRegister } from '../../lib/notifications';
import { useSession } from '../auth/useSession';
import { useUpdatePreferences, useUserPreferences } from '../onboarding/hooks';

/**
 * Bildirim izni baglam icinde istenir: kullanici ilk kez bir seyi watchlist'e
 * kaydettikten sonra once uygulama ici "soft prompt", kabul edilirse isletim
 * sistemi izin penceresi. Reddedilirse ayarlara giden bir kurtarma yolu sunulur.
 * Ayarlar > Bildirimler yolu ayrica durur.
 */

const ASKED_KEY = 'flixy.notifications.postSavePromptShown.v1';

// Ayni oturumda birden fazla ekran ayni anda tetiklemesin.
let promptedThisSession = false;

/** Test icin modul durumunu sifirlar. */
export function __resetPostSavePromptForTests() {
  promptedThisSession = false;
}

async function wasAsked(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(ASKED_KEY)) === '1';
  } catch {
    // Depolama okunamazsa kullaniciyi rahatsiz etme.
    return true;
  }
}

async function markAsked() {
  try {
    await AsyncStorage.setItem(ASKED_KEY, '1');
  } catch (e) {
    logger.warn('notifications.postSavePrompt.persist_failed', { message: String(e) });
  }
}

function openSettings() {
  Linking.openSettings().catch((e) =>
    logger.warn('notifications.openSettings failed', { message: String(e) }),
  );
}

export function usePostSaveNotificationPrompt(savedCount: number) {
  const { data: session } = useSession();
  const userId = session?.user?.id ?? null;
  const { data: prefs } = useUserPreferences();
  const update = useUpdatePreferences();
  const onboarded = !!prefs?.onboarding_completed_at;
  const alreadyOn = !!prefs?.notifications_enabled;
  const { mutate } = update;

  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (promptedThisSession || savedCount < 1 || !userId || !prefs || !onboarded || alreadyOn) {
      return;
    }
    promptedThisSession = true;

    // Bagimlilik degisse bile akis iptal edilmez: bayrak zaten set, yeniden
    // calisan effect girmez; iptal etmek istemin hic gosterilmemesine yol acardi.
    void (async () => {
      if (await wasAsked()) return;
      await markAsked();
      track('notifications_soft_prompt_shown');

      const t = i18n.t.bind(i18n);
      const enable = async () => {
        track('notifications_soft_prompt_accepted');
        try {
          const granted = (await requestPushPermissionAndRegister(userId))
            ? true
            : await requestPermissionOnly();
          if (granted) {
            mutate({ notifications_enabled: true });
            return;
          }
        } catch (e) {
          logger.warn('notifications.postSavePrompt.request_failed', { message: String(e) });
        }
        // Reddedildi: ayarlara giden kurtarma yolu.
        Alert.alert(t('notifications.softDeniedTitle'), t('onboarding.notificationsDenied'), [
          { text: t('notifications.softNotNow'), style: 'cancel' },
          { text: t('onboarding.notificationsOpenSettings'), onPress: openSettings },
        ]);
      };

      Alert.alert(t('notifications.softTitle'), t('notifications.softBody'), [
        {
          text: t('notifications.softNotNow'),
          style: 'cancel',
          onPress: () => track('notifications_soft_prompt_dismissed'),
        },
        { text: t('notifications.softEnable'), onPress: () => void enable() },
      ]);
    })();
  }, [savedCount, userId, prefs, onboarded, alreadyOn, mutate]);
}
