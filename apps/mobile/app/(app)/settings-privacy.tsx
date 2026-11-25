import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';

import { SettingsRow } from '../../src/components/ListRow';
import { SettingsPage } from '../../src/components/SettingsPage';
import { useDeleteLocalAccount } from '../../src/features/auth/hooks';

export default function SettingsPrivacy() {
  const { t } = useTranslation();
  const deleteAccount = useDeleteLocalAccount();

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
    </SettingsPage>
  );
}
