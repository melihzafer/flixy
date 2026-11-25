import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';
import { scrubSentryBreadcrumb, scrubSentryEvent } from '../features/telemetry/scrub';

const dsn = (Constants.expoConfig?.extra as { sentryDsn?: string } | undefined)?.sentryDsn;

export function initSentry() {
  if (!dsn) return;
  Sentry.init({
    dsn,
    enableAutoSessionTracking: true,
    // STAB-25: kullanici kimligi/IP otomatik gonderilmesin.
    sendDefaultPii: false,
    environment: __DEV__ ? 'development' : 'production',
    ...(Constants.expoConfig?.version ? { release: Constants.expoConfig.version } : {}),
    tracesSampleRate: 0.1,
    debug: false,
    // STAB-01: strip api_key / Authorization before anything leaves the device.
    beforeBreadcrumb: (breadcrumb) => scrubSentryBreadcrumb(breadcrumb),
    beforeSend: (event) => scrubSentryEvent(event),
  });
}

export { Sentry };
