import { Stack } from 'expo-router';

import { colors } from '../../src/theme/tokens';

// Ilk (welcome) ve son (notifications) adim haric her adimda geri tusu gorunur.
const NO_BACK_ROUTES = new Set(['welcome', 'notifications']);

export default function OnboardingLayout() {
  return (
    <Stack
      screenOptions={({ route }) => {
        const showBack = !NO_BACK_ROUTES.has(route.name);
        return {
          headerShown: showBack,
          headerTitle: '',
          headerShadowVisible: false,
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
          headerBackTitle: '',
          contentStyle: { backgroundColor: colors.bg },
          gestureEnabled: showBack,
        };
      }}
    />
  );
}
