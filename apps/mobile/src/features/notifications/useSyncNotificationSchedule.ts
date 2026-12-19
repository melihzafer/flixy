import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';

import { syncScheduledNotifications } from '../../lib/notifications';
import { useUserPreferences } from '../onboarding/hooks';
import { useWatchlist } from '../watchlist/hooks';
import type { NotificationWatchlistPick } from './notificationCopy';
import { useNotificationCategoryPrefs } from './notificationPrefs';

/**
 * Keeps scheduled Android/iOS local notifications personalized with the user's
 * current unwatched watchlist titles, active language, and category choices.
 * Runs silently on native builds only; never prompts for permission.
 */
export function useSyncNotificationSchedule() {
  const { i18n } = useTranslation();
  const { data: prefs } = useUserPreferences();
  const { entries } = useWatchlist('all');
  const { prefs: categories, loaded: categoriesLoaded } = useNotificationCategoryPrefs();
  const enabled = !!prefs?.notifications_enabled;

  const watchlistPicks = useMemo<NotificationWatchlistPick[]>(
    () =>
      entries.flatMap(({ item, title }) =>
        title
          ? [
              {
                titleId: item.titleId,
                title: title.title,
                priority: item.priority,
                watchedAt: item.watchedAt ?? null,
              },
            ]
          : [],
      ),
    [entries],
  );

  // Deduplicate syncs using a compact fingerprint of what notifications use.
  const fingerprint = useMemo(() => {
    const topUnwatched = watchlistPicks
      .filter((p) => !p.watchedAt)
      .slice(0, 3)
      .map((p) => `${p.titleId}:${p.priority}`)
      .join(',');
    return [
      enabled ? '1' : '0',
      i18n.language,
      categories.movieNight ? '1' : '0',
      categories.watchlistNudge ? '1' : '0',
      categories.midweekSpark ? '1' : '0',
      watchlistPicks.filter((p) => !p.watchedAt).length,
      topUnwatched,
    ].join('|');
  }, [enabled, i18n.language, categories, watchlistPicks]);

  const lastSynced = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web' || !enabled || !categoriesLoaded) return;
    if (lastSynced.current === fingerprint) return;
    lastSynced.current = fingerprint;
    void syncScheduledNotifications({
      categories,
      watchlist: watchlistPicks,
      language: i18n.language,
    });
  }, [enabled, categoriesLoaded, fingerprint, categories, watchlistPicks, i18n.language]);
}
