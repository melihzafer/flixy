import { ChevronRight } from 'lucide-react-native';
import { type ReactNode, createContext, useContext } from 'react';
import { Pressable, type PressableProps, StyleSheet, View, type ViewStyle } from 'react-native';

import { colors, fonts, spacing } from '../theme/tokens';
import { Text } from './Text';

export const ListGroupContext = createContext(false);

export type ListRowTone = 'default' | 'accent' | 'danger';

export type ListRowProps = Omit<PressableProps, 'children' | 'style'> & {
  label: string;
  value?: string | undefined;
  subtitle?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  tone?: ListRowTone;
  disabled?: boolean;
  accessibilityLabel?: string;
  labelNumberOfLines?: number;
  subtitleNumberOfLines?: number;
  valueNumberOfLines?: number;
  style?: ViewStyle;
};

const toneColor: Record<ListRowTone, string> = {
  default: colors.text,
  accent: colors.accent,
  danger: colors.left,
};

/**
 * Shared row primitive for settings/profile/watchlist-style lists.
 * Handles wrapping content, optional leading/trailing slots, and 44px+ targets.
 * Inside a SettingsGroup it renders flush with a hairline divider; standalone
 * rows render inside a calm single card surface.
 */
export function ListRow({
  label,
  value,
  subtitle,
  leading,
  trailing,
  tone = 'default',
  disabled,
  onPress,
  accessibilityLabel,
  labelNumberOfLines = 1,
  subtitleNumberOfLines = 2,
  valueNumberOfLines = 1,
  style,
  ...rest
}: ListRowProps) {
  const isGrouped = useContext(ListGroupContext);
  const isInteractive = !!onPress;
  const resolvedTrailing =
    trailing ?? (isInteractive ? <ChevronRight color={colors.textDim} size={18} /> : null);

  return (
    <Pressable
      accessibilityRole={isInteractive ? 'button' : 'none'}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.touchShell, disabled && styles.disabled, style]}
      {...rest}
    >
      {({ pressed }) => (
        <View
          style={[
            styles.innerRow,
            isGrouped ? styles.groupedRow : styles.standaloneRow,
            pressed && !disabled && isInteractive
              ? isGrouped
                ? styles.groupedPressed
                : styles.standalonePressed
              : null,
          ]}
        >
          {leading ? <View style={styles.leading}>{leading}</View> : null}

          <View style={styles.content}>
            <Text
              numberOfLines={labelNumberOfLines}
              style={[styles.label, { color: toneColor[tone] }]}
            >
              {label}
            </Text>
            {subtitle ? (
              <Text numberOfLines={subtitleNumberOfLines} tone="muted" style={styles.subtitle}>
                {subtitle}
              </Text>
            ) : null}
          </View>

          {value ? (
            <Text numberOfLines={valueNumberOfLines} tone="muted" style={styles.value}>
              {value}
            </Text>
          ) : null}

          {resolvedTrailing ? <View style={styles.trailing}>{resolvedTrailing}</View> : null}
        </View>
      )}
    </Pressable>
  );
}

export const SettingsRow = ListRow;

const styles = StyleSheet.create({
  touchShell: {
    minHeight: 56,
  },
  innerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
  },
  groupedRow: {
    minHeight: 58,
    borderRadius: 0,
    backgroundColor: 'transparent',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  groupedPressed: {
    backgroundColor: colors.surface2,
  },
  standaloneRow: {
    minHeight: 60,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  standalonePressed: {
    backgroundColor: colors.surface2,
    borderColor: colors.border2,
  },
  disabled: {
    opacity: 0.5,
  },
  leading: {
    width: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
    minWidth: 0,
  },
  label: {
    fontFamily: fonts.bodySemi,
    fontSize: 15,
    lineHeight: 20,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 13,
    lineHeight: 18,
  },
  value: {
    maxWidth: '38%',
    flexShrink: 1,
    minWidth: 0,
    textAlign: 'right',
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  trailing: {
    minWidth: 20,
    alignItems: 'flex-end',
  },
});
