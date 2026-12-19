import type { ExpoConfig } from 'expo/config';

declare const process: { env: Record<string, string | undefined> };

// These values are read from `process.env` at BUILD time and baked into
// `extra` below. EAS cloud builds do NOT see the gitignored `.env.local`, so
// they must be provided as EAS environment variables scoped to the build
// profile's `environment` (see eas.json + docs/HUMAN_BLOCKERS.md HB-009).
// Release builds must fail closed when required runtime configuration is
// absent. Otherwise the installed app silently falls back to development-only
// local auth and catalogue behavior.
const appVariant = process.env.APP_VARIANT ?? 'development';
if (appVariant !== 'development') {
  const requiredRuntimeEnv = {
    TMDB_API_KEY: process.env.TMDB_API_KEY,
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  };
  const missing = Object.entries(requiredRuntimeEnv)
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(
      `[flixy] Refusing to build "${appVariant}" without required runtime env vars: ${missing.join(', ')}. Configure the EAS environment first (see docs/HUMAN_BLOCKERS.md HB-009).`,
    );
  }
}

const config: ExpoConfig = {
  name: 'Flixy',
  slug: 'flixy',
  owner: 'zwolfe',
  version: '0.2.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  scheme: 'flixy',
  userInterfaceStyle: 'dark',
  backgroundColor: '#0A0A0B',
  androidNavigationBar: {
    barStyle: 'light-content',
    backgroundColor: '#0A0A0B',
  },
  newArchEnabled: true,
  splash: {
    image: './assets/splash.png',
    resizeMode: 'contain',
    backgroundColor: '#0A0A0B',
  },
  assetBundlePatterns: ['assets/**'],
  ios: {
    supportsTablet: false,
    bundleIdentifier: 'app.flixy.mobile',
    associatedDomains: ['applinks:flixy.app'],
  },
  android: {
    package: 'app.flixy.mobile',
    versionCode: 2,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#0A0A0B',
    },
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          { scheme: 'https', host: 'flixy.app' },
          { scheme: 'flixy', host: '*' },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  web: { bundler: 'metro', output: 'static' },
  plugins: [
    'expo-router',
    'expo-font',
    'expo-secure-store',
    'expo-localization',
    'expo-web-browser',
    [
      'expo-build-properties',
      {
        android: {
          // R8 + kaynak küçültme: yalnızca release derlemelerini etkiler.
          enableProguardInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          useLegacyPackaging: false,
          // Production'da yalnızca ARM ABI'leri; preview APK emülatör için evrensel kalır.
          ...(appVariant === 'production' || process.env.ANDROID_ARM_ONLY === '1'
            ? { buildArchs: ['arm64-v8a', 'armeabi-v7a'] }
            : {}),
        },
      },
    ],
    [
      '@sentry/react-native/expo',
      {
        organization: process.env.SENTRY_ORG ?? 'o4511025219239936',
        project: process.env.SENTRY_PROJECT ?? 'flixy-mobile',
        url: 'https://de.sentry.io/',
      },
    ],
    [
      'expo-notifications',
      {
        icon: './assets/notification-icon.png',
        color: '#FF4D1C',
        defaultChannel: 'flixy-movie-night',
      },
    ],
  ],
  experiments: { typedRoutes: true },
  extra: {
    eas: { projectId: process.env.EXPO_PROJECT_ID ?? 'c279a523-ab5e-4627-93d6-c35a56798d4f' },
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    supabaseOAuthRedirectUri: process.env.EXPO_PUBLIC_SUPABASE_OAUTH_REDIRECT_URI,
    sentryDsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
    posthogKey: process.env.EXPO_PUBLIC_POSTHOG_API_KEY,
    posthogHost: process.env.EXPO_PUBLIC_POSTHOG_HOST,
    tmdbApiKey: process.env.TMDB_API_KEY,
    tmdbReadAccessToken: process.env.TMDB_READ_ACCESS_TOKEN,
    googleOAuthClientId: process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID,
    googleOAuthRedirectUri:
      process.env.EXPO_PUBLIC_GOOGLE_OAUTH_REDIRECT_URI ?? 'flixy://oauth/google',
  },
};

export default config;
