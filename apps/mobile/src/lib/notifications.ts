import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

import {
  type BuiltNotificationContent,
  DEFAULT_NOTIFICATION_CATEGORY_PREFS,
  NOTIFICATION_CHANNELS,
  type NotificationCategoryPrefs,
  type NotificationWatchlistPick,
  buildPreviewNotification,
  buildWeeklyNotificationPlan,
} from '../features/notifications/notificationCopy';
import { getNotificationCategoryPrefs } from '../features/notifications/notificationPrefs';
import i18n from '../i18n';
import { logger } from './logger';
import { isSupabaseConfigured, supabase } from './supabase';

/**
 * Push & local notifications setup (FSD § 3.12).
 *
 * Android 13+ requires creating notification channels BEFORE requesting
 * POST_NOTIFICATIONS permission so the OS prompt is shown reliably and
 * notifications deliver with proper importance, sound, and brand accent.
 *
 * Gated to skip in Expo Go (SDK 53+ removed remote-push support there, and
 * statically importing expo-notifications triggers an auto-registration side
 * effect that throws). Use a development or release build to exercise native
 * delivery.
 */

type NotificationsModule = typeof import('expo-notifications');

const MANAGED_TYPES = new Set([
  'movie_night',
  'watchlist_nudge',
  'midweek_spark',
  'watchlist_reminder',
]);

const BRAND_ACCENT = '#FF4D1C';

function isNativeSupported(): boolean {
  return (
    Platform.OS !== 'web' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient
  );
}

function loadNotifications(): NotificationsModule | null {
  if (!isNativeSupported()) return null;
  return require('expo-notifications') as NotificationsModule;
}

let handlerInstalled = false;
let channelsConfigured = false;
let categoriesRegistered = false;

function getNotifications(): NotificationsModule | null {
  const mod = loadNotifications();
  if (mod && !handlerInstalled) {
    mod.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    handlerInstalled = true;
  }
  return mod;
}

// Install foreground handler immediately on native builds so banners show while open.
getNotifications();

const CATEGORIES = [
  {
    identifier: 'flixy.movie_night',
    actions: [
      { identifier: 'view', buttonTitle: 'Watch now', options: { opensAppToForeground: true } },
      { identifier: 'dismiss', buttonTitle: 'Later', options: { isDestructive: false } },
    ],
  },
  {
    identifier: 'flixy.weekly_picks',
    actions: [
      { identifier: 'view', buttonTitle: 'Open list', options: { opensAppToForeground: true } },
      { identifier: 'dismiss', buttonTitle: 'Dismiss', options: { isDestructive: true } },
    ],
  },
  {
    identifier: 'flixy.new_for_you',
    actions: [
      { identifier: 'open', buttonTitle: 'Swipe now', options: { opensAppToForeground: true } },
      { identifier: 'dismiss', buttonTitle: 'Dismiss', options: { isDestructive: false } },
    ],
  },
];

/**
 * Registers Android notification channels with Flixy's brand orange light and
 * appropriate importance. Safe no-op on iOS/web.
 */
export async function ensureAndroidNotificationChannels(): Promise<void> {
  const Notifications = getNotifications();
  if (!Notifications || Platform.OS !== 'android' || channelsConfigured) return;

  const high = Notifications.AndroidImportance?.HIGH ?? 4;
  const standard = Notifications.AndroidImportance?.DEFAULT ?? 3;
  const publicVis = Notifications.AndroidNotificationVisibility?.PUBLIC ?? 1;

  try {
    await Promise.all([
      Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.movieNight, {
        name: 'Movie Night Picks',
        description: 'Friday night movie recommendations and instant previews',
        importance: high,
        sound: 'default',
        enableVibrate: true,
        vibrationPattern: [0, 180, 100, 180],
        enableLights: true,
        lightColor: BRAND_ACCENT,
        lockscreenVisibility: publicVis,
        showBadge: true,
      }),
      Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.watchlist, {
        name: 'Watchlist Reminders',
        description: 'Friendly nudges about movies and shows waiting on your list',
        importance: standard,
        sound: 'default',
        enableVibrate: true,
        vibrationPattern: [0, 150],
        enableLights: true,
        lightColor: BRAND_ACCENT,
        lockscreenVisibility: publicVis,
      }),
      Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.taste, {
        name: 'Fresh & Fun Nudges',
        description: 'Mid-week roulette spins and quick-swipe sparks',
        importance: standard,
        sound: 'default',
        enableVibrate: true,
        vibrationPattern: [0, 120],
        enableLights: true,
        lightColor: BRAND_ACCENT,
        lockscreenVisibility: publicVis,
      }),
    ]);
    channelsConfigured = true;
  } catch (err) {
    logger.warn('notif.android_channels_failed', { err: String(err) });
  }
}

export async function ensureNotificationCategories(): Promise<void> {
  const Notifications = getNotifications();
  if (categoriesRegistered || !Notifications) return;
  try {
    for (const c of CATEGORIES) {
      await Notifications.setNotificationCategoryAsync(c.identifier, c.actions);
    }
    categoriesRegistered = true;
  } catch (err) {
    logger.warn('notif.categories_failed', { err: String(err) });
  }
}

export async function getNotificationPermissionStatus(): Promise<
  'granted' | 'denied' | 'undetermined' | 'unsupported'
> {
  const Notifications = getNotifications();
  if (!Notifications) return 'unsupported';
  try {
    const settings = await Notifications.getPermissionsAsync();
    if (
      settings.granted ||
      settings.ios?.status === Notifications.IosAuthorizationStatus?.PROVISIONAL
    ) {
      return 'granted';
    }
    if (settings.canAskAgain === false || settings.status === 'denied') {
      return 'denied';
    }
    return 'undetermined';
  } catch (err) {
    logger.warn('notif.permission_check_failed', { err: String(err) });
    return 'undetermined';
  }
}

async function cancelManagedNotifications(Notifications: NotificationsModule): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  for (const notif of scheduled) {
    const type = notif.content.data?.type;
    if (typeof type === 'string' && MANAGED_TYPES.has(type)) {
      await Notifications.cancelScheduledNotificationAsync(notif.identifier);
    }
  }
}

export async function cancelAllFlixyNotifications(): Promise<void> {
  const Notifications = getNotifications();
  if (!Notifications) return;
  try {
    await cancelManagedNotifications(Notifications);
    logger.info('notif.all_managed_cancelled');
  } catch (err) {
    logger.warn('notif.cancel_all_failed', { err: String(err) });
  }
}

export async function syncScheduledNotifications(options?: {
  categories?: NotificationCategoryPrefs | undefined;
  watchlist?: readonly NotificationWatchlistPick[] | undefined;
  language?: string | null | undefined;
  seed?: number | undefined;
}): Promise<string[]> {
  const Notifications = getNotifications();
  if (!Notifications) return [];

  try {
    await ensureAndroidNotificationChannels();
    await ensureNotificationCategories();

    const categories = options?.categories ?? (await getNotificationCategoryPrefs());
    const watchlist = options?.watchlist ?? [];
    const language = options?.language ?? i18n.language;
    const seed = options?.seed ?? Math.floor(Date.now() / (24 * 60 * 60 * 1000));

    await cancelManagedNotifications(Notifications);

    const plan = buildWeeklyNotificationPlan({
      categories,
      watchlist,
      language,
      seed,
    });

    const weeklyType = Notifications.SchedulableTriggerInputTypes?.WEEKLY ?? 'weekly';
    const scheduledIds: string[] = [];

    for (const slot of plan) {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: slot.title,
          body: slot.body,
          sound: 'default',
          color: BRAND_ACCENT,
          data: slot.data,
          categoryIdentifier: slot.categoryIdentifier,
        },
        trigger: {
          type: weeklyType,
          weekday: slot.weekday,
          hour: slot.hour,
          minute: slot.minute,
          ...(Platform.OS === 'android' ? { channelId: slot.channelId } : {}),
        } as Parameters<NotificationsModule['scheduleNotificationAsync']>[0]['trigger'],
      });
      scheduledIds.push(id);
    }

    logger.info('notif.schedule_synced', { count: scheduledIds.length });
    return scheduledIds;
  } catch (err) {
    logger.warn('notif.schedule_sync_failed', { err: String(err) });
    return [];
  }
}

/** Backwards-compatible wrapper used by legacy callers. */
export async function scheduleWeeklyReminder(): Promise<string | null> {
  const ids = await syncScheduledNotifications({
    categories: DEFAULT_NOTIFICATION_CATEGORY_PREFS,
  });
  return ids[0] ?? null;
}

/**
 * Schedules a fun, personalized local notification to fire in 3 seconds on
 * Android/iOS so the user can feel and test it immediately. Always returns the
 * generated content so web can display an inline preview card too.
 */
export async function sendFunPreviewNotification(options?: {
  watchlist?: readonly NotificationWatchlistPick[];
  language?: string | null;
  seed?: number;
}): Promise<{ delivered: boolean; content: BuiltNotificationContent }> {
  const content = buildPreviewNotification({
    watchlist: options?.watchlist ?? [],
    language: options?.language ?? i18n.language,
    ...(options?.seed !== undefined ? { seed: options.seed } : {}),
  });

  const Notifications = getNotifications();
  if (!Notifications) {
    return { delivered: false, content };
  }

  try {
    await ensureAndroidNotificationChannels();
    await ensureNotificationCategories();

    const perm = await Notifications.getPermissionsAsync();
    let granted =
      perm.granted || perm.ios?.status === Notifications.IosAuthorizationStatus?.PROVISIONAL;
    if (!granted) {
      const req = await Notifications.requestPermissionsAsync();
      granted = req.granted;
    }
    if (!granted) {
      return { delivered: false, content };
    }

    const timeIntervalType =
      Notifications.SchedulableTriggerInputTypes?.TIME_INTERVAL ?? 'timeInterval';

    await Notifications.scheduleNotificationAsync({
      content: {
        title: content.title,
        body: content.body,
        sound: 'default',
        color: BRAND_ACCENT,
        data: content.data,
        categoryIdentifier: content.categoryIdentifier,
      },
      trigger: {
        type: timeIntervalType,
        seconds: 3,
        repeats: false,
        ...(Platform.OS === 'android' ? { channelId: content.channelId } : {}),
      } as Parameters<NotificationsModule['scheduleNotificationAsync']>[0]['trigger'],
    });
    logger.info('notif.preview_scheduled');
    return { delivered: true, content };
  } catch (err) {
    logger.warn('notif.preview_failed', { err: String(err) });
    return { delivered: false, content };
  }
}

async function persistPushToken(userId: string, token: string): Promise<void> {
  if (!isSupabaseConfigured || !token || token === 'local-token') return;
  try {
    const platform =
      Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : ('android' as const);
    const { error } = await supabase.from('user_push_tokens').upsert(
      {
        user_id: userId,
        token,
        platform,
        last_seen_at: new Date().toISOString(),
        disabled_at: null,
      },
      { onConflict: 'user_id,token' },
    );
    if (error) {
      logger.warn('notif.token_persist_error', { message: error.message });
    }
  } catch (err) {
    logger.warn('notif.token_persist_failed', { err: String(err) });
  }
}

export async function disablePushTokensForUser(userId?: string | null): Promise<void> {
  if (!isSupabaseConfigured || !userId) return;
  try {
    const { error } = await supabase
      .from('user_push_tokens')
      .update({ disabled_at: new Date().toISOString() })
      .eq('user_id', userId)
      .is('disabled_at', null);
    if (error) {
      logger.warn('notif.token_disable_error', { message: error.message });
    }
  } catch (err) {
    logger.warn('notif.token_disable_failed', { err: String(err) });
  }
}

export async function requestPushPermissionAndRegister(
  userId: string,
  options?: {
    watchlist?: readonly NotificationWatchlistPick[];
    isAnonymous?: boolean;
  },
): Promise<string | null> {
  const Notifications = getNotifications();
  if (!Notifications) {
    logger.info('notif.skip_in_expo_go');
    return null;
  }

  // Android 13+: create channels BEFORE requesting runtime permission.
  await ensureAndroidNotificationChannels();
  await ensureNotificationCategories();

  const settings = await Notifications.getPermissionsAsync();
  let granted =
    settings.granted || settings.ios?.status === Notifications.IosAuthorizationStatus?.PROVISIONAL;
  if (!granted) {
    const req = await Notifications.requestPermissionsAsync();
    granted = req.granted;
  }
  if (!granted) {
    logger.info('notif.permission_denied');
    return null;
  }

  await syncScheduledNotifications({ watchlist: options?.watchlist });

  try {
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)
      ?.eas?.projectId;
    const tokenResp = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync();
    const token = tokenResp.data;
    if (!options?.isAnonymous) {
      await persistPushToken(userId, token);
    }
    logger.info('notif.token_registered', { userId });
    return token;
  } catch (err) {
    logger.warn('notif.token_get_failed_using_local_token', { err: String(err) });
    return 'local-token';
  }
}

export async function requestPermissionOnly(options?: {
  watchlist?: readonly NotificationWatchlistPick[];
}): Promise<boolean> {
  const Notifications = getNotifications();
  if (!Notifications) return false;

  await ensureAndroidNotificationChannels();
  await ensureNotificationCategories();

  const { status } = await Notifications.requestPermissionsAsync();
  const granted = status === 'granted';
  if (granted) {
    await syncScheduledNotifications({ watchlist: options?.watchlist });
  }
  return granted;
}

/** Test-only reset for module-level channel/category flags. */
export function __resetNotificationsStateForTests() {
  handlerInstalled = false;
  channelsConfigured = false;
  categoriesRegistered = false;
}
