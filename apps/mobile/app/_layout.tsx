import '../src/lib/silenceWarnings';

import { Damion_400Regular } from '@expo-google-fonts/damion/400Regular';
import { DMSans_400Regular } from '@expo-google-fonts/dm-sans/400Regular';
import { DMSans_500Medium } from '@expo-google-fonts/dm-sans/500Medium';
import { DMSans_600SemiBold } from '@expo-google-fonts/dm-sans/600SemiBold';
import { DMSans_700Bold } from '@expo-google-fonts/dm-sans/700Bold';
import { Newsreader_400Regular } from '@expo-google-fonts/newsreader/400Regular';
import { Newsreader_400Regular_Italic } from '@expo-google-fonts/newsreader/400Regular_Italic';
import { Newsreader_500Medium } from '@expo-google-fonts/newsreader/500Medium';
import { Newsreader_600SemiBold_Italic } from '@expo-google-fonts/newsreader/600SemiBold_Italic';
import { Newsreader_700Bold_Italic } from '@expo-google-fonts/newsreader/700Bold_Italic';
import { Newsreader_800ExtraBold_Italic } from '@expo-google-fonts/newsreader/800ExtraBold_Italic';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { InteractionManager, LogBox, Platform, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import '../src/i18n';

import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { PwaInstallModal } from '../src/components/PwaInstallModal';
import { useAuthDeepLink } from '../src/features/auth/useAuthDeepLink';
import { useI18nLanguage } from '../src/features/auth/useI18nLanguage';
import { SESSION_READ_TIMEOUT_MS, useSession } from '../src/features/auth/useSession';
import { initAnalytics } from '../src/lib/analytics';
import { onLocalDbPersistError } from '../src/lib/localDb';
import { logger } from '../src/lib/logger';
import {
  PERSIST_BUSTER,
  PERSIST_MAX_AGE_MS,
  queryClient,
  queryPersister,
  setupQueryManagers,
  shouldPersistQuery,
} from '../src/lib/query';
import { initSentry } from '../src/lib/sentry';
import { isSupabaseConfigured } from '../src/lib/supabase';
import { colors } from '../src/theme/tokens';

void SplashScreen.preventAutoHideAsync();
WebBrowser.maybeCompleteAuthSession();
initSentry();
setupQueryManagers();
// Yerel kalıcı yazma hataları Sentry'ye gider (kota dolu / storage hatası)
onLocalDbPersistError((e) =>
  logger.error('localDb.persist failed', { key: e.storageKey, label: e.label, quota: e.isQuota }),
);

LogBox.ignoreLogs([
  /Method readAsStringAsync imported from "expo-file-system" is deprecated/,
  /Method writeAsStringAsync imported from "expo-file-system" is deprecated/,
]);

/** Splash zaten gizliyse / native splash yoksa (fast refresh) reddedilmeyi yut. */
function hideSplash() {
  SplashScreen.hideAsync().catch(() => {});
}

/**
 * STAB-24: release build'de Supabase env eksikse sahte (mock) hesaplara dusmek
 * yerine engelleyici bir yapilandirma hatasi goster.
 */
function ConfigErrorScreen() {
  const { t } = useTranslation();
  useEffect(() => {
    hideSplash();
  }, []);
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        gap: 12,
      }}
    >
      <Text style={{ color: colors.text, fontSize: 22, textAlign: 'center' }}>
        {t('app.configError.title')}
      </Text>
      <Text style={{ color: colors.textMuted, fontSize: 14, textAlign: 'center', maxWidth: 320 }}>
        {t('app.configError.body')}
      </Text>
    </View>
  );
}

function AppSideEffects() {
  useAuthDeepLink();
  useI18nLanguage();
  useEffect(() => {
    // LITE-15: Sentry erken (crash yakalama), PostHog ilk render/etkilesim sonrasi.
    const task = InteractionManager.runAfterInteractions(() => initAnalytics());
    return () => task.cancel();
  }, []);
  useEffect(() => {
    // Paint the root window (the area behind the system bars / gesture nav) dark
    // so the bottom never flashes white on Android. Config sets this for fresh
    // installs; this covers the running app without a native rebuild.
    void SystemUI.setBackgroundColorAsync('#0A0A0B');
  }, []);
  return null;
}

/**
 * Holds the native splash screen until the auth session has actually resolved,
 * so the user never sees the auth screen flash before being redirected home
 * (or vice-versa). A timeout guarantees the splash never gets stuck.
 */
function SplashGate() {
  const { isLoading: sessionLoading } = useSession();
  useEffect(() => {
    if (!sessionLoading) hideSplash();
  }, [sessionLoading]);
  useEffect(() => {
    // STAB-13: guvenlik zamanlayicisi oturum okuma zaman asimindan (8s) SONRA
    // calisir; yoksa yavas aglarda auth ekrani flash'i geri gelir.
    const id = setTimeout(hideSplash, SESSION_READ_TIMEOUT_MS + 1000);
    return () => clearTimeout(id);
  }, []);
  return null;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Newsreader_400Regular,
    Newsreader_400Regular_Italic,
    Newsreader_500Medium,
    Newsreader_600SemiBold_Italic,
    Newsreader_700Bold_Italic,
    Newsreader_800ExtraBold_Italic,
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
    DMSans_700Bold,
  });

  // LITE-02: dekoratif wordmark fontu (Damion) acilisi engellemesin; yuklenene
  // kadar sistem fontu gorunur.
  useFonts({ Damion_400Regular });

  // STAB-35: ErrorBoundary disinda da calisan emniyet; render hatasinda splash takili kalmasin.
  useEffect(() => {
    const id = setTimeout(hideSplash, SESSION_READ_TIMEOUT_MS + 2000);
    return () => clearTimeout(id);
  }, []);

  // Native splash timing is part of the mobile launch contract. On web,
  // keeping the entire router tree out of the DOM while a bundled font is
  // resolving makes the statically-rendered PWA look frozen and removes all
  // interaction from otherwise valid routes. The generated @font-face rules
  // provide a fallback while the web font finishes loading.
  if (Platform.OS !== 'web' && !fontsLoaded && !fontError) {
    return null;
  }

  // STAB-35: ErrorBoundary tum agaci sarar (yan etkiler, splash, PWA modal dahil).
  const appTree = (
    <ErrorBoundary>
      <AppSideEffects />
      <SplashGate />
      <StatusBar style="light" />
      {Platform.OS === 'web' ? <PwaInstallModal /> : null}
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      />
    </ErrorBoundary>
  );

  if (!__DEV__ && !isSupabaseConfigured) return <ConfigErrorScreen />;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider>
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={{
            persister: queryPersister,
            maxAge: PERSIST_MAX_AGE_MS,
            // STAB-36: web (PWA) de ayni allow-list + surum buster ile kalici cache kullanir.
            buster: PERSIST_BUSTER,
            dehydrateOptions: {
              // STAB-16 / LITE-26: allow-list (src/lib/query.ts shouldPersistQuery).
              // Never persisted: 'auth' (stale session flashes the wrong screen),
              // 'deck_exclusions' (Sets serialize to {}), 'taste_signal' / 'swipes'
              // (derived, time-bucketed), ['titles','query'] (deck pages must be
              // fresh on cold open). Detail / byIds caches are size-capped LRU.
              shouldDehydrateQuery: shouldPersistQuery,
            },
          }}
        >
          {appTree}
        </PersistQueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
