import { Bell, Clapperboard, Dices, Popcorn } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform, Pressable, StyleSheet, Switch, View } from 'react-native';

import { Button } from '../../src/components/Button';
import { SettingsRow } from '../../src/components/ListRow';
import { SettingsGroup, SettingsPage } from '../../src/components/SettingsPage';
import { Text } from '../../src/components/Text';
import { useSession } from '../../src/features/auth/useSession';
import type {
  BuiltNotificationContent,
  NotificationCategoryPrefs,
  NotificationWatchlistPick,
} from '../../src/features/notifications/notificationCopy';
import { useNotificationCategoryPrefs } from '../../src/features/notifications/notificationPrefs';
import { useUpdatePreferences, useUserPreferences } from '../../src/features/onboarding/hooks';
import { useWatchlist } from '../../src/features/watchlist/hooks';
import { logger } from '../../src/lib/logger';
import {
  cancelAllFlixyNotifications,
  disablePushTokensForUser,
  requestPermissionOnly,
  requestPushPermissionAndRegister,
  sendFunPreviewNotification,
  syncScheduledNotifications,
} from '../../src/lib/notifications';
import { colors, fonts, spacing } from '../../src/theme/tokens';

function AccessibleSwitch({
  checked,
  disabled,
  label,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle: (next: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled: !!disabled }}
      disabled={disabled}
      onPress={() => onToggle(!checked)}
      style={styles.switchTouch}
    >
      <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants">
        <Switch
          accessible={false}
          focusable={false}
          value={checked}
          disabled={disabled}
          onValueChange={onToggle}
          trackColor={{ false: colors.surface3, true: colors.accent }}
          thumbColor={colors.text}
        />
      </View>
    </Pressable>
  );
}

export default function SettingsNotifications() {
  const { t, i18n } = useTranslation();
  const { data: session } = useSession();
  const { data: prefs } = useUserPreferences();
  const { entries } = useWatchlist('all');
  const update = useUpdatePreferences();
  const { prefs: categories, update: updateCategories } = useNotificationCategoryPrefs();

  const [busy, setBusy] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [previewSeed, setPreviewSeed] = useState(0);
  const [previewCard, setPreviewCard] = useState<{
    delivered: boolean;
    content: BuiltNotificationContent;
  } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);

  const pushEnabled = !!prefs?.notifications_enabled;
  const working = busy || update.isPending;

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

  const handleToggleMaster = async (next: boolean) => {
    if (working) return;
    setPermissionDenied(false);

    if (Platform.OS === 'web') {
      update.mutate({ notifications_enabled: next });
      return;
    }

    setBusy(true);
    try {
      if (next) {
        const userId = session?.user?.id;
        const granted = userId
          ? !!(await requestPushPermissionAndRegister(userId, {
              watchlist: watchlistPicks,
              isAnonymous: !!session?.isAnonymous,
            }))
          : await requestPermissionOnly({ watchlist: watchlistPicks });

        if (!granted) {
          setPermissionDenied(true);
          return;
        }
        await syncScheduledNotifications({
          categories,
          watchlist: watchlistPicks,
          language: i18n.language,
        });
        update.mutate({ notifications_enabled: true });
      } else {
        await cancelAllFlixyNotifications();
        if (session?.user?.id && !session.isAnonymous) {
          await disablePushTokensForUser(session.user.id);
        }
        update.mutate({ notifications_enabled: false });
      }
    } catch (err) {
      logger.warn('settings.notifications.toggle_failed', { err: String(err) });
      setPermissionDenied(next);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCategory = async (key: keyof NotificationCategoryPrefs, next: boolean) => {
    const updated = await updateCategories({ [key]: next });
    if (pushEnabled && Platform.OS !== 'web') {
      await syncScheduledNotifications({
        categories: updated,
        watchlist: watchlistPicks,
        language: i18n.language,
      });
    }
  };

  const handleSendPreview = async () => {
    if (previewBusy) return;
    setPreviewBusy(true);
    setPermissionDenied(false);
    try {
      const nextSeed = previewSeed + 1;
      setPreviewSeed(nextSeed);
      const result = await sendFunPreviewNotification({
        watchlist: watchlistPicks,
        language: i18n.language,
        seed: nextSeed,
      });
      setPreviewCard(result);
      if (Platform.OS !== 'web' && !result.delivered) {
        setPermissionDenied(true);
      }
    } finally {
      setPreviewBusy(false);
    }
  };

  const openPhoneSettings = () => {
    Linking.openSettings().catch((e) =>
      logger.warn('notifications.openSettings failed', { message: String(e) }),
    );
  };

  return (
    <SettingsPage
      title={t('settingsPages.notifications.title', 'Notifications')}
      subtitle={t(
        'settingsPages.notifications.subtitle',
        'Playful movie-night nudges, never spam. Pick only the ones you want.',
      )}
      bodyInset={false}
    >
      <SettingsGroup topInset={false}>
        <SettingsRow
          label={t('settingsPages.notifications.push', 'Push')}
          value={pushEnabled ? t('profile.on', 'On') : t('profile.off', 'Off')}
          subtitle={
            update.isError
              ? t('settingsPages.notifications.pushError', "Couldn't save that. Try again.")
              : t(
                  'settingsPages.notifications.pushSub',
                  'Movie-night picks, watchlist nudges, and mid-week surprises.',
                )
          }
          subtitleNumberOfLines={3}
          leading={
            <View style={styles.iconShell}>
              <Bell size={17} color={pushEnabled ? colors.accent : colors.textMuted} />
            </View>
          }
          // Satir etkilesimsiz; tek etkilesimli oge Switch (ekran okuyucu iki kez okumasin).
          accessible={false}
          trailing={
            <AccessibleSwitch
              checked={pushEnabled}
              disabled={working}
              label={t('settingsPages.notifications.push', 'Push notifications')}
              onToggle={(next) => void handleToggleMaster(next)}
            />
          }
        />
      </SettingsGroup>

      {permissionDenied ? (
        <View style={styles.deniedBox}>
          <Text style={styles.deniedText}>
            {t(
              'onboarding.notificationsDenied',
              'Notifications are off. You can turn them on any time in your phone settings.',
            )}
          </Text>
          <Button
            variant="secondary"
            label={t('onboarding.notificationsOpenSettings', 'Open settings')}
            onPress={openPhoneSettings}
          />
        </View>
      ) : null}

      <SettingsGroup
        title={t('settingsPages.notifications.vibesSection', 'What we send')}
        topInset={false}
      >
        <SettingsRow
          label={t('settingsPages.notifications.movieNight', 'Friday movie night')}
          subtitle={t(
            'settingsPages.notifications.movieNightSub',
            'Fridays at 19:30 · A playful pick from your list before the endless scroll begins.',
          )}
          subtitleNumberOfLines={3}
          disabled={!pushEnabled}
          leading={
            <View style={styles.iconShell}>
              <Popcorn size={17} color={colors.accent} />
            </View>
          }
          accessible={false}
          trailing={
            <AccessibleSwitch
              checked={categories.movieNight}
              disabled={!pushEnabled}
              label={t('settingsPages.notifications.movieNight', 'Friday movie night')}
              onToggle={(next) => void handleToggleCategory('movieNight', next)}
            />
          }
        />
        <SettingsRow
          label={t('settingsPages.notifications.watchlistNudge', 'Watchlist nudges')}
          subtitle={t(
            'settingsPages.notifications.watchlistNudgeSub',
            'Sundays at 18:00 · Friendly reminders about titles still waiting on your shelf.',
          )}
          subtitleNumberOfLines={3}
          disabled={!pushEnabled}
          leading={
            <View style={styles.iconShell}>
              <Clapperboard size={17} color={colors.textMuted} />
            </View>
          }
          accessible={false}
          trailing={
            <AccessibleSwitch
              checked={categories.watchlistNudge}
              disabled={!pushEnabled}
              label={t('settingsPages.notifications.watchlistNudge', 'Watchlist nudges')}
              onToggle={(next) => void handleToggleCategory('watchlistNudge', next)}
            />
          }
        />
        <SettingsRow
          label={t('settingsPages.notifications.midweekSpark', 'Mid-week surprise')}
          subtitle={t(
            'settingsPages.notifications.midweekSparkSub',
            'Wednesdays at 20:00 · Roulette spins and quick 30-second swipe challenges.',
          )}
          subtitleNumberOfLines={3}
          disabled={!pushEnabled}
          leading={
            <View style={styles.iconShell}>
              <Dices size={17} color={colors.textMuted} />
            </View>
          }
          accessible={false}
          trailing={
            <AccessibleSwitch
              checked={categories.midweekSpark}
              disabled={!pushEnabled}
              label={t('settingsPages.notifications.midweekSpark', 'Mid-week surprise')}
              onToggle={(next) => void handleToggleCategory('midweekSpark', next)}
            />
          }
        />
      </SettingsGroup>

      <View style={styles.previewSection}>
        <Button
          testID="notifications-send-preview"
          variant="secondary"
          loading={previewBusy}
          label={t('settingsPages.notifications.sendPreview', 'Send a preview notification')}
          onPress={() => void handleSendPreview()}
        />
        {previewCard ? (
          <View testID="notifications-preview-card" style={styles.previewCard}>
            <View style={styles.previewMetaRow}>
              <Text style={styles.previewApp}>Flixy</Text>
              <Text style={styles.previewStatus}>
                {previewCard.delivered
                  ? t('settingsPages.notifications.previewArriving', 'Arriving in 3s')
                  : t('settingsPages.notifications.previewSample', 'Preview')}
              </Text>
            </View>
            <Text style={styles.previewTitle}>{previewCard.content.title}</Text>
            <Text style={styles.previewBody}>{previewCard.content.body}</Text>
          </View>
        ) : null}
      </View>

      {/* Coming-soon channel — clearly marked, no fake value (Nielsen #5). */}
      <SettingsGroup topInset={false}>
        <SettingsRow
          label={t('settingsPages.notifications.email', 'Email')}
          subtitle={t(
            'settingsPages.notifications.emailComingSoon',
            'Email digests are coming soon.',
          )}
          disabled
          trailing={<Text tone="dim">{t('common.comingSoon', 'Soon')}</Text>}
        />
      </SettingsGroup>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  switchTouch: {
    minWidth: 48,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconShell: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.surface2,
  },
  deniedBox: {
    marginHorizontal: spacing[4],
    padding: spacing[4],
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border2,
    backgroundColor: colors.surface,
    gap: spacing[3],
  },
  deniedText: {
    color: colors.left,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
  },
  previewSection: {
    marginHorizontal: spacing[4],
    gap: spacing[3],
  },
  previewCard: {
    padding: spacing[4],
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border2,
    backgroundColor: colors.surface,
    gap: 6,
  },
  previewMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  previewApp: {
    color: colors.accent,
    fontFamily: fonts.bodySemi,
    fontSize: 12,
    lineHeight: 16,
  },
  previewStatus: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    lineHeight: 16,
  },
  previewTitle: {
    color: colors.text,
    fontFamily: fonts.bodySemi,
    fontSize: 15,
    lineHeight: 20,
  },
  previewBody: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
  },
});
