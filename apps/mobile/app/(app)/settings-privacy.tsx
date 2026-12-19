import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';

import { buildPublicSnapshot, buildTasteProfile } from '@flixy/shared';

import { SettingsRow } from '../../src/components/ListRow';
import { SettingsPage } from '../../src/components/SettingsPage';
import { useDeleteLocalAccount } from '../../src/features/auth/hooks';
import { genreLabel } from '../../src/features/catalogue/genreLabels';
import { useProfile } from '../../src/features/profile/hooks';
import { PublicPageSheet } from '../../src/features/taste/PublicPageSheet';
import { usePublicPage } from '../../src/features/taste/publicPage';
import { useWatchlist } from '../../src/features/watchlist/hooks';

export default function SettingsPrivacy() {
  const { t } = useTranslation();
  const deleteAccount = useDeleteLocalAccount();
  const { data: profile } = useProfile();
  const { entries: watchlist } = useWatchlist('all');
  const [publicSheetOpen, setPublicSheetOpen] = useState(false);

  const taste = useMemo(
    () =>
      buildTasteProfile(
        watchlist.flatMap(({ item, title }) =>
          title
            ? [
                {
                  title: title.title,
                  year: title.releaseYear,
                  kind: title.kind,
                  genres: title.genres,
                  posterUrl: title.posterUrl,
                  priority: item.priority,
                  watchedAt: item.watchedAt ?? null,
                  rating: item.rating,
                  reaction: item.reaction,
                },
              ]
            : [],
        ),
      ),
    [watchlist],
  );
  const snapshot = buildPublicSnapshot(taste, {
    name: profile?.display_name,
    region: profile?.region,
    genreName: (id) => genreLabel(t, id),
  });
  const ready = !!profile && watchlist.length > 0 && watchlist.every((e) => !!e.title);
  const publicPage = usePublicPage(snapshot, ready);

  const publicTasteValue = !publicPage.available
    ? t('settingsPages.privacy.publicTasteSignIn', 'Sign in')
    : publicPage.handle
      ? t('settingsPages.privacy.publicTasteOn', 'On · @{{handle}}', {
          handle: publicPage.handle,
        })
      : t('settingsPages.privacy.publicTasteOff', 'Off');

  const onDelete = () => {
    Alert.alert(
      t('settingsPages.privacy.eraseTitle', 'Erase data on this device?'),
      t(
        'settingsPages.privacy.eraseBody',
        'This permanently erases your profile, watchlist, swipe history, and saved login on this device. The action cannot be undone.',
      ),
      [
        { text: t('common.back', 'Back'), style: 'cancel' },
        {
          text: t('settingsPages.privacy.eraseConfirm', 'Erase'),
          style: 'destructive',
          onPress: () =>
            deleteAccount.mutate(undefined, {
              onSuccess: () => router.replace('/(auth)/welcome'),
              onError: () =>
                Alert.alert(
                  t('settingsPages.privacy.eraseFailedTitle', 'Could not erase data'),
                  t(
                    'settingsPages.privacy.eraseFailedBody',
                    'Something went wrong while erasing your data on this device. Please try again.',
                  ),
                ),
            }),
        },
      ],
    );
  };

  return (
    <SettingsPage
      title={t('settingsPages.privacy.title', 'Privacy')}
      subtitle={t(
        'settingsPages.privacy.subtitle',
        'Your taste profile should help recommendations, not surprise you.',
      )}
    >
      <SettingsRow
        label={t('settingsPages.privacy.publicTaste', 'Public taste profile')}
        value={publicTasteValue}
        subtitle={t(
          'settingsPages.privacy.publicTasteSub',
          'Let AI assistants and friends read your taste at flixy-web.vercel.app/u/handle.',
        )}
        onPress={() => setPublicSheetOpen(true)}
        testID="settings-public-taste"
      />
      <SettingsRow
        label={t('settingsPages.privacy.policy', 'Privacy policy')}
        value={t('settings.read', 'Read')}
        onPress={() => router.push('/(app)/privacy')}
      />
      <SettingsRow
        label={t('settingsPages.privacy.export', 'Export data')}
        value={t('common.comingSoon', 'Soon')}
        subtitle={t(
          'settingsPages.privacy.exportSoonSub',
          'Data export is not available in the app yet. Contact support to request a copy.',
        )}
        disabled
      />
      <SettingsRow
        label={t('settingsPages.privacy.erase', 'Erase local data')}
        value={
          deleteAccount.isPending
            ? t('settingsPages.privacy.erasing', 'Erasing')
            : t('settingsPages.privacy.eraseValue', 'This device')
        }
        tone="danger"
        subtitle={t(
          'settingsPages.privacy.eraseSub',
          'Removes your profile, watchlist, swipe history, and saved login from this device only.',
        )}
        disabled={deleteAccount.isPending}
        onPress={onDelete}
        testID="settings-delete-account"
      />
      <PublicPageSheet
        visible={publicSheetOpen}
        page={publicPage}
        suggestedHandle={profile?.handle}
        onClose={() => setPublicSheetOpen(false)}
      />
    </SettingsPage>
  );
}
