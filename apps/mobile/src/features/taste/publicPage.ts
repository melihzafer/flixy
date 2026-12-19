import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import type { PublicTasteSnapshot } from '@flixy/shared';

import { logger } from '../../lib/logger';
import { WEB_APP_ORIGIN } from '../../lib/share';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { useSession } from '../auth/useSession';

const TABLE = 'public_taste_pages';

export const publicPageUrl = (handle: string) => `${WEB_APP_ORIGIN}/u/${handle}`;

/** Thrown when another user already owns the chosen name. */
export class HandleTakenError extends Error {}

// jsonb does not keep key order, so compare with sorted keys.
const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );

/**
 * The user's opt-in public page. A row means "public": publishing writes the
 * snapshot, switching off deletes the row. While public, the snapshot follows
 * the user's taste automatically.
 */
export function usePublicPage(snapshot: PublicTasteSnapshot, ready: boolean) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const userId = session?.user && !session.isAnonymous ? session.user.id : null;
  const key = ['public_taste_page', userId];

  const page = useQuery({
    queryKey: key,
    enabled: isSupabaseConfigured && !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from(TABLE)
        .select('handle,data')
        .eq('user_id', userId as string)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as { handle: string; data: PublicTasteSnapshot } | null) ?? null;
    },
  });

  const publish = useMutation({
    mutationFn: async (handle: string) => {
      if (!userId) throw new Error('sign in first');
      const { error } = await supabase.from(TABLE).upsert({
        user_id: userId,
        handle,
        data: snapshot,
        updated_at: new Date().toISOString(),
      });
      if (error?.code === '23505') throw new HandleTakenError(handle);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  const unpublish = useMutation({
    mutationFn: async () => {
      if (!userId) return;
      const { error } = await supabase.from(TABLE).delete().eq('user_id', userId);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  const published = page.data ?? null;
  const stale = !!published && ready && stable(published.data) !== stable(snapshot);
  const refresh = publish.mutate;
  const handle = published?.handle;
  const idle = !publish.isPending && !publish.isError && !unpublish.isPending;
  useEffect(() => {
    if (!stale || !handle || !idle) return;
    refresh(handle, {
      onError: (error) => logger.warn('taste page refresh failed', { message: error.message }),
    });
  }, [stale, handle, idle, refresh]);

  return {
    available: isSupabaseConfigured && !!userId,
    handle: handle ?? null,
    url: handle ? publicPageUrl(handle) : null,
    isLoading: page.isLoading,
    publish,
    unpublish,
  };
}
