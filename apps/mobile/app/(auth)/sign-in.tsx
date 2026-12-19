import { router } from 'expo-router';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  type TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SignInInputSchema } from '@flixy/shared';

import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { Screen } from '../../src/components/Screen';
import { SocialButton } from '../../src/components/SocialButton';
import { Text } from '../../src/components/Text';
import { useOAuthSignIn, useSignIn } from '../../src/features/auth/hooks';
import { useAuthRedirect } from '../../src/features/auth/useAuthRedirect';
import { useZodForm } from '../../src/features/auth/useZodForm';
import { colors, fonts } from '../../src/theme/tokens';

/** Ag hatasi mi, kimlik bilgisi hatasi mi ayirt eder (AUTH-25). */
function signInErrorKey(error: unknown): 'network' | 'generic' | 'invalidCredentials' {
  const e = error as { name?: string; message?: string; status?: number } | null;
  const message = e?.message ?? '';
  if (
    e?.name === 'AuthRetryableFetchError' ||
    e?.status === 0 ||
    /network|fetch|timeout|timed out|offline/i.test(message)
  ) {
    return 'network';
  }
  if (typeof e?.status === 'number' && (e.status >= 500 || e.status === 429)) return 'generic';
  return 'invalidCredentials';
}

export default function SignIn() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const signIn = useSignIn();
  const oauth = useOAuthSignIn();
  const passwordRef = useRef<TextInput>(null);
  const form = useZodForm(SignInInputSchema, { email: '', password: '' });
  const { errors } = form;

  useAuthRedirect();

  const onSubmit = form.submit((values) => {
    signIn.mutate(values, { onSuccess: () => router.replace('/') });
  });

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
              {t('auth.signInTitle')}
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
              {t('auth.signInSubtitle')}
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
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => passwordRef.current?.focus()}
              error={errors.email ?? null}
            />
            <Input
              ref={passwordRef}
              label={t('auth.password')}
              placeholder={t('auth.passwordPlaceholder')}
              value={form.values.password}
              onChangeText={(v) => form.setValue('password', v)}
              onBlur={() => form.touch('password')}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="done"
              onSubmitEditing={onSubmit}
              showPasswordLabel={t('auth.showPassword')}
              hidePasswordLabel={t('auth.hidePassword')}
              error={errors.password ?? null}
            />

            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t('auth.forgotPassword')}
              hitSlop={8}
              onPress={() => router.push('/(auth)/reset-password')}
              style={({ pressed }) => ({
                alignSelf: 'flex-end',
                paddingVertical: 4,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  fontSize: 12,
                  color: colors.accent,
                }}
              >
                {t('auth.forgotPassword')}
              </Text>
            </Pressable>

            {signIn.isError ? (
              <Text
                style={{
                  fontSize: 13,
                  color: colors.left,
                  fontFamily: fonts.body,
                  textAlign: 'center',
                }}
              >
                {t(`auth.errors.${signInErrorKey(signIn.error)}`)}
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
          <Button label={t('auth.signIn')} loading={signIn.isPending} onPress={onSubmit} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('auth.signUpFree')}
            hitSlop={8}
            onPress={() => router.push('/(auth)/sign-up')}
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
              {t('auth.noAccountQ')}{' '}
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  color: colors.accent,
                }}
              >
                {t('auth.signUpFree')}
              </Text>
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}
