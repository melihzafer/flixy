import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SignUpInputSchema } from '@flixy/shared';

import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { Screen } from '../../src/components/Screen';
import { SocialButton } from '../../src/components/SocialButton';
import { Text } from '../../src/components/Text';
import { useOAuthSignIn, useSignUp } from '../../src/features/auth/hooks';
import { useAuthRedirect } from '../../src/features/auth/useAuthRedirect';
import { useZodForm } from '../../src/features/auth/useZodForm';
import { events } from '../../src/features/telemetry/events';
import { isSupabaseConfigured, supabase } from '../../src/lib/supabase';
import { colors, fonts } from '../../src/theme/tokens';

export default function SignUp() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const signUp = useSignUp();
  const oauth = useOAuthSignIn();
  const form = useZodForm(SignUpInputSchema, { email: '', password: '' });
  const { errors } = form;

  useAuthRedirect();

  // Onay e-postasini tekrar gonderme (bekleme suresiyle)
  const RESEND_COOLDOWN = 30;
  const [cooldown, setCooldown] = useState(0);
  const [resendState, setResendState] = useState<'idle' | 'sent' | 'error'>('idle');

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const onSubmit = form.submit((values) => {
    signUp.mutate(values, {
      onSuccess: (data) => {
        if (data.session) router.replace('/');
      },
    });
  });

  const showCheckInbox = signUp.isSuccess && !signUp.data?.session;

  const onResend = async () => {
    const email = signUp.variables?.email?.trim().toLowerCase();
    if (!email || cooldown > 0 || !isSupabaseConfigured) return;
    setCooldown(RESEND_COOLDOWN);
    setResendState('idle');
    const { error } = await supabase.auth.resend({ type: 'signup', email });
    setResendState(error ? 'error' : 'sent');
  };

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
              {t('auth.signUpTitle')}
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
              {t('auth.signUpSubtitle')}
            </Text>
          </View>

          <View style={{ paddingHorizontal: 20, paddingTop: 24, gap: 14 }}>
            <SocialButton
              provider="google"
              label={t('auth.continueWithGoogle')}
              loading={oauth.isPending}
              onPress={() => oauth.mutate('google')}
            />
            {oauth.isError ? (
              <Text
                style={{
                  fontSize: 12,
                  color: colors.left,
                  fontFamily: fonts.body,
                  textAlign: 'center',
                }}
              >
                {t('auth.errors.oauth')}
              </Text>
            ) : null}

            <View style={{ height: 8 }} />

            <Input
              label={t('auth.email')}
              placeholder={t('auth.emailPlaceholder')}
              value={form.values.email}
              onChangeText={(v) => form.setValue('email', v)}
              onBlur={() => form.touch('email')}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
              error={errors.email ?? null}
            />
            <Input
              label={t('auth.password')}
              placeholder={t('auth.passwordPlaceholder')}
              value={form.values.password}
              onChangeText={(v) => form.setValue('password', v)}
              onBlur={() => form.touch('password')}
              secureTextEntry
              autoComplete="new-password"
              textContentType="newPassword"
              showPasswordLabel={t('auth.showPassword')}
              hidePasswordLabel={t('auth.hidePassword')}
              helperText={t('auth.passwordHint')}
              error={errors.password ?? null}
            />

            {signUp.isError ? (
              <Text
                style={{
                  fontSize: 13,
                  color: colors.left,
                  fontFamily: fonts.body,
                  textAlign: 'center',
                }}
              >
                {t('auth.errors.generic')}
              </Text>
            ) : null}
            {showCheckInbox ? (
              <Text
                style={{
                  fontSize: 13,
                  color: colors.right,
                  fontFamily: fonts.body,
                  textAlign: 'center',
                }}
              >
                {t('auth.checkInbox')}
              </Text>
            ) : null}
            {showCheckInbox && isSupabaseConfigured ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('auth.resendEmail')}
                accessibilityState={{ disabled: cooldown > 0 }}
                disabled={cooldown > 0}
                hitSlop={8}
                onPress={() => void onResend()}
                style={({ pressed }) => ({
                  alignItems: 'center',
                  justifyContent: 'center',
                  minHeight: 44,
                  opacity: cooldown > 0 ? 0.5 : pressed ? 0.6 : 1,
                })}
              >
                <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.accent }}>
                  {cooldown > 0
                    ? t('auth.resendEmailIn', { seconds: cooldown })
                    : t('auth.resendEmail')}
                </Text>
              </Pressable>
            ) : null}
            {resendState === 'sent' && showCheckInbox ? (
              <Text
                style={{
                  fontSize: 12,
                  color: colors.right,
                  fontFamily: fonts.body,
                  textAlign: 'center',
                }}
              >
                {t('auth.resendEmailSent')}
              </Text>
            ) : null}
            {resendState === 'error' && showCheckInbox ? (
              <Text
                style={{
                  fontSize: 12,
                  color: colors.left,
                  fontFamily: fonts.body,
                  textAlign: 'center',
                }}
              >
                {t('auth.errors.generic')}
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
            label={t('auth.createAccount')}
            loading={signUp.isPending}
            disabled={showCheckInbox}
            onPress={() => {
              events.authCreateAccountTapped('sign_up');
              onSubmit();
            }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('auth.signIn')}
            hitSlop={8}
            onPress={() => router.push('/(auth)/sign-in')}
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
              {t('auth.haveAccount')}{' '}
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  color: colors.accent,
                }}
              >
                {t('auth.signIn')}
              </Text>
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}
