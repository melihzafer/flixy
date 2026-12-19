import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

import { logger } from '../../lib/logger';
import {
  DEFAULT_NOTIFICATION_CATEGORY_PREFS,
  type NotificationCategoryPrefs,
} from './notificationCopy';

const STORAGE_KEY = 'flixy.notifications.categories.v1';

const listeners = new Set<(next: NotificationCategoryPrefs) => void>();
let cachedPrefs: NotificationCategoryPrefs | null = null;

function parsePrefs(raw: string | null): NotificationCategoryPrefs {
  if (!raw) return DEFAULT_NOTIFICATION_CATEGORY_PREFS;
  try {
    const parsed = JSON.parse(raw) as Partial<NotificationCategoryPrefs>;
    return {
      movieNight:
        typeof parsed.movieNight === 'boolean'
          ? parsed.movieNight
          : DEFAULT_NOTIFICATION_CATEGORY_PREFS.movieNight,
      watchlistNudge:
        typeof parsed.watchlistNudge === 'boolean'
          ? parsed.watchlistNudge
          : DEFAULT_NOTIFICATION_CATEGORY_PREFS.watchlistNudge,
      midweekSpark:
        typeof parsed.midweekSpark === 'boolean'
          ? parsed.midweekSpark
          : DEFAULT_NOTIFICATION_CATEGORY_PREFS.midweekSpark,
    };
  } catch {
    return DEFAULT_NOTIFICATION_CATEGORY_PREFS;
  }
}

export async function getNotificationCategoryPrefs(): Promise<NotificationCategoryPrefs> {
  if (cachedPrefs) return cachedPrefs;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    cachedPrefs = parsePrefs(raw);
    return cachedPrefs;
  } catch (err) {
    logger.warn('notif.prefs_read_failed', { err: String(err) });
    return DEFAULT_NOTIFICATION_CATEGORY_PREFS;
  }
}

export async function saveNotificationCategoryPrefs(
  patch: Partial<NotificationCategoryPrefs>,
): Promise<NotificationCategoryPrefs> {
  const current = await getNotificationCategoryPrefs();
  const next: NotificationCategoryPrefs = { ...current, ...patch };
  cachedPrefs = next;
  for (const fn of listeners) fn(next);
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (err) {
    logger.warn('notif.prefs_write_failed', { err: String(err) });
  }
  return next;
}

export function __resetNotificationPrefsCacheForTests() {
  cachedPrefs = null;
}

export function useNotificationCategoryPrefs() {
  const [prefs, setPrefs] = useState<NotificationCategoryPrefs>(
    cachedPrefs ?? DEFAULT_NOTIFICATION_CATEGORY_PREFS,
  );
  const [loaded, setLoaded] = useState(!!cachedPrefs);

  useEffect(() => {
    let active = true;
    listeners.add(setPrefs);
    if (!cachedPrefs) {
      void getNotificationCategoryPrefs().then((loadedPrefs) => {
        if (!active) return;
        setPrefs(loadedPrefs);
        setLoaded(true);
      });
    }
    return () => {
      active = false;
      listeners.delete(setPrefs);
    };
  }, []);

  const update = useCallback(async (patch: Partial<NotificationCategoryPrefs>) => {
    return saveNotificationCategoryPrefs(patch);
  }, []);

  return { prefs, loaded, update };
}
