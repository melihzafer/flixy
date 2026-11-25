import { View } from 'react-native';

import { colors } from '../theme/tokens';

type Props = {
  /** Zero-based index of the current onboarding step. */
  current: number;
  total?: number;
};

/** Onboarding adimlari icin ortak ilerleme cubugu (welcome sonrasi 5 adim). */
export const ONBOARDING_STEP_TOTAL = 5;

export function OnboardingProgress({ current, total = ONBOARDING_STEP_TOTAL }: Props) {
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 1, max: total, now: Math.min(current + 1, total) }}
      style={{
        flexDirection: 'row',
        gap: 5,
        marginBottom: 28,
        paddingHorizontal: 20,
        paddingTop: 20,
      }}
    >
      {Array.from({ length: total }, (_, i) => `onboarding-dot-${i}`).map((key, i) => (
        <View
          key={key}
          style={{
            height: 3,
            borderRadius: 2,
            flex: 1,
            backgroundColor:
              i < current
                ? colors.accent
                : i === current
                  ? 'rgba(255,77,28,0.5)'
                  : 'rgba(255,255,255,0.1)',
          }}
        />
      ))}
    </View>
  );
}
