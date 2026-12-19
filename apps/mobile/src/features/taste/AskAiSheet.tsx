import { Check, ExternalLink, Share2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, ScrollView, TextInput, View } from 'react-native';

import { type TasteProfile, buildTastePrompt } from '@flixy/shared';

import { Button } from '../../components/Button';
import { Text } from '../../components/Text';
import { WebModal } from '../../components/WebModal';
import { copyText, shareTitleMessage } from '../../lib/share';
import { colors, fonts } from '../../theme/tokens';
import { genreLabel } from '../catalogue/genreLabels';

const INTENTS = [
  { id: 'tonight', key: 'taste.ai.tonight', label: 'A movie for tonight' },
  { id: 'binge', key: 'taste.ai.binge', label: 'A series to binge' },
  { id: 'different', key: 'taste.ai.different', label: 'Something different' },
] as const;

const ASSISTANTS = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    home: 'https://chatgpt.com/',
    query: 'https://chatgpt.com/?q=',
  },
  {
    id: 'claude',
    name: 'Claude',
    home: 'https://claude.ai/new',
    query: 'https://claude.ai/new?q=',
  },
] as const;

/** Longer links get truncated or rejected, so the user pastes instead. */
const MAX_URL_LENGTH = 6000;

/**
 * Flixy does not call any AI: it writes the user's taste down as a prompt they
 * can take to the assistant they already use.
 */
export function AskAiSheet({
  visible,
  profile,
  region,
  services,
  link,
  onClose,
}: {
  visible: boolean;
  profile: TasteProfile;
  region?: string | null | undefined;
  services: string[];
  /** The user's public page, if switched on. */
  link?: string | null | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [intent, setIntent] = useState<(typeof INTENTS)[number]['id']>('tonight');
  const [custom, setCustom] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) setStatus(null);
  }, [visible]);

  const selected = INTENTS.find((i) => i.id === intent) ?? INTENTS[0];
  const body = buildTastePrompt(profile, {
    request: custom.trim() || t(selected.key, selected.label),
    region,
    services,
    genreName: (id) => genreLabel(t, id),
    strings: {
      intro: t('taste.ai.intro', 'My movie and series taste (from Flixy)'),
      request: t('taste.ai.request', 'What I want now'),
      context: t('taste.ai.context', 'About me'),
      region: t('taste.ai.region', 'Country'),
      services: t('taste.ai.services', 'I subscribe to'),
      genres: t('taste.ai.genres', 'Favourite genres'),
      loved: t('taste.loved', 'Loved it'),
      liked: t('taste.liked', 'Liked it'),
      disliked: t('taste.disliked', 'Not for me'),
      seen: t('taste.ai.seen', 'Already seen'),
      saved: t('taste.ai.saved', 'Already on my list'),
      movie: t('taste.ai.movie', 'movie'),
      series: t('taste.ai.series', 'series'),
      instructions: t(
        'taste.ai.instructions',
        'Recommend 10 titles that fit my taste and request. Do not repeat anything listed above. Explain each in one line and say where I can watch it in my country.',
      ),
    },
  });

  const prompt = link ? `${body}\n\n${link}` : body;

  const copy = async () => {
    const ok = await copyText(prompt);
    setStatus(
      ok
        ? t('taste.ai.copied', 'Copied. Paste it into your AI chat.')
        : t('taste.ai.copyFailed', "Couldn't copy. Use Share instead."),
    );
    return ok;
  };

  const openAssistant = async (assistant: (typeof ASSISTANTS)[number]) => {
    // Copy first: if the link cannot carry the text, pasting still works.
    await copy();
    const url = `${assistant.query}${encodeURIComponent(prompt)}`;
    try {
      await Linking.openURL(url.length > MAX_URL_LENGTH ? assistant.home : url);
    } catch {
      setStatus(t('taste.ai.openFailed', "Couldn't open it. The text is copied."));
    }
  };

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
              {t('taste.ai.title', 'Ask an AI')}
            </Text>
            <Text style={{ fontSize: 13, lineHeight: 19, color: colors.textMuted }}>
              {t(
                'taste.ai.subtitle',
                'Flixy writes your taste down for ChatGPT, Claude or any assistant. Only the one you pick receives it.',
              )}
            </Text>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {INTENTS.map((item) => {
                const active = !custom.trim() && item.id === intent;
                return (
                  <Pressable
                    key={item.id}
                    testID={`ai-intent-${item.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      setIntent(item.id);
                      setCustom('');
                      setStatus(null);
                    }}
                  >
                    <View
                      style={{
                        minHeight: 44,
                        justifyContent: 'center',
                        paddingHorizontal: 14,
                        borderRadius: 22,
                        borderWidth: 1,
                        borderColor: active ? colors.accent : colors.border2,
                        backgroundColor: active ? colors.accentDim : colors.surface2,
                      }}
                    >
                      <Text
                        style={{ fontSize: 13, fontFamily: fonts.bodySemi, color: colors.text }}
                      >
                        {t(item.key, item.label)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              testID="ai-custom-input"
              accessibilityLabel={t('taste.ai.custom', 'Or ask in your own words')}
              placeholder={t('taste.ai.custom', 'Or ask in your own words')}
              placeholderTextColor={colors.textDim}
              value={custom}
              onChangeText={(value) => {
                setCustom(value);
                setStatus(null);
              }}
              maxLength={200}
              style={{
                minHeight: 48,
                borderRadius: 14,
                paddingHorizontal: 14,
                borderWidth: 1,
                borderColor: colors.border2,
                color: colors.text,
                fontFamily: fonts.body,
              }}
            />

            {ASSISTANTS.map((assistant) => (
              <Action
                key={assistant.id}
                testID={`ai-open-${assistant.id}`}
                label={t('taste.ai.openIn', 'Open in {{name}}', { name: assistant.name })}
                icon={<ExternalLink size={18} color={colors.text} />}
                onPress={() => void openAssistant(assistant)}
              />
            ))}
            <Button
              testID="ai-copy"
              label={t('taste.ai.copy', 'Copy the text')}
              onPress={() => void copy()}
            />
            <Action
              testID="ai-share"
              label={t('taste.ai.share', 'Share…')}
              icon={<Share2 size={18} color={colors.text} />}
              onPress={() =>
                void shareTitleMessage({ title: 'Flixy', message: prompt, url: '' }).then(
                  (outcome) => {
                    if (outcome === 'copied') {
                      setStatus(t('taste.ai.copied', 'Copied. Paste it into your AI chat.'));
                    }
                  },
                )
              }
            />

            <View style={{ minHeight: 20, flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
              {status ? (
                <>
                  <Check size={14} color={colors.right} />
                  <Text
                    accessibilityLiveRegion="polite"
                    style={{ fontSize: 12, color: colors.textMuted }}
                  >
                    {status}
                  </Text>
                </>
              ) : null}
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </WebModal>
  );
}

function Action({
  label,
  icon,
  onPress,
  testID,
}: {
  label: string;
  icon: React.ReactNode;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
    >
      <View
        style={{
          minHeight: 48,
          borderRadius: 14,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          borderWidth: 1,
          borderColor: colors.border2,
          backgroundColor: colors.surface2,
        }}
      >
        {icon}
        <Text style={{ fontFamily: fonts.bodySemi, color: colors.text }}>{label}</Text>
      </View>
    </Pressable>
  );
}
