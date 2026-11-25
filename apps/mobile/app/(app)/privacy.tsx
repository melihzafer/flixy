import { useTranslation } from 'react-i18next';

import { SettingsPage } from '../../src/components/SettingsPage';
import { Text } from '../../src/components/Text';
import { colors, fonts } from '../../src/theme/tokens';

export default function PrivacyPolicy() {
  const { t } = useTranslation();
  return (
    <SettingsPage
      title={t('legal.privacy.title', 'Privacy Policy')}
      subtitle={t('legal.privacy.subtitle', 'Plain-language launch summary.')}
    >
      <Text style={{ color: colors.text, fontFamily: fonts.body, fontSize: 14, lineHeight: 22 }}>
        {t(
          'legal.privacy.body',
          'Flixy uses your account, region, services, genres, watchlist, and swipe history to recommend movies and shows. We do not sell your personal data. Analytics are used to understand product reliability and improve discovery.',
        )}
      </Text>
      <Text
        style={{ color: colors.textMuted, fontFamily: fonts.body, fontSize: 13, lineHeight: 20 }}
      >
        {t(
          'legal.privacy.requests',
          'You can erase the data stored on this device at any time from Settings > Privacy, and delete your account from Settings > Privacy > Delete account. Data export requests go to support@flixy.app.',
        )}
      </Text>
    </SettingsPage>
  );
}
