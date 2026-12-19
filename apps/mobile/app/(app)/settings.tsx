import Constants from 'expo-constants';
import { router } from 'expo-router';
import {
  AudioLines,
  Bell,
  Clapperboard,
  CreditCard,
  FileText,
  Globe2,
  HelpCircle,
  Languages,
  Shield,
  Ticket,
  Tv,
  type UserCircle2,
} from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { SettingsRow } from '../../src/components/ListRow';
import { SettingsGroup, SettingsPage } from '../../src/components/SettingsPage';
import { Text } from '../../src/components/Text';
import { PLAN_NAMES } from '../../src/features/entitlements/constants';
import { useEntitlements } from '../../src/features/entitlements/hooks';
import { useStreamingServices, useUserPreferences } from '../../src/features/onboarding/hooks';
import { toProfilePreferenceDisplay } from '../../src/features/profile/display';
import { useProfile } from '../../src/features/profile/hooks';
import { events } from '../../src/features/telemetry/events';
import { FALLBACK_STREAMING_SERVICES } from '../../src/lib/fallbackCatalogue';
import { languageLabel } from '../../src/lib/languageOptions';
import { colors, fonts, radii, spacing } from '../../src/theme/tokens';

/**
 * Unified settings hub. Reachable from the Profile tab via the "Settings" row.
 * Owns every preference subpage link + About. Sign-out lives on the Profile
 * tab and the Account-management page (one label, one behavior) to avoid the
 * three-divergent-sign-out antipattern.
 */
export default function Settings() {
  const { t } = useTranslation();
  const { data: profile } = useProfile();
  const { data: prefs } = useUserPreferences();
  const { data: entitlementSnapshot } = useEntitlements();
  const { data: services } = useStreamingServices(profile?.region);
  const selectedServiceCount = prefs?.selected_services?.length ?? 0;
  const selectedGenreCount = prefs?.selected_genres?.length ?? 0;
  const setupCount = [
    profile?.region,
    profile?.language,
    selectedServiceCount,
    selectedGenreCount,
  ].filter(Boolean).length;
  const preferredLanguages = prefs?.preferred_languages ?? [];
  const blockedLanguages = prefs?.excluded_languages ?? [];
  const contentLanguagesSummary =
    preferredLanguages.length === 0 && blockedLanguages.length === 0
      ? t('settings.contentLanguagesAny', 'Any language')
      : [
          preferredLanguages.map(languageLabel).join(', '),
          blockedLanguages.length > 0
            ? t('settings.contentLanguagesBlocked', '{{count}} blocked', {
                count: blockedLanguages.length,
              })
            : null,
        ]
          .filter(Boolean)
          .join(' · ');
  const display = toProfilePreferenceDisplay({
    profile,
    prefs,
    services: services ?? FALLBACK_STREAMING_SERVICES,
    signedIn: !!profile && !profile.is_anonymous,
    isPreviewUser: !!profile?.is_anonymous,
    t,
  });

  const open = (detail: string, href: Parameters<typeof router.push>[0]) => {
    events.settingsDetailOpened(detail);
    router.push(href);
  };

  return (
    <SettingsPage
      title={t('settings.title', 'Settings')}
      subtitle={t('settings.subtitle')}
      bodyInset={false}
    >
      <View style={styles.setupSummary}>
        <View style={styles.setupTopRow}>
          <Text style={styles.setupTitle} numberOfLines={1}>
            {display.profileSummary}
          </Text>
          <Text
            accessible
            accessibilityLabel={t('settings.setupBadgeA11y', '{{count}} of 4 preferences set', {
              count: setupCount,
            })}
            style={styles.setupCount}
          >
            {setupCount}/4
          </Text>
        </View>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${(setupCount / 4) * 100}%` }]} />
        </View>
        <Text style={styles.setupCopy}>
          {t(
            'settings.setupCopy',
            'These choices shape Discover, availability, language, and reminders.',
          )}
        </Text>
      </View>

      <SettingsGroup title={t('settings.account')}>
        <SettingsRow
          label={t('settings.flixyPlan', 'Flixy plan')}
          value={PLAN_NAMES[entitlementSnapshot?.plan_id ?? 'free']}
          subtitle={t('settings.flixyPlanSub', 'Discovery access and smarter features')}
          leading={<SettingsIcon Icon={CreditCard} />}
          onPress={() => open('subscription', '/(app)/paywall')}
        />
        <SettingsRow
          label={t('settings.promoCode', 'Promo code')}
          value={t('settings.open', 'Open')}
          subtitle={t('settings.promoCodeSub', 'Redeem a code for plan access')}
          leading={<SettingsIcon Icon={Ticket} tone="accent" />}
          accessibilityLabel={t('settings.promoCode', 'Promo code')}
          onPress={() => open('promo', '/(app)/settings-promo')}
        />
        <SettingsRow
          label={t('settings.accountManagement', 'Account management')}
          value={profile?.is_anonymous ? t('profile.row.accountPreview', 'Preview') : undefined}
          subtitle={t('settings.accountManagementSub', 'Sign-in, password, subscription')}
          leading={<SettingsIcon Icon={Shield} />}
          onPress={() => open('account', '/(app)/settings-account')}
        />
      </SettingsGroup>

      <SettingsGroup title={t('settings.preferences')}>
        <SettingsRow
          label={t('settings.region')}
          value={display.regionText}
          subtitle={t('settings.regionSub', 'Used for availability')}
          leading={<SettingsIcon Icon={Globe2} />}
          accessibilityLabel={`${t('settings.region')}, ${display.regionText}`}
          onPress={() => open('region', '/(app)/settings-region')}
          valueNumberOfLines={1}
        />
        <SettingsRow
          testID="settings-services-row"
          label={t('settings.services')}
          labelNumberOfLines={2}
          value={display.servicesSummary}
          subtitle={t('settings.servicesSub', 'Where your picks can play')}
          leading={<SettingsIcon Icon={Tv} />}
          accessibilityLabel={`${t('settings.services')}, ${display.servicesSummary}`}
          onPress={() => open('services', '/(app)/settings-services')}
          valueNumberOfLines={2}
        />
        <SettingsRow
          testID="settings-genres-row"
          label={t('settings.genres')}
          value={display.genresSummary}
          subtitle={t('settings.genresSub', 'What Discover should favor')}
          leading={<SettingsIcon Icon={Clapperboard} />}
          accessibilityLabel={`${t('settings.genres')}, ${display.genresSummary}`}
          onPress={() => open('genres', '/(app)/settings-genres')}
          valueNumberOfLines={2}
        />
      </SettingsGroup>

      <SettingsGroup title={t('settings.languageSection', 'Language')}>
        <SettingsRow
          label={t('settings.language')}
          value={display.languageText}
          subtitle={t('settings.languageSub', 'App language')}
          leading={<SettingsIcon Icon={Languages} />}
          accessibilityLabel={`${t('settings.language')}, ${display.languageText}`}
          onPress={() => open('language', '/(app)/settings-language')}
          valueNumberOfLines={1}
        />
        <SettingsRow
          testID="settings-content-languages-row"
          label={t('settings.contentLanguages', 'Content languages')}
          value={contentLanguagesSummary}
          subtitle={t('settings.contentLanguagesSub', 'Original language for movies & shows')}
          leading={<SettingsIcon Icon={AudioLines} />}
          accessibilityLabel={`${t('settings.contentLanguages', 'Content languages')}, ${contentLanguagesSummary}`}
          onPress={() => open('content_languages', '/(app)/settings-languages')}
          valueNumberOfLines={2}
        />
      </SettingsGroup>

      <SettingsGroup title={t('settings.notifications')}>
        <SettingsRow
          label={t('settings.notificationsEnabled')}
          value={prefs?.notifications_enabled ? t('profile.on', 'On') : t('profile.off', 'Off')}
          subtitle={t('settings.notificationsSub', 'Quiet by default, useful when enabled')}
          leading={<SettingsIcon Icon={Bell} />}
          onPress={() => open('notifications', '/(app)/settings-notifications')}
        />
      </SettingsGroup>

      <SettingsGroup title={t('settings.about')}>
        <SettingsRow
          label={t('settings.version')}
          value={Constants.expoConfig?.version || undefined}
          leading={<SettingsIcon Icon={FileText} />}
        />
        <SettingsRow
          label={t('settings.help', 'Help & support')}
          value={t('settings.open', 'Open')}
          leading={<SettingsIcon Icon={HelpCircle} />}
          onPress={() => open('help', '/(app)/settings-help')}
        />
        <SettingsRow
          label={t('settings.privacy')}
          value={t('settings.read', 'Read')}
          leading={<SettingsIcon Icon={Shield} />}
          onPress={() => open('privacy', '/(app)/settings-privacy')}
        />
        <SettingsRow
          label={t('settings.terms')}
          value={t('settings.read', 'Read')}
          leading={<SettingsIcon Icon={FileText} />}
          onPress={() => open('terms', '/(app)/terms')}
        />
      </SettingsGroup>

      <View style={{ height: 16 }} />
    </SettingsPage>
  );
}

function SettingsIcon({
  Icon,
  tone = 'default',
}: {
  Icon: typeof UserCircle2;
  tone?: 'default' | 'accent';
}) {
  const isAccent = tone === 'accent';
  return (
    <View style={[styles.iconShell, isAccent ? styles.iconShellAccent : null]}>
      <Icon size={17} color={isAccent ? colors.accent : colors.textMuted} strokeWidth={2} />
    </View>
  );
}

const styles = StyleSheet.create({
  setupSummary: {
    marginHorizontal: spacing[4],
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: spacing[4],
    gap: 10,
  },
  setupTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  setupTitle: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontFamily: fonts.bodySemi,
    fontSize: 17,
    letterSpacing: -0.2,
    lineHeight: 22,
  },
  setupCount: {
    color: colors.textMuted,
    fontFamily: fonts.bodySemi,
    fontSize: 13,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 4,
    borderRadius: radii.full,
    backgroundColor: colors.surface3,
    overflow: 'hidden',
  },
  progressFill: {
    height: 4,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
  },
  setupCopy: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
  },
  iconShell: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.surface2,
  },
  iconShellAccent: {
    backgroundColor: colors.accentDim,
  },
});
