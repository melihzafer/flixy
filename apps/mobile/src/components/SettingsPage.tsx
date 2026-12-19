import { useRouter } from 'expo-router';
import { Check, ChevronLeft } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { confirmAction } from '../lib/confirmAction';
import { colors, fonts, radii, spacing } from '../theme/tokens';
import { ListGroupContext } from './ListRow';
import { Screen } from './Screen';
import { SectionLabel } from './SectionLabel';
import { Text } from './Text';

type SettingsPageProps = {
  title: string;
  subtitle?: string;
  children: ReactNode;
  showBack?: boolean;
  bodyInset?: boolean;
  /** true iken Back, kaydedilmemis degisiklikler icin onay ister. */
  hasUnsavedChanges?: boolean;
};

export function SettingsPage({
  title,
  subtitle,
  children,
  showBack = true,
  bodyInset = true,
  hasUnsavedChanges = false,
}: SettingsPageProps) {
  const router = useRouter();
  const { t } = useTranslation();

  const leave = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(app)/(tabs)/profile');
    }
  };

  const goBack = () => {
    if (!hasUnsavedChanges) {
      leave();
      return;
    }
    confirmAction({
      title: t('common.discardTitle', 'Discard changes?'),
      message: t('common.discardBody', 'Your unsaved changes will be lost.'),
      confirmLabel: t('common.discard', 'Discard'),
      cancelLabel: t('common.keepEditing', 'Keep editing'),
      destructive: true,
      onConfirm: leave,
    });
  };

  return (
    <Screen scroll={true}>
      <View style={styles.header}>
        {showBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.back', 'Back')}
            hitSlop={12}
            onPress={goBack}
            testID="settings-back-button"
            style={styles.backButton}
          >
            {({ pressed }) => (
              <View style={[styles.backInner, pressed ? styles.backButtonPressed : null]}>
                <ChevronLeft size={20} color={colors.text} strokeWidth={2.2} />
                <Text style={styles.backLabel}>{t('common.back', 'Back')}</Text>
              </View>
            )}
          </Pressable>
        ) : null}
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      <View style={[styles.body, bodyInset ? styles.bodyInset : null]}>{children}</View>
    </Screen>
  );
}

export function SelectOption({
  label,
  description,
  selected,
  onPress,
  disabled,
}: {
  label: string;
  description?: string | undefined;
  selected?: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.optionShell, disabled ? styles.optionDisabled : null]}
    >
      {({ pressed }) => (
        <View
          style={[
            styles.option,
            selected && styles.optionSelected,
            pressed && !disabled ? styles.optionPressed : null,
          ]}
        >
          <View style={styles.optionText}>
            <Text style={styles.optionLabel}>{label}</Text>
            {description ? <Text style={styles.optionDescription}>{description}</Text> : null}
          </View>
          {selected ? (
            <View style={styles.checkShell}>
              <Check size={18} color={colors.accent} strokeWidth={2.6} />
            </View>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

/**
 * Grouped settings surface with an optional sentence-case label. Shared by the
 * Profile tab and the Settings hub so rows sit inside one clean container with
 * subtle hairline dividers instead of separate floating boxes.
 */
export function SettingsGroup({
  title,
  children,
  topInset = true,
}: {
  title?: string;
  children: ReactNode;
  topInset?: boolean;
}) {
  return (
    <View style={[styles.group, topInset && styles.groupTop]}>
      {title ? (
        <View style={styles.groupTitle}>
          <SectionLabel>{title}</SectionLabel>
        </View>
      ) : null}
      <View style={styles.groupCard}>
        <View style={styles.groupClip}>
          <ListGroupContext.Provider value={true}>{children}</ListGroupContext.Provider>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing[2],
    paddingHorizontal: spacing[5],
    paddingTop: spacing[3],
    paddingBottom: spacing[4],
  },
  backButton: {
    alignSelf: 'flex-start',
    minHeight: 44,
    marginBottom: spacing[2],
  },
  backInner: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingLeft: spacing[3],
    paddingRight: spacing[4],
  },
  backButtonPressed: {
    backgroundColor: colors.surface2,
    borderColor: colors.border2,
  },
  backLabel: {
    color: colors.text,
    fontFamily: fonts.bodySemi,
    fontSize: 14,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 30,
    letterSpacing: -0.6,
    lineHeight: 36,
  },
  subtitle: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 21,
  },
  body: {
    gap: spacing[5],
    paddingBottom: spacing[8],
  },
  bodyInset: {
    paddingHorizontal: spacing[4],
  },
  optionShell: {
    minHeight: 56,
  },
  option: {
    minHeight: 56,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
  },
  optionSelected: {
    backgroundColor: 'rgba(255,77,28,0.12)',
    borderColor: colors.accentBorder,
  },
  optionPressed: {
    backgroundColor: colors.surface2,
  },
  optionDisabled: {
    opacity: 0.5,
  },
  optionText: {
    flex: 1,
    minWidth: 0,
  },
  optionLabel: {
    color: colors.text,
    fontFamily: fonts.bodySemi,
    fontSize: 14,
    lineHeight: 19,
  },
  optionDescription: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  checkShell: {
    minWidth: 24,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  group: {
    gap: spacing[2],
    paddingHorizontal: spacing[4],
  },
  groupTop: {
    marginTop: spacing[1],
  },
  groupTitle: {
    paddingHorizontal: spacing[1],
  },
  groupCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  groupClip: {
    marginBottom: -StyleSheet.hairlineWidth,
  },
});
