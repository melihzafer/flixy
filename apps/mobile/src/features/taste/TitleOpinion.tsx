import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { WatchReaction } from '@flixy/shared';

import { Text } from '../../components/Text';
import { colors, fonts } from '../../theme/tokens';
import { useSetOpinion } from '../watchlist/hooks';
import { RatingSheet } from './RatingSheet';
import { ReactionChips } from './ReactionChips';

/** "How was it?" block for a title the user has watched: chips plus a score. */
export function TitleOpinion({
  titleId,
  title,
  reaction,
  rating,
  crowdRating,
}: {
  titleId: string;
  title: string;
  reaction?: WatchReaction | null | undefined;
  rating?: number | null | undefined;
  crowdRating?: number | null | undefined;
}) {
  const { t } = useTranslation();
  const setOpinion = useSetOpinion();
  const [ratingOpen, setRatingOpen] = useState(false);

  return (
    <View style={{ gap: 8, paddingHorizontal: 14, paddingVertical: 6 }}>
      <Text
        accessibilityLiveRegion="polite"
        style={{
          textAlign: 'center',
          fontSize: 13,
          fontFamily: fonts.bodySemi,
          color: setOpinion.isError ? colors.left : colors.textMuted,
        }}
      >
        {setOpinion.isError
          ? t('taste.saveFailed', "Couldn't save your rating. Please try again.")
          : t('taste.howWasIt', 'How was it?')}
      </Text>
      <ReactionChips
        reaction={reaction}
        rating={rating}
        onSelect={(next) => setOpinion.mutate({ titleId, opinion: { reaction: next } })}
        onRate={() => setRatingOpen(true)}
      />
      <RatingSheet
        visible={ratingOpen}
        title={title}
        initial={rating}
        crowdRating={crowdRating}
        onClose={() => setRatingOpen(false)}
        onSave={(next) => {
          setRatingOpen(false);
          setOpinion.mutate({ titleId, opinion: { rating: next } });
        }}
      />
    </View>
  );
}
