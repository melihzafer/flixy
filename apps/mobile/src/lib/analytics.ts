import Constants from 'expo-constants';
import type PostHogType from 'posthog-react-native';

const extra = (Constants.expoConfig?.extra ?? {}) as {
  posthogKey?: string;
  posthogHost?: string;
};

type AnalyticsProperties = Record<string, string | number | boolean | null>;

const canInitializePostHog = typeof window !== 'undefined';

/**
 * LITE-15: PostHog artik import aninda degil, ilk render sonrasi initAnalytics()
 * ile (ve yalnizca anahtar varsa) lazy require edilir. Init'ten once gelen
 * olaylar kuyruga alinip init sonrasi gonderilir.
 */
export let posthog: PostHogType | null = null;
let initialized = false;
const MAX_PENDING = 50;
const pending: Array<[string, AnalyticsProperties | undefined]> = [];

export function initAnalytics(): void {
  if (initialized) return;
  initialized = true;
  if (!extra.posthogKey || !canInitializePostHog) {
    pending.length = 0;
    return;
  }
  try {
    const mod = require('posthog-react-native');
    const PostHog = (mod.default ?? mod.PostHog) as typeof PostHogType;
    posthog = new PostHog(extra.posthogKey, {
      host: extra.posthogHost ?? 'https://us.posthog.com',
    });
    for (const [event, props] of pending.splice(0)) posthog.capture(event, props);
  } catch {
    // Analytics asla uygulamayi dusurmemeli.
    posthog = null;
    pending.length = 0;
  }
}

function toAnalyticsProperties(
  properties?: Record<string, unknown>,
): AnalyticsProperties | undefined {
  if (!properties) return undefined;
  const out: AnalyticsProperties = {};
  for (const [key, value] of Object.entries(properties)) {
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      value === null
    ) {
      out[key] = value;
    }
  }
  return out;
}

export function track(event: string, properties?: Record<string, unknown>) {
  const props = toAnalyticsProperties(properties);
  if (posthog) {
    posthog.capture(event, props);
  } else if (!initialized && extra.posthogKey && pending.length < MAX_PENDING) {
    pending.push([event, props]);
  }
}
