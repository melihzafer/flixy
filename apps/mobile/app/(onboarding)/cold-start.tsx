import { router } from 'expo-router';
import { ArrowRight, Check, CheckCircle2, Heart, X } from 'lucide-react-native';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View, useWindowDimensions } from 'react-native';

import { ONBOARDING } from '@flixy/shared';
import type { SwipeDirection } from '@flixy/shared';

import { ActionButton } from '../../src/components/ActionButton';
import { OnboardingProgress } from '../../src/components/OnboardingProgress';
import { Screen } from '../../src/components/Screen';
import { Text } from '../../src/components/Text';
import { useTitlesQuery } from '../../src/features/catalogue/hooks';
import { useUpdatePreferences } from '../../src/features/onboarding/hooks';
import { SwipeCard } from '../../src/features/swipe/SwipeCard';
import { useRecordSwipe } from '../../src/features/swipe/hooks';
import { track } from '../../src/lib/analytics';
import { logger } from '../../src/lib/logger';
import { colors, fonts } from '../../src/theme/tokens';

// AA kontrast icin muted metin rengi (>= 0.6 alpha).
const MUTED_AA = colors.textMuted;
// Onboarding adimi: region(0) services(1) genres(2) cold-start(3). Bildirim izni
// artik onboarding'de degil, ilk watchlist kaydindan sonra baglam icinde istenir.
const STEP_INDEX = 3;
const STEP_TOTAL = 4;

type PendingSwipe = { titleId: string; direction: SwipeDirection; deckPosition: number };

export default function ColdStartStep() {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const cardWidth = Math.min(width - 32, 688);
  const cardHeight = Math.min(height * 0.5, 460);

  const {
    data: titleResult,
    isLoading,
    isError,
    refetch,
  } = useTitlesQuery({
    limit: ONBOARDING.COLD_START_CARDS,
  });
  const update = useUpdatePreferences();
  const recordSwipe = useRecordSwipe();

  const [position, setPosition] = useState(0);
  const [completed, setCompleted] = useState(false);
  // Kaydedilemeyen swipe'lar bitirirken tekrar denenir.
  const failedSwipes = useRef<PendingSwipe[]>([]);
  const finishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const committing = useRef(false);
  const positionRef = useRef(0);
  const unmounted = useRef(false);

  useEffect(
    () => () => {
      unmounted.current = true;
      if (finishTimer.current) clearTimeout(finishTimer.current);
    },
    [],
  );

  const deck = useMemo(
    () => titleResult?.titles?.slice(0, ONBOARDING.COLD_START_CARDS) ?? [],
    [titleResult],
  );
  const visible = useMemo(() => deck.slice(position, position + 2), [deck, position]);
  const total = deck.length;

  const onFinish = useCallback(() => {
    // Basarisiz swipe'lari tekrar dene (sessizce; hata loglanir).
    const pending = failedSwipes.current;
    failedSwipes.current = [];
    for (const swipe of pending) {
      recordSwipe.mutateAsync(swipe).catch((error: unknown) => {
        logger.warn('cold-start swipe retry failed', {
          message: error instanceof Error ? error.message : String(error),
        });
      });
    }
    const now = new Date().toISOString();
    update.mutate(
      { cold_start_completed_at: now, onboarding_completed_at: now },
      {
        onSuccess: () => router.replace('/(app)'),
        // Hata olursa kullanici "Continue" ile tekrar deneyebilsin.
        onError: () => setCompleted(true),
      },
    );
  }, [recordSwipe, update]);

  const writeSwipe = useCallback(
    async (titleId: string, direction: SwipeDirection, deckPosition: number) => {
      try {
        await recordSwipe.mutateAsync({ titleId, direction, deckPosition });
      } catch (error) {
        failedSwipes.current.push({ titleId, direction, deckPosition });
        logger.warn('cold-start swipe record failed', {
          message: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [recordSwipe],
  );

  const handleCommit = useCallback(
    async (direction: SwipeDirection) => {
      // Ref ile senkron kilit: hizli ardisik dokunuslar ayni kartı iki kez saymasin.
      const current = positionRef.current;
      if (committing.current || current >= total) return;
      committing.current = true;
      const title = deck[current];
      positionRef.current = current + 1;
      setPosition(current + 1);
      committing.current = false;
      if (current + 1 >= total) {
        // "Taste captured" ekranini atla: son swipe'tan sonra dogrudan devam et.
        // Bekleyen kayitlar bitince devam edilir ki basarisizlar tekrar denenebilsin.
        const pendingWrite = title ? writeSwipe(title.id, direction, current) : Promise.resolve();
        void pendingWrite.then(() => {
          if (unmounted.current) return;
          finishTimer.current = setTimeout(onFinish, 150);
        });
        return;
      }
      if (title) void writeSwipe(title.id, direction, current);
    },
    [deck, total, onFinish, writeSwipe],
  );

  const onSkip = () => {
    track('onboarding_taste_skipped', { swipes_completed: position });
    update.mutate(
      { onboarding_completed_at: new Date().toISOString() },
      { onSuccess: () => router.replace('/(app)'), onError: () => setCompleted(true) },
    );
  };

  if (completed) {
    return (
      <Screen scroll={false}>
        <OnboardingProgress current={STEP_INDEX} total={STEP_TOTAL} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <CheckCircle2 size={48} color={colors.accent} strokeWidth={2.2} />
          <Text style={{ fontFamily: fonts.display, fontSize: 24, color: colors.text }}>
            {t('onboarding.coldStartDone', 'Taste captured')}
          </Text>
        </View>
        <View style={{ paddingHorizontal: 20, paddingBottom: 32 }}>
          <Pressable
            accessibilityRole="button"
            disabled={update.isPending}
            onPress={onFinish}
            style={{
              width: '100%',
              height: 54,
              backgroundColor: colors.accent,
              borderRadius: 14,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              opacity: update.isPending ? 0.7 : 1,
            }}
          >
            <Text style={{ fontFamily: fonts.bodySemi, fontSize: 16, color: colors.onAccent }}>
              {t('common.continue', 'Continue')}
            </Text>
            <ArrowRight size={18} color={colors.onAccent} strokeWidth={2.4} />
          </Pressable>
        </View>
      </Screen>
    );
  }

  if (isLoading) {
    return (
      <Screen scroll={false} style={{ paddingHorizontal: 0 }}>
        <ColdStartShell onSkip={onSkip}>
          <View
            style={{
              flex: 1,
              marginHorizontal: 16,
              borderRadius: 24,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.accentBorder,
              overflow: 'hidden',
            }}
          >
            <View style={{ flex: 1, backgroundColor: colors.surface2 }} />
            <View style={{ padding: 18, gap: 10 }}>
              <View
                style={{
                  width: '40%',
                  height: 10,
                  borderRadius: 5,
                  backgroundColor: colors.surface3,
                }}
              />
              <View
                style={{
                  width: '74%',
                  height: 28,
                  borderRadius: 8,
                  backgroundColor: colors.surface3,
                }}
              />
              <Text tone="muted">
                {t('onboarding.coldStartLoading', 'Preparing your first swipe round…')}
              </Text>
            </View>
          </View>
        </ColdStartShell>
      </Screen>
    );
  }

  if (isError || deck.length === 0) {
    return (
      <Screen scroll={false}>
        <OnboardingProgress current={STEP_INDEX} total={STEP_TOTAL} />
        <View
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 30 }}
        >
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 29,
              lineHeight: 33,
              color: colors.text,
              textAlign: 'center',
            }}
          >
            {t('onboarding.coldStartErrorTitle', 'We could not load the taste round')}
          </Text>
          <Text style={{ color: MUTED_AA, textAlign: 'center', lineHeight: 20 }}>
            {isError
              ? t('onboarding.coldStartErrorBody', 'Check your connection and try again.')
              : t(
                  'onboarding.coldStartEmptyBody',
                  'No titles are available for your picks right now. You can skip this step and keep going.',
                )}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => refetch()}
            style={{
              height: 44,
              paddingHorizontal: 20,
              borderRadius: 12,
              backgroundColor: colors.accent,
              borderWidth: 1,
              borderColor: colors.accentBorder,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontFamily: fonts.bodySemi, color: colors.onAccent }}>
              {t('common.retry', 'Try again')}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('onboarding.coldStartSkipLabel', 'Skip taste round')}
            onPress={onSkip}
            style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' }}
          >
            <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: MUTED_AA }}>
              {t('onboarding.coldStartSkip', 'Skip for now')}
            </Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  return (
    <Screen scroll={false} style={{ paddingHorizontal: 0 }}>
      <ColdStartShell progress={`${Math.min(position, total)}/${total}`} onSkip={onSkip}>
        <View
          style={{
            flex: 1,
            position: 'relative',
            marginHorizontal: 16,
            marginTop: 4,
          }}
        >
          {visible
            .slice()
            .reverse()
            .map((title, idx) => {
              const indexInStack = visible.length - 1 - idx;
              const isTop = indexInStack === 0;
              const depth = indexInStack;
              const scale = 1 - depth * 0.04;
              const translateY = depth * 10;

              return (
                <View
                  key={`${title.id}-${position + indexInStack}`}
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: 0,
                    bottom: 0,
                    transform: [{ scale }, { translateY }],
                    zIndex: 10 - depth,
                    pointerEvents: isTop ? 'auto' : 'none',
                  }}
                >
                  <SwipeCard
                    title={title}
                    cardWidth={cardWidth}
                    cardHeight={cardHeight}
                    onCommit={handleCommit}
                    onTap={() => {}}
                    disabled={!isTop}
                    zIndex={10 - depth}
                  />
                </View>
              );
            })}
        </View>

        <View
          style={{
            paddingTop: 12,
            paddingBottom: 6,
            flexDirection: 'row',
            justifyContent: 'center',
            alignItems: 'flex-start',
            gap: 22,
          }}
        >
          <ActionButton
            onPress={() => void handleCommit('left')}
            testID="cold-start-pass-button"
            label={t('deck.actionPass', 'Pass')}
            accessibilityLabel={t('deck.a11y.pass', 'Pass this title')}
            Icon={X}
            tone="pass"
            showLabel
          />
          <ActionButton
            onPress={() => void handleCommit('down')}
            testID="cold-start-seen-button"
            label={t('deck.actionSeen', 'Seen')}
            accessibilityLabel={t('deck.a11y.seen', 'Mark this title as seen')}
            Icon={Check}
            tone="seen"
            showLabel
          />
          <ActionButton
            onPress={() => void handleCommit('right')}
            testID="cold-start-save-button"
            label={t('deck.actionSave', 'Save')}
            accessibilityLabel={t('deck.a11y.save', 'Save this title')}
            Icon={Heart}
            tone="save"
            showLabel
          />
        </View>
        <Text
          style={{
            fontSize: 12,
            color: MUTED_AA,
            textAlign: 'center',
            paddingHorizontal: 24,
            paddingBottom: 12,
          }}
        >
          {t(
            'onboarding.coldStartHint',
            'Swipe left to pass, right to save, down if you have seen it.',
          )}
        </Text>
      </ColdStartShell>
    </Screen>
  );
}

function ColdStartShell({
  progress,
  children,
  onSkip,
}: {
  progress?: string;
  children: ReactNode;
  onSkip?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <OnboardingProgress current={STEP_INDEX} total={STEP_TOTAL} />
      <View
        style={{
          paddingHorizontal: 20,
          paddingBottom: 12,
          flexDirection: 'row',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
        }}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 27,
              lineHeight: 30,
              color: colors.text,
            }}
          >
            {t('onboarding.coldStartTitle', 'Quick taste')}
          </Text>
          <Text style={{ fontSize: 12, color: MUTED_AA, marginTop: 2 }}>
            {t('onboarding.coldStartHelp', 'Swipe what feels right. No overthinking.')}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          {progress ? <Text style={{ fontSize: 12, color: MUTED_AA }}>{progress}</Text> : null}
          {onSkip ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('onboarding.coldStartSkipLabel', 'Skip taste round')}
              hitSlop={8}
              onPress={onSkip}
              style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' }}
            >
              <Text
                style={{
                  fontFamily: fonts.bodySemi,
                  fontSize: 12,
                  color: MUTED_AA,
                }}
              >
                {t('onboarding.coldStartSkip', 'Skip for now')}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      {children}
    </>
  );
}
