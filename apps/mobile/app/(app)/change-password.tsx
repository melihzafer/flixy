import { router } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { PasswordSchema } from '@flixy/shared';
import { z } from 'zod';

import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { SettingsPage } from '../../src/components/SettingsPage';
import { Text } from '../../src/components/Text';
import { hasPasswordIdentity, useChangePassword } from '../../src/features/auth/hooks';
import { isPasswordRecoverySession, useSession } from '../../src/features/auth/useSession';
import { useZodForm } from '../../src/features/auth/useZodForm';
import { colors, fonts } from '../../src/theme/tokens';

/** Teknik hata metnini kullaniciya sizdirmadan dostca bir anahtara cevirir (SET-23). */
function errorKey(error: unknown): 'network' | 'samePassword' | 'incorrectPassword' | 'generic' {
  const e = error as { name?: string; message?: string; code?: string; status?: number } | null;
  const message = e?.message ?? '';
  if (
    e?.name === 'AuthRetryableFetchError' ||
    e?.status === 0 ||
    /network|fetch|timeout|timed out|offline/i.test(message)
  ) {
    return 'network';
  }
  // AuthError mesaji yerellestirilir; metne degil koda bakilir.
  if (e?.name === 'AuthError' && e.code === 'incorrectPassword') return 'incorrectPassword';
  if (e?.code === 'same_password' || /different from the old|same password/i.test(message)) {
    return 'samePassword';
  }
  return 'generic';
}

/**
 * In-app change-password screen. Signed-in users must confirm their current
 * password (SET-22); a recovery session opened from a reset link skips it.
 */
export default function ChangePassword() {
  const { t } = useTranslation();
  const { data: session } = useSession();
  const change = useChangePassword();

  // Mevcut sifre: recovery oturumunda ve parolasiz (Google) hesaplarda gerekmez.
  const needsCurrent = useMemo(
    () => !isPasswordRecoverySession() && hasPasswordIdentity(session?.user),
    [session?.user],
  );

  const schema = useMemo(
    () =>
      z
        .object({
          currentPassword: needsCurrent
            ? z.string().min(1, t('auth.currentPasswordRequired'))
            : z.string(),
          password: PasswordSchema,
          confirmPassword: z.string().min(1),
        })
        .refine((v) => v.password === v.confirmPassword, {
          message: 'Passwords do not match.',
          path: ['confirmPassword'],
        }),
    [needsCurrent, t],
  );
  const form = useZodForm(schema, { currentPassword: '', password: '', confirmPassword: '' });
  const { errors } = form;

  // Basarili degisiklikten sonra geri donus zamanlayicisi; unmount'ta temizlenir.
  const backTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (backTimer.current) clearTimeout(backTimer.current);
    },
    [],
  );

  const onSubmit = form.submit((v) =>
    change.mutate(
      {
        currentPassword: needsCurrent ? v.currentPassword : undefined,
        password: v.password,
        email: session?.user?.email ?? undefined,
      },
      {
        onSuccess: () => {
          backTimer.current = setTimeout(() => router.back(), 600);
        },
      },
    ),
  );

  return (
    <SettingsPage title={t('auth.changePasswordTitle')} subtitle={t('auth.changePasswordSubtitle')}>
      <View style={{ gap: 14 }}>
        {needsCurrent ? (
          <Input
            label={t('auth.currentPassword')}
            value={form.values.currentPassword}
            onChangeText={(v) => form.setValue('currentPassword', v)}
            onBlur={() => form.touch('currentPassword')}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            showPasswordLabel={t('auth.showPassword')}
            hidePasswordLabel={t('auth.hidePassword')}
            error={errors.currentPassword ?? null}
          />
        ) : null}
        <Input
          label={t('auth.newPassword')}
          value={form.values.password}
          onChangeText={(v) => form.setValue('password', v)}
          onBlur={() => form.touch('password')}
          secureTextEntry
          autoComplete="password-new"
          textContentType="newPassword"
          showPasswordLabel={t('auth.showPassword')}
          hidePasswordLabel={t('auth.hidePassword')}
          helperText={t('auth.passwordHint')}
          error={errors.password ?? null}
        />
        <Input
          label={t('auth.confirmNewPassword')}
          value={form.values.confirmPassword}
          onChangeText={(v) => form.setValue('confirmPassword', v)}
          onBlur={() => form.touch('confirmPassword')}
          secureTextEntry
          autoComplete="password-new"
          textContentType="newPassword"
          error={errors.confirmPassword ?? null}
        />

        {change.isSuccess ? (
          <Text
            style={{
              fontSize: 13,
              color: colors.right,
              fontFamily: fonts.body,
              textAlign: 'center',
            }}
          >
            {t('auth.passwordChanged')}
          </Text>
        ) : null}
        {change.isError ? (
          <Text
            style={{
              fontSize: 13,
              color: colors.left,
              fontFamily: fonts.body,
              textAlign: 'center',
            }}
          >
            {t(`auth.errors.${errorKey(change.error)}`)}
          </Text>
        ) : null}

        <View style={{ paddingTop: 8, gap: 8 }}>
          <Button
            label={t('auth.changePasswordCta')}
            loading={change.isPending}
            onPress={onSubmit}
          />
        </View>
      </View>
    </SettingsPage>
  );
}
