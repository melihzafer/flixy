import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, ScrollView, TextInput, View } from 'react-native';

import { HandleSchema } from '@flixy/shared';

import { Button } from '../../components/Button';
import { Text } from '../../components/Text';
import { WebModal } from '../../components/WebModal';
import { copyText, shareTitleMessage } from '../../lib/share';
import { colors, fonts } from '../../theme/tokens';
import { HandleTakenError, type usePublicPage } from './publicPage';

/** Turns the public taste page on or off, and shares its link. */
export function PublicPageSheet({
  visible,
  page,
  suggestedHandle,
  onClose,
}: {
  visible: boolean;
  page: ReturnType<typeof usePublicPage>;
  suggestedHandle?: string | null | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [handle, setHandle] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const { publish, unpublish } = page;

  // Reset on open only; later query updates must not clobber what is typed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: open resets the form
  useEffect(() => {
    if (!visible) return;
    setHandle(suggestedHandle ?? '');
    setStatus(null);
    publish.reset();
    unpublish.reset();
  }, [visible]);

  const valid = HandleSchema.safeParse(handle).success;
  const error =
    publish.error instanceof HandleTakenError
      ? t('taste.public.taken', 'That name is taken. Try another one.')
      : publish.error || unpublish.error
        ? t('taste.public.failed', "Couldn't update your page. Please try again.")
        : handle && !valid
          ? t('taste.public.invalid', '3-20 characters: a-z, 0-9 and _')
          : null;
  const url = page.url;

  return (
    <WebModal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('common.dismiss', 'Dismiss')}
        onPress={onClose}
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}
      >
        <Pressable
          onPress={(event) => event.stopPropagation()}
          accessibilityViewIsModal
          style={{
            maxHeight: '90%',
            backgroundColor: colors.surface,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderWidth: 1,
            borderColor: colors.border2,
          }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 20, paddingBottom: 34, gap: 12 }}
          >
            <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.text }}>
              {t('taste.public.title', 'Share my taste')}
            </Text>
            <Text style={{ fontSize: 13, lineHeight: 19, color: colors.textMuted }}>
              {t(
                'taste.public.explain',
                'Anyone with the link can see your name, country, favourite genres, the titles you saved or watched and your scores. Give the link to a friend or an AI. You can switch it off at any time.',
              )}
            </Text>

            {!page.available ? (
              <Text style={{ fontSize: 14, color: colors.text }}>
                {t('taste.public.needAccount', 'Create an account to publish your taste page.')}
              </Text>
            ) : url ? (
              <>
                <Text
                  selectable
                  testID="public-url"
                  style={{ fontSize: 14, fontFamily: fonts.bodySemi, color: colors.accent }}
                >
                  {url}
                </Text>
                <Button
                  testID="public-copy"
                  label={t('taste.public.copy', 'Copy link')}
                  onPress={() =>
                    void copyText(url).then((ok) =>
                      setStatus(ok ? t('taste.public.copied', 'Link copied') : null),
                    )
                  }
                />
                <Button
                  variant="secondary"
                  label={t('taste.ai.share', 'Share…')}
                  onPress={() => void shareTitleMessage({ title: 'Flixy', message: url, url })}
                />
                <Button
                  variant="secondary"
                  label={t('taste.public.view', 'View my page')}
                  onPress={() => void Linking.openURL(url)}
                />
                <Button
                  testID="public-off"
                  variant="destructive"
                  label={t('taste.public.off', 'Make private again')}
                  loading={unpublish.isPending}
                  onPress={() => unpublish.mutate()}
                />
              </>
            ) : (
              <>
                <View
                  style={{
                    minHeight: 48,
                    flexDirection: 'row',
                    alignItems: 'center',
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: colors.border2,
                    paddingHorizontal: 14,
                  }}
                >
                  <Text style={{ color: colors.textDim }}>/u/</Text>
                  <TextInput
                    testID="public-handle"
                    accessibilityLabel={t('taste.public.handle', 'Your page name')}
                    placeholder={t('taste.public.handle', 'Your page name')}
                    placeholderTextColor={colors.textDim}
                    autoCapitalize="none"
                    autoCorrect={false}
                    maxLength={20}
                    value={handle}
                    onChangeText={(value) => {
                      setHandle(value.toLowerCase());
                      publish.reset();
                    }}
                    style={{
                      flex: 1,
                      color: colors.text,
                      fontFamily: fonts.body,
                      minHeight: 44,
                      outlineStyle: 'none' as never,
                    }}
                  />
                </View>
                <Button
                  testID="public-publish"
                  label={t('taste.public.publish', 'Make my page public')}
                  disabled={!valid || page.isLoading}
                  loading={publish.isPending}
                  onPress={() => publish.mutate(handle)}
                />
              </>
            )}

            <Text
              accessibilityLiveRegion="polite"
              style={{
                minHeight: 18,
                textAlign: 'center',
                fontSize: 12,
                color: error ? colors.left : colors.textMuted,
              }}
            >
              {error ?? status ?? ''}
            </Text>
          </ScrollView>
        </Pressable>
      </Pressable>
    </WebModal>
  );
}
