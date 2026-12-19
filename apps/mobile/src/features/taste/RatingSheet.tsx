import { Minus, Plus } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanResponder, Pressable, TextInput, View } from 'react-native';

import { MAX_RATING, MIN_RATING, clampRating } from '@flixy/shared';

import { Button } from '../../components/Button';
import { Text } from '../../components/Text';
import { WebModal } from '../../components/WebModal';
import { colors, fonts } from '../../theme/tokens';
import { thresholdTick } from '../swipe/haptics';

const DEFAULT_RATING = 7;
const SPAN = MAX_RATING - MIN_RATING;

function ratingColor(value: number): string {
  if (value >= 7) return colors.right;
  if (value >= 5) return colors.up;
  return colors.left;
}

/**
 * Score out of 10 in 0.1 steps: drag the bar for speed, +/- for precision,
 * or tap the number to type it.
 */
export function RatingSheet({
  visible,
  title,
  initial,
  crowdRating,
  onSave,
  onClose,
}: {
  visible: boolean;
  title: string;
  initial?: number | null | undefined;
  crowdRating?: number | null | undefined;
  onSave: (rating: number | null) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(initial ?? DEFAULT_RATING);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const widthRef = useRef(0);
  const startXRef = useRef(0);

  // Reset whenever the sheet opens, possibly for a different title.
  // biome-ignore lint/correctness/useExhaustiveDependencies: title marks a new target
  useEffect(() => {
    if (!visible) return;
    setValue(initial ?? DEFAULT_RATING);
    setTyping(false);
  }, [visible, initial, title]);

  const set = (next: number) => {
    const clamped = clampRating(next);
    setValue((current) => {
      if (current !== clamped) thresholdTick();
      return clamped;
    });
  };
  const setRef = useRef(set);
  setRef.current = set;

  const pan = useMemo(() => {
    const fromX = (x: number) => {
      if (widthRef.current > 0) setRef.current(MIN_RATING + (x / widthRef.current) * SPAN);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        startXRef.current = event.nativeEvent.locationX;
        fromX(startXRef.current);
      },
      onPanResponderMove: (_event, gesture) => fromX(startXRef.current + gesture.dx),
    });
  }, []);

  const commitDraft = () => {
    const parsed = Number(draft.replace(',', '.'));
    if (draft.trim() && Number.isFinite(parsed)) set(parsed);
    setTyping(false);
    return draft.trim() && Number.isFinite(parsed) ? clampRating(parsed) : value;
  };

  const color = ratingColor(value);
  const numberStyle = { fontSize: 56, lineHeight: 64, fontFamily: fonts.display, color };

  return (
    <WebModal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('common.dismiss', 'Dismiss')}
        onPress={onClose}
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}
      >
        <Pressable
          onPress={(event) => event.stopPropagation()}
          accessibilityViewIsModal
          style={{
            backgroundColor: colors.surface,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderWidth: 1,
            borderColor: colors.border2,
            padding: 20,
            paddingBottom: 34,
            gap: 14,
          }}
        >
          <Text
            numberOfLines={1}
            style={{ textAlign: 'center', fontFamily: fonts.bodySemi, color: colors.textMuted }}
          >
            {title}
          </Text>

          <View style={{ alignItems: 'center' }}>
            {typing ? (
              <TextInput
                autoFocus
                testID="rating-input"
                accessibilityLabel={t('taste.typeScore', 'Type your score')}
                keyboardType="decimal-pad"
                value={draft}
                onChangeText={setDraft}
                onBlur={commitDraft}
                onSubmitEditing={commitDraft}
                maxLength={4}
                style={[
                  numberStyle,
                  {
                    width: 160,
                    textAlign: 'center',
                    borderWidth: 0,
                    borderBottomWidth: 2,
                    borderColor: color,
                    // Web would otherwise draw its own focus outline across the sheet.
                    outlineStyle: 'none' as never,
                  },
                ]}
              />
            ) : (
              <Pressable
                testID="rating-value"
                accessibilityRole="button"
                accessibilityLabel={t('taste.typeScore', 'Type your score')}
                onPress={() => {
                  setDraft(value.toFixed(1));
                  setTyping(true);
                }}
              >
                <Text style={numberStyle}>{value.toFixed(1)}</Text>
              </Pressable>
            )}
            {crowdRating ? (
              <Text style={{ fontSize: 12, color: colors.textDim }}>
                {t('taste.crowdScore', 'TMDB {{score}}', { score: crowdRating.toFixed(1) })}
              </Text>
            ) : null}
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Step label={t('taste.lower', 'Lower score')} onPress={() => set(value - 0.1)}>
              <Minus size={18} color={colors.text} />
            </Step>
            <View
              {...pan.panHandlers}
              testID="rating-bar"
              accessibilityRole="adjustable"
              accessibilityLabel={t('taste.yourScore', 'Your score')}
              accessibilityValue={{ text: value.toFixed(1) }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onAccessibilityAction={(event) =>
                set(value + (event.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))
              }
              onLayout={(event) => {
                widthRef.current = event.nativeEvent.layout.width;
              }}
              style={{ flex: 1, height: 44, justifyContent: 'center' }}
            >
              {/* pointerEvents none keeps locationX relative to the bar itself. */}
              <View
                pointerEvents="none"
                style={{ height: 12, borderRadius: 6, backgroundColor: colors.surface3 }}
              >
                <View
                  style={{
                    height: 12,
                    borderRadius: 6,
                    width: `${((value - MIN_RATING) / SPAN) * 100}%`,
                    backgroundColor: color,
                  }}
                />
              </View>
            </View>
            <Step label={t('taste.raise', 'Raise score')} onPress={() => set(value + 0.1)}>
              <Plus size={18} color={colors.text} />
            </Step>
          </View>

          <Button
            label={t('taste.saveScore', 'Save score')}
            testID="rating-save"
            onPress={() => onSave(typing ? commitDraft() : value)}
          />
          {initial != null ? (
            <Button
              variant="ghost"
              label={t('taste.clearScore', 'Remove score')}
              testID="rating-clear"
              onPress={() => onSave(null)}
            />
          ) : null}
        </Pressable>
      </Pressable>
    </WebModal>
  );
}

function Step({
  children,
  label,
  onPress,
}: {
  children: React.ReactNode;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.surface2,
      }}
    >
      {children}
    </Pressable>
  );
}
