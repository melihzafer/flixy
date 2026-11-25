import Constants, { ExecutionEnvironment } from 'expo-constants';
import { type Href, router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { logger } from '../../lib/logger';

/**
 * Listens for incoming push notifications and routes the user to the title
 * detail screen if the payload carries a `titleId`. Covers both cold-start
 * (last-response) and warm taps (subscribe).
 *
 * Gated to skip in Expo Go (SDK 53+ removed remote-push support there and
 * importing expo-notifications triggers an auto-registration side-effect that
 * crashes). Use a development build to exercise the real path.
 */
export function useNotificationDeepLinks() {
  useEffect(() => {
    if (
      Platform.OS === 'web' ||
      Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    ) {
      logger.info('notif.skip_unsupported_env');
      return;
    }

    let mounted = true;
    // Dynamic require avoids loading expo-notifications (and its
    // auto-registration side-effects) when running inside Expo Go.
    const Notifications: NotificationsModule = require('expo-notifications');

    Notifications.getLastNotificationResponseAsync()
      .then((resp) => {
        if (!mounted || !resp) return;
        handle(resp as NotificationResponseLike);
        // Aynı cold-start yanıtı layout remount'unda tekrar teslim edilmesin.
        Notifications.clearLastNotificationResponseAsync?.()?.catch(() => undefined);
      })
      .catch((err: unknown) => {
        logger.warn('notif.last_response_failed', { err: String(err) });
      });

    const sub = Notifications.addNotificationResponseReceivedListener((resp) =>
      handle(resp as NotificationResponseLike),
    );
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
}

type NotificationsModule = typeof import('expo-notifications');

type NotificationResponseLike = {
  notification: {
    request: { identifier?: string; content: { data?: { titleId?: unknown; url?: unknown } } };
  };
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Yalnızca uygulama içi, auth olmayan rotalar; payload'dan gelen rastgele path'e gitme.
const ALLOWED_URL_RE = /^\/\(app\)\/(?:\(tabs\)\/)?[A-Za-z0-9_\-/]*$/;
const MAX_HANDLED = 50;
const handledIds = new Set<string>();

export function isSafeNotificationUrl(url: unknown): url is string {
  return (
    typeof url === 'string' && url.length <= 200 && !url.includes('..') && ALLOWED_URL_RE.test(url)
  );
}

function handle(resp: NotificationResponseLike) {
  const identifier = resp.notification.request.identifier;
  if (identifier) {
    if (handledIds.has(identifier)) return;
    handledIds.add(identifier);
    if (handledIds.size > MAX_HANDLED) {
      const oldest = handledIds.values().next().value;
      if (oldest !== undefined) handledIds.delete(oldest);
    }
  }
  const data = resp.notification.request.content.data;
  if (!data) return;
  try {
    if (typeof data.titleId === 'string' && UUID_RE.test(data.titleId)) {
      router.push({ pathname: '/(app)/title/[id]', params: { id: data.titleId } });
    } else if (isSafeNotificationUrl(data.url)) {
      router.push(data.url as Href);
    } else if (data.titleId || data.url) {
      logger.warn('notif.deep_link_rejected');
    }
  } catch (err) {
    logger.warn('notif.deep_link_failed', { err: String(err) });
  }
}
