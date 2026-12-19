import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { Text } from '../../../components/Text';
import { WebModal } from '../../../components/WebModal';
import { colors, fonts } from '../../../theme/tokens';
import { toTitleDisplay } from '../../catalogue/display';
import type { ValidEntry } from '../watchlistView';

export type RowAction = 'mark_watched' | 'mark_top' | 'remove' | 'share';

export function RowActionSheet({
  entry,
  onClose,
  onAction,
}: {
  entry: ValidEntry | null;
  onClose: () => void;
  onAction: (action: RowAction, entry: ValidEntry) => void;
}) {
  const { t } = useTranslation();
  const title = useMemo(() => (entry ? toTitleDisplay(entry.title).title : ''), [entry]);
  const watched = !!entry?.item.watchedAt;
  const fire = (action: RowAction) => {
    if (entry) onAction(action, entry);
  };

  return (
    <WebModal visible={!!entry} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('common.dismiss', 'Dismiss')}
        onPress={onClose}
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.6)',
          justifyContent: 'flex-end',
        }}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          accessibilityViewIsModal
          style={{
            backgroundColor: colors.surface,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderWidth: 1,
            borderColor: 'rgba(255,77,28,0.12)',
            paddingHorizontal: 16,
            paddingTop: 10,
            paddingBottom: 34,
            gap: 8,
          }}
        >
          <View
            style={{
              alignSelf: 'center',
              width: 36,
              height: 4,
              borderRadius: 2,
              backgroundColor: 'rgba(255,255,255,0.18)',
              marginBottom: 6,
            }}
          />
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 19,
              color: colors.text,
              textAlign: 'center',
              paddingBottom: 10,
            }}
            numberOfLines={1}
          >
            {title}
          </Text>
          <SheetAction
            label={
              watched
                ? t('watchlist.sheet.markUnwatched', 'Mark unwatched')
                : t('watchlist.sheet.markWatched', 'Mark watched')
            }
            onPress={() => fire('mark_watched')}
          />
          <SheetAction
            label={
              entry?.item.priority === 'top'
                ? t('watchlist.sheet.removeTop', 'Remove top pick')
                : t('watchlist.sheet.markTop', 'Mark as top pick')
            }
            onPress={() => fire('mark_top')}
          />
          <SheetAction label={t('watchlist.sheet.share', 'Share')} onPress={() => fire('share')} />
          <SheetAction
            label={t('watchlist.sheet.remove', 'Remove from watchlist')}
            onPress={() => fire('remove')}
            danger
          />
          {/* Iptal: analytics'e islem olarak sayilmaz, yalnizca kapatir. */}
          <SheetAction label={t('watchlist.sheet.cancel', 'Cancel')} onPress={onClose} subtle />
        </Pressable>
      </Pressable>
    </WebModal>
  );
}

function SheetAction({
  label,
  onPress,
  danger = false,
  subtle = false,
}: {
  label: string;
  onPress: () => void;
  danger?: boolean;
  subtle?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 58,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? 'rgba(255,255,255,0.08)' : 'rgba(245,245,240,0.05)',
        borderWidth: 1,
        borderColor: danger ? 'rgba(224,92,75,0.34)' : colors.border,
      })}
    >
      <Text
        style={{
          fontFamily: fonts.bodySemi,
          fontSize: 16,
          color: danger ? colors.left : subtle ? colors.textMuted : colors.text,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
