import { useTranslation } from 'react-i18next';
import { Linking } from 'react-native';

import { SettingsRow } from '../../src/components/ListRow';
import { SettingsPage } from '../../src/components/SettingsPage';

const SUPPORT_EMAIL = 'support@flixy.app';

export default function SettingsHelp() {
  const { t } = useTranslation();
  return (
    <SettingsPage
      title={t('settingsPages.help.title', 'Help & support')}
      subtitle={t('settingsPages.help.subtitle', 'Fast answers for the current launch build.')}
    >
      <SettingsRow
        label={t('settingsPages.help.recs', 'How recommendations work')}
        value={t('settingsPages.help.recsValue', 'Swipe signal')}
        subtitle={t(
          'settingsPages.help.recsSub',
          'Pass, save, top, and seen actions tune the next deck.',
        )}
      />
      <SettingsRow
        label={t('settingsPages.help.catalogue', 'Catalogue issues')}
        subtitle={t(
          'settingsPages.help.catalogueSub',
          'If a title is missing or wrong, send the title name and region to support.',
        )}
      />
      <SettingsRow
        label={t('settingsPages.help.support', 'Support')}
        value={SUPPORT_EMAIL}
        valueNumberOfLines={1}
        accessibilityLabel={t('settingsPages.help.emailSupport', 'Email support')}
        onPress={() => {
          const subject = encodeURIComponent(t('settingsPages.help.mailSubject', 'Flixy support'));
          Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${subject}`).catch(() => undefined);
        }}
      />
    </SettingsPage>
  );
}
