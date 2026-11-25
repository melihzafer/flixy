import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import type { Title } from '@flixy/shared';
import { Text } from '../../../components/Text';
import { WebModal } from '../../../components/WebModal';
import { colors, fonts } from '../../../theme/tokens';
import { posterUrlForWidth } from './posterUrl';

const TICKS = [50, 60, 80, 110, 150, 200, 260, 340, 440, 560, 700];

/** Streaming roulette durumu + zamanlayici (ekran bileseninden ayrildi). */
export function useRoulette() {
  const [visible, setVisible] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [candidate, setCandidate] = useState<Title | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  // Unmount'ta bekleyen tick kalmasin.
  useEffect(() => clearTimer, [clearTimer]);

  const close = useCallback(() => {
    clearTimer();
    setSpinning(false);
    setVisible(false);
  }, [clearTimer]);

  /** Bos olmayan havuzla donusu baslatir. */
  const spin = useCallback(
    (pool: Title[]) => {
      clearTimer();
      setVisible(true);
      setSpinning(true);
      setCandidate(pool[0] ?? null);

      let i = 0;
      const runTick = () => {
        if (i >= TICKS.length) {
          timer.current = null;
          setSpinning(false);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          return;
        }

        const randomTitle = pool[Math.floor(Math.random() * pool.length)] ?? null;
        if (randomTitle) {
          setCandidate(randomTitle);
        }
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

        timer.current = setTimeout(() => {
          i++;
          runTick();
        }, TICKS[i]);
      };

      runTick();
    },
    [clearTimer],
  );

  return { visible, spinning, candidate, close, spin, clearTimer };
}

export function RouletteModal({
  visible,
  spinning,
  candidate,
  onClose,
  onSpin,
}: {
  visible: boolean;
  spinning: boolean;
  candidate: Title | null;
  onClose: () => void;
  onSpin: () => void;
}) {
  const { t } = useTranslation();
  return (
    <WebModal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.85)',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            width: '100%',
            maxWidth: 340,
            backgroundColor: '#111113',
            borderRadius: 24,
            borderWidth: 1,
            borderColor: colors.accentBorder,
            padding: 24,
            alignItems: 'center',
            position: 'relative',
            gap: 16,
          }}
        >
          {/* Close button: donma sirasinda da iptal edilebilir */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.close', 'Close')}
            onPress={onClose}
            hitSlop={10}
            style={{
              position: 'absolute',
              top: 8,
              right: 8,
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 2,
            }}
          >
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: 'rgba(255,255,255,0.08)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={16} color={colors.text} />
            </View>
          </Pressable>

          <Text
            accessibilityLiveRegion="polite"
            style={{
              fontFamily: fonts.bodyBold,
              fontSize: 12,
              color: colors.accent,
              letterSpacing: 0.5,
              textTransform: 'uppercase',
              paddingHorizontal: 28,
              textAlign: 'center',
            }}
          >
            {spinning
              ? t('watchlist.rouletteSpinning', 'Selecting match…')
              : t('watchlist.rouletteWinner', 'Watch This Tonight!')}
          </Text>

          {candidate ? (
            <View style={{ width: '100%', alignItems: 'center', gap: 12 }}>
              <View
                style={{
                  width: 140,
                  height: 210,
                  borderRadius: 16,
                  overflow: 'hidden',
                  backgroundColor: colors.surface2,
                  borderWidth: 1,
                  borderColor: 'rgba(255,255,255,0.08)',
                }}
              >
                {candidate.posterUrl ? (
                  <Image
                    source={{ uri: posterUrlForWidth(candidate.posterUrl, 342) }}
                    contentFit="cover"
                    transition={150}
                    cachePolicy="memory-disk"
                    recyclingKey={candidate.id}
                    style={{ width: '100%', height: '100%' }}
                  />
                ) : (
                  <View
                    style={{
                      flex: 1,
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 8,
                    }}
                  >
                    <Text style={{ textAlign: 'center', fontSize: 12, color: colors.textMuted }}>
                      {t('watchlist.noPoster', 'No poster')}
                    </Text>
                  </View>
                )}
              </View>

              <View style={{ alignItems: 'center', gap: 4 }}>
                <Text
                  style={{
                    fontFamily: fonts.display,
                    fontSize: 22,
                    color: colors.text,
                    textAlign: 'center',
                  }}
                  numberOfLines={2}
                >
                  {candidate.title}
                </Text>
                <Text style={{ fontSize: 12, color: colors.textMuted }}>
                  {[
                    candidate.releaseYear,
                    candidate.kind === 'movie'
                      ? t('detail.movie', 'Movie')
                      : t('detail.series', 'Series'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            </View>
          ) : null}

          <View style={{ width: '100%', gap: 8, marginTop: 10 }}>
            {!spinning && candidate && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  onClose();
                  router.push({
                    pathname: '/(app)/title/[id]',
                    params: { id: candidate.id },
                  });
                }}
                style={{
                  height: 46,
                  borderRadius: 12,
                  backgroundColor: colors.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontFamily: fonts.bodyBold, color: colors.onAccent, fontSize: 14 }}>
                  {t('watchlist.viewDetails', 'View details')}
                </Text>
              </Pressable>
            )}

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: spinning }}
              disabled={spinning}
              onPress={onSpin}
              style={{
                height: 46,
                borderRadius: 12,
                backgroundColor: 'rgba(255,255,255,0.05)',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: spinning ? 0.5 : 1,
              }}
            >
              <Text style={{ fontFamily: fonts.bodySemi, color: colors.text, fontSize: 13 }}>
                {spinning
                  ? t('watchlist.spinning', 'Spinning…')
                  : t('watchlist.spinAgain', 'Spin Again')}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </WebModal>
  );
}
