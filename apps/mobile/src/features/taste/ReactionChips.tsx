import { Heart, Star, ThumbsDown, ThumbsUp } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { type WatchReaction, reactionFromRating } from '@flixy/shared';

import { Text } from '../../components/Text';
import { colors, fonts } from '../../theme/tokens';
import { thresholdTick } from '../swipe/haptics';

const CHIPS = [
  { value: 'loved', Icon: Heart, color: colors.accent, key: 'taste.loved', label: 'Loved it' },
  { value: 'liked', Icon: ThumbsUp, color: colors.right, key: 'taste.liked', label: 'Liked it' },
  {
    value: 'disliked',
    Icon: ThumbsDown,
    color: colors.left,
    key: 'taste.disliked',
    label: 'Not for me',
  },
] as const;

/**
 * One-tap opinion on a watched title. Tapping the selected chip clears it.
 * A numeric score, when present, decides which chip lights up.
 */
export function ReactionChips({
  reaction,
  rating,
  onSelect,
  onRate,
  compact = false,
}: {
  reaction?: WatchReaction | null | undefined;
  rating?: number | null | undefined;
  onSelect: (next: WatchReaction | null) => void;
  onRate?: () => void;
  /** Four equal columns on one row, for the floating deck bar. */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const selected = rating != null ? reactionFromRating(rating) : reaction;

  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: compact ? 'nowrap' : 'wrap',
        justifyContent: 'center',
        gap: compact ? 6 : 8,
      }}
    >
      {CHIPS.map(({ value, Icon, color, key, label }) => {
        const active = selected === value;
        return (
          <Chip
            key={value}
            compact={compact}
            testID={`reaction-${value}`}
            label={t(key, label)}
            active={active}
            color={color}
            onPress={() => {
              thresholdTick();
              onSelect(active ? null : value);
            }}
          >
            <Icon size={15} color={active ? color : colors.textMuted} strokeWidth={2.3} />
          </Chip>
        );
      })}
      {onRate ? (
        <Chip
          compact={compact}
          testID="reaction-rate"
          label={rating != null ? `${rating.toFixed(1)}/10` : t('taste.rate', 'Rate')}
          active={rating != null}
          color={colors.up}
          onPress={onRate}
        >
          <Star size={15} color={rating != null ? colors.up : colors.textMuted} strokeWidth={2.3} />
        </Chip>
      ) : null}
    </View>
  );
}

function Chip({
  children,
  label,
  active,
  color,
  onPress,
  testID,
  compact,
}: {
  compact: boolean;
  children: React.ReactNode;
  label: string;
  active: boolean;
  color: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={compact ? { flex: 1 } : undefined}
    >
      {/* Row layout lives on a View: Android ignores flexDirection on the Pressable. */}
      <View
        style={{
          minHeight: compact ? 52 : 44,
          paddingHorizontal: compact ? 4 : 12,
          borderRadius: compact ? 14 : 22,
          flexDirection: compact ? 'column' : 'row',
          justifyContent: 'center',
          alignItems: 'center',
          gap: compact ? 4 : 6,
          backgroundColor: colors.surface2,
          borderWidth: 1,
          borderColor: active ? color : colors.border2,
        }}
      >
        {children}
        <Text
          numberOfLines={1}
          style={{
            fontSize: compact ? 11 : 13,
            fontFamily: fonts.bodySemi,
            color: active ? colors.text : colors.textMuted,
          }}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
}
