import { Check } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { WatchReaction } from '@flixy/shared';

import { Text } from '../../components/Text';
import { colors, fonts } from '../../theme/tokens';
import { useSetOpinion } from '../watchlist/hooks';
import { RatingSheet } from './RatingSheet';
import { ReactionChips } from './ReactionChips';

const VISIBLE_MS = 4000;
const THANKS_MS = 900;

export type SeenTarget = { titleId: string; title: string; crowdRating?: number | null };

/**
 * Floats over the deck after a "Seen" swipe. It never blocks the next card and
 * leaves by itself; ignoring it records no opinion. The parent keys it by title.
 */
export function SeenReactionBar({ target, onDone }: { target: SeenTarget; onDone: () => void }) {
  const { t } = useTranslation();
  const setOpinion = useSetOpinion();
  const [choice, setChoice] = useState<WatchReaction | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const answered = choice != null || rating != null;
  const failed = setOpinion.isError;

  useEffect(() => {
    if (sheetOpen) return;
    const timer = setTimeout(onDone, answered && !failed ? THANKS_MS : VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [sheetOpen, answered, failed, onDone]);

  return (
    <View
      testID="seen-reaction-bar"
      style={{
        marginHorizontal: 12,
        padding: 10,
        gap: 8,
        borderRadius: 18,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border2,
      }}
    >
      <View
        style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 }}
      >
        {answered && !failed ? <Check size={14} color={colors.right} strokeWidth={2.6} /> : null}
        <Text
          accessibilityLiveRegion="polite"
          numberOfLines={1}
          style={{
            flexShrink: 1,
            fontSize: 13,
            fontFamily: fonts.bodySemi,
            color: failed ? colors.left : colors.textMuted,
          }}
        >
          {failed
            ? t('taste.saveFailed', "Couldn't save your rating. Please try again.")
            : answered
              ? t('taste.gotIt', 'Got it')
              : t('taste.howWasTitle', 'How was {{title}}?', { title: target.title })}
        </Text>
      </View>
      <ReactionChips
        compact
        reaction={choice}
        rating={rating}
        onSelect={(next) => {
          setChoice(next);
          setRating(null);
          setOpinion.mutate({ titleId: target.titleId, opinion: { reaction: next } });
        }}
        onRate={() => setSheetOpen(true)}
      />
      <RatingSheet
        visible={sheetOpen}
        title={target.title}
        initial={rating}
        crowdRating={target.crowdRating}
        onClose={() => setSheetOpen(false)}
        onSave={(next) => {
          setSheetOpen(false);
          setRating(next);
          setChoice(null);
          setOpinion.mutate({ titleId: target.titleId, opinion: { rating: next } });
        }}
      />
    </View>
  );
}
