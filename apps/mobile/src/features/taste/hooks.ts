import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { LOCAL_TASTE_EVENT_WEIGHTS, type TasteEventType, type Title } from '@flixy/shared';

import { localDb } from '../../lib/localDb';
import { useSession } from '../auth/useSession';
import { enqueueTasteEvent } from './sync';

export function useRecordTasteEvent() {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const userId = session?.user?.id ?? null;
  const isAnonymous = Boolean(session?.isAnonymous);

  return useCallback(
    async (eventType: TasteEventType, title: Title): Promise<void> => {
      if (!userId) return;
      const recorded = await localDb.recordTasteEvent({
        userId,
        itemId: title.id,
        itemType: title.kind,
        genres: title.genres,
        eventType,
      });
      if (recorded) {
        void enqueueTasteEvent({
          userId,
          titleId: title.id,
          kind: eventType,
          weight: LOCAL_TASTE_EVENT_WEIGHTS[eventType] ?? 0,
          occurredAt: new Date().toISOString(),
          isAnonymous,
        });
        await queryClient.invalidateQueries({ queryKey: ['taste_signal', userId] });
      }
    },
    [isAnonymous, queryClient, userId],
  );
}
