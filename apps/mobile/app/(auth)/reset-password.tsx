import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ResetPasswordInputSchema } from '@flixy/shared';
import { z } from 'zod';

import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { Screen } from '../../src/components/Screen';
import { Text } from '../../src/components/Text';
import { useResetPassword } from '../../src/features/auth/hooks';
import { useAuthRedirect } from '../../src/features/auth/useAuthRedirect';
import { useZodForm } from '../../src/features/auth/useZodForm';
import { isSupabaseConfigured } from '../../src/lib/supabase';
import { colors, fonts } from '../../src/theme/tokens';

// Supabase modunda oturumsuz kullanici sifreyi dogrudan degistiremez; sadece e-posta ister.
const EmailOnlySchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string(),
  confirmPassword: z.string(),
});

export default function ResetPassword() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const reset = useResetPassword();
  const form = useZodForm(isSupabaseConfigured ? EmailOnlySchema : ResetPasswordInputSchema, {
    email: '',
    password: '',
    confirmPassword: '',
  });
  const { errors } = form;

  useAuthRedirect();

  return (
    <Screen scroll={false}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={{ paddingHorizontal: 20, paddingTop: 12, gap: 14 }}>
            <View
              style={{
                width: 82,
                height: 82,
                borderRadius: 26,
                backgroundColor: colors.accentDim,
                borderWidth: 1,
                borderColor: colors.accentBorder,
                alignItems: 'center',
                justifyContent: 'center',
                marginTop: 8,
              }}
            >
              <Text
                allowFontScaling={false}
                style={{
                  fontFamily: fonts.display,
                  fontSize: 38,
                  lineHeight: 44,
                  color: colors.accent,
                  textAlign: 'center',
                  includeFontPadding: false,
                  textAlignVertical: 'center',
                }}
              >
                F
              </Text>
            </View>
            <Text
              style={{
                fontFamily: fonts.display,
                fontSize: 28,
                color: colors.text,
                lineHeight: 34,
                letterSpacing: -0.4,
              }}
            >
              {t('auth.resetPasswordTitle')}
            </Text>
            <Text
              style={{
                fontSize: 13,
                color: colors.textMuted,
                lineHeight: 20,
                fontFamily: fonts.body,
                maxWidth: 320,
              }}
            >
              {isSupabaseConfigured
                ? t(
                    'auth.resetPasswordEmailSubtitle',
                    "Enter your email and we'll send you a link to reset your password.",
                  )
                : t('auth.resetPasswordSubtitle')}
            </Text>
          </View>

          <View style={{ paddingHorizontal: 20, paddingTop: 24, gap: 14 }}>
            <Input
              label={t('auth.email')}
              placeholder={t('auth.emailPlaceholder')}
              value={form.values.email}
              onChangeText={(v) => form.setValue('email', v)}
              onBlur={() => form.touch('email')}
              autoCapitalize="none"
              textContentType="emailAddress"
              autoComplete="email"
              keyboardType="email-address"
              error={errors.email ?? null}
            />
            {isSupabaseConfigured ? null : (
              <>
                <Input
                  label={t('auth.newPassword')}
                  placeholder={t('auth.passwordPlaceholder')}
                  value={form.values.password}
                  onChangeText={(v) => form.setValue('password', v)}
                  onBlur={() => form.touch('password')}
                  secureTextEntry
                  autoComplete="new-password"
                  textContentType="newPassword"
                  error={errors.password ?? null}
                />
                <Input
                  label={t('auth.confirmNewPassword')}
                  placeholder={t('auth.passwordPlaceholder')}
                  value={form.values.confirmPassword}
                  onChangeText={(v) => form.setValue('confirmPassword', v)}
                  onBlur={() => form.touch('confirmPassword')}
                  secureTextEntry
                  autoComplete="new-password"
                  textContentType="newPassword"
                  error={errors.confirmPassword ?? null}
                />
              </>
            )}

            {reset.isSuccess ? (
              <Text
                style={{
                  fontSize: 13,
                  color: colors.right,
                  fontFamily: fonts.body,
                  textAlign: 'center',
                }}
              >
                {reset.data === 'email_sent'
                  ? t(
                      'auth.resetPasswordNeutralSent',
                      'If this email has an account, we sent a reset link. Check your inbox.',
                    )
                  : t('auth.resetPasswordSuccess')}
              </Text>
            ) : null}
            {reset.isError ? (
              <Text
                style={{
                  fontSize: 13,
                  color: colors.left,
                  fontFamily: fonts.body,
                  textAlign: 'center',
                }}
              >
                {isSupabaseConfigured
                  ? t(
                      'auth.resetPasswordRequestFailed',
                      "We couldn't send the reset link. Check your connection and try again.",
                    )
                  : t(
                      'auth.resetPasswordLocalFailed',
                      "We couldn't reset the password. Check the email and try again.",
                    )}
              </Text>
            ) : null}
          </View>
        </ScrollView>

        <View
          style={{
            paddingHorizontal: 20,
            paddingTop: 8,
            paddingBottom: insets.bottom + 12,
            gap: 8,
          }}
        >
          <Button
            label={
              isSupabaseConfigured
                ? t('auth.resetPasswordSendLink', 'Send reset link')
                : t('auth.resetPasswordCta')
            }
            loading={reset.isPending}
            onPress={form.submit((v) =>
              reset.mutate(v, {
                onSuccess: (result) => {
                  // E-posta gonderildiyse kullanici linke tiklayana kadar bu ekranda kalir.
                  if (result === 'updated')
                    setTimeout(() => router.replace('/(auth)/sign-in'), 800);
                },
              }),
            )}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
            hitSlop={8}
            onPress={() => router.back()}
            style={({ pressed }) => ({
              alignItems: 'center',
              justifyContent: 'center',
              paddingVertical: 12,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Text
              style={{
                fontFamily: fonts.body,
                fontSize: 13,
                color: colors.textMuted,
              }}
            >
              {t('common.back')}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}
