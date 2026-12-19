import { Sparkles, ThumbsDown, ThumbsUp, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { Text } from '../../components/Text';
import { colors, fonts } from '../../theme/tokens';

export type FeedPulseChoice = 'good' | 'bad' | 'variety';

const THANKS_MS = 1000;

/**
 * Compact, non-blocking feed-quality pulse surfaced every ~40 swipes.
 * Follows the Android RN Pressable rule: row layout sits on an inner View,
 * never directly on a Pressable with accessibilityRole="button".
 */
export function FeedPulseBanner({
  onSelect,
  onDismiss,
}: {
  onSelect: (choice: FeedPulseChoice) => void;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<FeedPulseChoice | null>(null);

  useEffect(() => {
    if (!choice) return;
    const timer = setTimeout(onDismiss, THANKS_MS);
    return () => clearTimeout(timer);
  }, [choice, onDismiss]);

  const handlePick = (next: FeedPulseChoice) => {
    if (choice) return;
    setChoice(next);
    onSelect(next);
  };

  return (
    <View
      testID="feed-pulse-banner"
      style={{
        marginHorizontal: 12,
        padding: 10,
        gap: 8,
        borderRadius: 18,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border2,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <Text
          accessibilityLiveRegion="polite"
          numberOfLines={1}
          style={{
            flex: 1,
            fontSize: 13,
            fontFamily: fonts.bodySemi,
            color: choice ? colors.right : colors.textMuted,
            textAlign: choice ? 'center' : 'left',
          }}
        >
          {choice
            ? t('deck.feedPulse.thanks', 'Got it — tuning your next picks.')
            : t('deck.feedPulse.prompt', 'Are these picks hitting?')}
        </Text>
        {!choice ? (
          <Pressable
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel={t('deck.feedPulse.dismiss', 'Dismiss')}
            hitSlop={8}
            testID="feed-pulse-dismiss"
          >
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={15} color={colors.textMuted} strokeWidth={2.2} />
            </View>
          </Pressable>
        ) : null}
      </View>

      {!choice ? (
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <PulseChip
            testID="feed-pulse-good"
            label={t('deck.feedPulse.good', 'Hitting')}
            icon={<ThumbsUp size={13} color={colors.right} strokeWidth={2.3} />}
            onPress={() => handlePick('good')}
          />
          <PulseChip
            testID="feed-pulse-bad"
            label={t('deck.feedPulse.bad', 'Off')}
            icon={<ThumbsDown size={13} color={colors.left} strokeWidth={2.3} />}
            onPress={() => handlePick('bad')}
          />
          <PulseChip
            testID="feed-pulse-variety"
            label={t('deck.feedPulse.variety', 'More variety')}
            icon={<Sparkles size={13} color={colors.accent} strokeWidth={2.3} />}
            onPress={() => handlePick('variety')}
          />
        </View>
      ) : null}
    </View>
  );
}

function PulseChip({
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
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      testID={testID}
      style={{ flex: 1 }}
    >
      <View
        style={{
          minHeight: 36,
          paddingHorizontal: 8,
          borderRadius: 12,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 5,
          backgroundColor: 'rgba(245,245,240,0.06)',
          borderWidth: 1,
          borderColor: colors.border2,
        }}
      >
        {icon}
        <Text
          numberOfLines={1}
          style={{
            flexShrink: 1,
            fontSize: 12,
            fontFamily: fonts.bodySemi,
            color: colors.text,
          }}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
}
