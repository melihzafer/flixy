import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session, User } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { logger } from '../../lib/logger';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { useSwipeQueue } from '../swipe/queue';
import { watchlistQueue } from '../watchlist/queue';
import { isReadOnlyRefreshTokenError } from './authErrors';

export type AuthSession = {
  session: Session | null;
  user: User | null;
  isAnonymous: boolean;
};

const SESSION_KEY = ['auth', 'session'] as const;
const SESSION_STORAGE_KEY = 'flixy.local_session.v2';
export const SESSION_READ_TIMEOUT_MS = 8_000;

const EMPTY_SESSION: AuthSession = {
  session: null,
  user: null,
  isAnonymous: false,
};

let currentSession: AuthSession = EMPTY_SESSION;

/**
 * Whether the persisted local session has been read from storage at least
 * once. Until then `currentSession` is a placeholder EMPTY_SESSION that must
 * never be replayed to subscribers: writing it into the query cache would flip
 * `useSession().isLoading` to false with a null session while the real session
 * is still loading, flashing the auth screen before the home redirect.
 */
let isSessionHydrated = false;

/** User id of the last known session; used to detect sign-out / account switch. */
let lastUserId: string | null = null;
/** Upper bound for queue cleanup so it can never hold up sign-out. */
const QUEUE_PURGE_TIMEOUT_MS = 3_000;

/**
 * Drop offline queue ops (watchlist + swipe) left by a previous user so they
 * are never replayed under another account. Local history (localDb) is kept.
 * Error-tolerant and time-boxed: it never throws and never blocks for long.
 */
export async function purgeUserQueues(userId?: string): Promise<void> {
  const run = Promise.allSettled([
    watchlistQueue.purge(),
    useSwipeQueue.getState().purge(userId),
  ]).then((results) => {
    for (const result of results) {
      if (result.status === 'rejected') {
        logger.warn('auth.queue purge failed', {
          message: result.reason instanceof Error ? result.reason.message : String(result.reason),
        });
      }
    }
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      logger.warn('auth.queue purge timed out');
      resolve();
    }, QUEUE_PURGE_TIMEOUT_MS);
  });
  try {
    await Promise.race([run, timeout]);
  } catch {
    // allSettled never rejects; belt and braces so sign-out cannot fail here.
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Record the session user; purge the previous user's queues when it changed. */
function trackSessionUser(next: AuthSession): Promise<void> {
  const nextId = next.user?.id ?? null;
  const prevId = lastUserId;
  lastUserId = nextId;
  if (prevId && prevId !== nextId) return purgeUserQueues(prevId);
  return Promise.resolve();
}

const listeners = new Set<(session: AuthSession) => void>();

export function subscribeToSession(callback: (session: AuthSession) => void) {
  listeners.add(callback);
  if (isSessionHydrated) callback(currentSession);
  return () => {
    listeners.delete(callback);
  };
}

function notifyListeners() {
  for (const listener of listeners) {
    listener(currentSession);
  }
}

function isAnonymousUser(user: User | null) {
  if (!user) return false;
  return Boolean(
    (user as User & { is_anonymous?: boolean }).is_anonymous ?? user.app_metadata?.is_anonymous,
  );
}

function sessionFromSupabase(session: Session | null): AuthSession {
  const user = session?.user ?? null;
  return {
    session,
    user,
    isAnonymous: isAnonymousUser(user),
  };
}

async function getSupabaseSession(): Promise<AuthSession> {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    if (isReadOnlyRefreshTokenError(error)) {
      logger.warn('auth.session refresh failed; clearing stale session', {
        message: error.message,
      });
      await supabase.auth.signOut();
      currentSession = EMPTY_SESSION;
      isSessionHydrated = true;
      return currentSession;
    }
    throw error;
  }
  currentSession = sessionFromSupabase(data.session);
  lastUserId = currentSession.user?.id ?? null;
  isSessionHydrated = true;
  return currentSession;
}

export async function getLocalSession(): Promise<AuthSession> {
  try {
    const raw = await AsyncStorage.getItem(SESSION_STORAGE_KEY);
    if (raw) {
      currentSession = JSON.parse(raw);
      lastUserId = currentSession.user?.id ?? null;
    }
  } catch (e) {
    logger.warn('auth.local_session load failed', { message: (e as Error).message });
  }
  isSessionHydrated = true;
  return currentSession;
}

export function getSessionSnapshot(): Promise<AuthSession> {
  if (!isSupabaseConfigured) return getLocalSession();

  const sessionPromise = getSupabaseSession();
  return new Promise((resolve) => {
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      currentSession = EMPTY_SESSION;
      isSessionHydrated = true;
      logger.warn('auth.session read timed out; continuing as guest');
      resolve(currentSession);
    }, SESSION_READ_TIMEOUT_MS);

    void sessionPromise.then(
      (session) => {
        clearTimeout(timeoutId);
        if (settled) {
          currentSession = session;
          notifyListeners();
          return;
        }
        settled = true;
        resolve(session);
      },
      (error: unknown) => {
        clearTimeout(timeoutId);
        if (settled) return;
        settled = true;
        logger.warn('auth.session read failed; continuing as guest', {
          message: error instanceof Error ? error.message : String(error),
        });
        currentSession = EMPTY_SESSION;
        isSessionHydrated = true;
        resolve(currentSession);
      },
    );
  });
}

export async function setLocalSession(session: AuthSession) {
  currentSession = session;
  isSessionHydrated = true;
  const purged = trackSessionUser(session);
  notifyListeners();
  try {
    await AsyncStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch (e) {
    logger.warn('auth.local_session save failed', { message: (e as Error).message });
  }
  await purged;
}

type AuthEventHandler = (event: string, next: AuthSession) => void;
const authHandlers = new Set<AuthEventHandler>();
let authSubscription: { unsubscribe: () => void } | null = null;

/**
 * SET-22: sifre sifirlama linkinden gelen "recovery" oturumunda mevcut sifre
 * bilinmez; change-password ekrani bu durumda mevcut sifre sormaz.
 */
let passwordRecoverySession = false;
export function isPasswordRecoverySession(): boolean {
  return passwordRecoverySession;
}
export function clearPasswordRecoverySession(): void {
  passwordRecoverySession = false;
}

/**
 * STAB-14: tek bir supabase.auth.onAuthStateChange dinleyicisi; useSession()
 * cagri sayisindan bagimsiz. Modul durumu burada bir kez guncellenir, hook'lar
 * sadece kendi query cache'lerini besler.
 */
function subscribeAuthEvents(handler: AuthEventHandler) {
  authHandlers.add(handler);
  if (!authSubscription) {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') passwordRecoverySession = true;
      if (event === 'SIGNED_OUT') passwordRecoverySession = false;
      const next = sessionFromSupabase(session);
      currentSession = next;
      void trackSessionUser(next);
      notifyListeners();
      if (event === 'SIGNED_OUT') {
        // STAB-15: sunucu tarafli cikis (revoke/expire) da yerel durumu temizlesin.
        // Lazy: anonSwipe store modulu import aninda AsyncStorage okur; ilk yuklemeyi etkilemesin.
        void import('../../stores/anonSwipe')
          .then((m) => m.useAnonSwipeStore.getState().reset())
          .catch(() => {});
      }
      for (const h of [...authHandlers]) h(event, next);
    });
    authSubscription = data.subscription;
  }
  return () => {
    authHandlers.delete(handler);
    if (authHandlers.size === 0 && authSubscription) {
      authSubscription.unsubscribe();
      authSubscription = null;
    }
  };
}

function isSameSession(a: AuthSession | undefined, b: AuthSession): boolean {
  if (!a) return false;
  return (
    (a.user?.id ?? null) === (b.user?.id ?? null) &&
    (a.session?.access_token ?? null) === (b.session?.access_token ?? null) &&
    a.isAnonymous === b.isAnonymous
  );
}

export function useSession() {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: SESSION_KEY,
    queryFn: getSessionSnapshot,
    staleTime: Number.POSITIVE_INFINITY,
  });

  useEffect(() => {
    if (isSupabaseConfigured) {
      return subscribeAuthEvents((event, next) => {
        if (event === 'SIGNED_OUT') {
          // STAB-15: onceki kullanicinin profil/tercih/entitlement cache'i
          // sonraki hesaba sizmasin. Oturum anahtari asagida yeniden yazilir.
          qc.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
        }
        // STAB-14: kullanici ve token ayniysa (or. saatlik TOKEN_REFRESHED
        // disi olaylar) cache'e yeni nesne yazma.
        if (isSameSession(qc.getQueryData<AuthSession>(SESSION_KEY), next)) return;
        qc.setQueryData<AuthSession>(SESSION_KEY, next);
      });
    }

    return subscribeToSession((session) => {
      qc.setQueryData<AuthSession>(SESSION_KEY, session);
    });
  }, [qc]);

  return query;
}

export const authQueryKeys = { session: SESSION_KEY };
