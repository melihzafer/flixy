import type { TFunction } from 'i18next';

import { confirmAction } from '../../lib/confirmAction';

/** Cikis oncesi onay. Onizleme kullanicisina verinin kaybolabilecegini soyler. */
export function confirmSignOut(t: TFunction, isPreviewUser: boolean, onConfirm: () => void) {
  confirmAction({
    title: t('auth.signOutConfirmTitle', 'Sign out of Flixy?'),
    message: isPreviewUser
      ? t(
          'auth.signOutConfirmPreview',
          'You are browsing as a preview user. Sign up first if you want to keep your watchlist and picks, because they may not be recoverable after signing out.',
        )
      : t(
          'auth.signOutConfirmBody',
          'Your watchlist and picks stay saved to your account. Sign back in any time to pick up where you left off.',
        ),
    confirmLabel: t('auth.signOut', 'Sign out'),
    cancelLabel: t('common.cancel', 'Cancel'),
    destructive: true,
    onConfirm,
  });
}
