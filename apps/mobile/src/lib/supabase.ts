import { type SupabaseClient, createClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';

import { secureStoreAdapter } from './secureStore';

type SupabaseExtra = {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
};

const extra = (Constants.expoConfig?.extra ?? {}) as SupabaseExtra;
const supabaseUrl = extra.supabaseUrl?.trim() ?? '';
const supabaseAnonKey = extra.supabaseAnonKey?.trim() ?? '';

/** Yapilandirilmis proje URL'i (OAuth token callback dogrulamasi icin). */
export const supabaseProjectUrl = supabaseUrl;

export const isSupabaseConfigured = supabaseUrl.length > 0 && supabaseAnonKey.length > 0;

/** Default ceiling for any Supabase request (RN fetch has no timeout on Android). */
export const SUPABASE_FETCH_TIMEOUT_MS = 15_000;

/**
 * fetch wrapper that aborts a stalled request so callers (queues, screens)
 * fail and retry instead of hanging forever. Honours a caller-supplied signal.
 */
export function fetchWithTimeout(
  timeoutMs: number = SUPABASE_FETCH_TIMEOUT_MS,
  baseFetch: typeof fetch = (input, init) => fetch(input, init),
): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const upstream = init?.signal;
    if (upstream) {
      if (upstream.aborted) controller.abort();
      else
        upstream.addEventListener('abort', () => controller.abort(), {
          once: true,
        });
    }
    try {
      return await baseFetch(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };
}

function disabledClient(): SupabaseClient {
  const disabled = new Error(
    'Supabase is not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.',
  );
  return {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      signUp: async () => {
        throw disabled;
      },
      signInWithPassword: async () => {
        throw disabled;
      },
      signInAnonymously: async () => {
        throw disabled;
      },
      signOut: async () => ({ error: null }),
      signInWithOAuth: async () => {
        throw disabled;
      },
      exchangeCodeForSession: async () => {
        throw disabled;
      },
      setSession: async () => {
        throw disabled;
      },
      resetPasswordForEmail: async () => {
        throw disabled;
      },
      updateUser: async () => {
        throw disabled;
      },
    },
    from: () => {
      throw disabled;
    },
  } as unknown as SupabaseClient;
}

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: false,
        // STAB-26: PKCE; kod dogrulayici cihazda kalir, calinan/enjekte edilen kod ise yarar.
        flowType: 'pkce',
        persistSession: true,
        storage: secureStoreAdapter,
      },
      global: { fetch: fetchWithTimeout() },
    })
  : disabledClient();
