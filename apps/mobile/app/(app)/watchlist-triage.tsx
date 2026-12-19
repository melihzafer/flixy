import { useRouter } from 'expo-router';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bookmark,
  Check,
  ChevronLeft,
  Star,
  Trash2,
} from 'lucide-react-native';
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { SwipeDirection, Title } from '@flixy/shared';

import { Screen } from '../../src/components/Screen';
import { Text } from '../../src/components/Text';
import { UndoSnackbar, useSnackbarQueue } from '../../src/components/UndoSnackbar';
import { SwipeCard } from '../../src/features/swipe/SwipeCard';
import { TitleOpinion } from '../../src/features/taste/TitleOpinion';
import {
  useMarkWatched,
  useRemoveFromWatchlist,
  useRestoreToWatchlist,
  useSetPriority,
  useWatchlist,
} from '../../src/features/watchlist/hooks';
import { colors, fonts } from '../../src/theme/tokens';

const MAX_CARD_WIDTH = 540;

export default function WatchlistTriageScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  // Tabletlerde / web masaustunde kart asiri genislemesin (planner ile ayni tavan).
  const cardWidth = Math.min(width - 36, MAX_CARD_WIDTH);
  const isCompactWidth = width < 380;
  // Header + ilerleme + legend + aksiyon butonlari icin yer birak; kisa ekranlarda kart kuculur.
  const reservedHeight = insets.top + insets.bottom + 300;
  const cardHeight = Math.max(
    220,
    Math.min(height * (isCompactWidth ? 0.54 : 0.58), MAX_CARD_WIDTH, height - reservedHeight),
  );

  const { entries, isLoading, isError, refetch } = useWatchlist('all');
  const markWatched = useMarkWatched();
  const [watchedId, setWatchedId] = useState<string | null>(null);
  const removeFromWatchlist = useRemoveFromWatchlist();
  const restoreToWatchlist = useRestoreToWatchlist();
  const setPriority = useSetPriority();

  // Active backlog consists of watchlist items that are NOT watched yet
  const triageCandidates = useMemo(() => {
    if (!entries) return [];
    return entries.filter((e): e is typeof e & { title: Title } => !!e.title && !e.item.watchedAt);
  }, [entries]);

  const [swipedIds, setSwipedIds] = useState<string[]>([]);
  const swipedSet = useMemo(() => new Set(swipedIds), [swipedIds]);

  const remaining = useMemo(
    () => triageCandidates.filter((entry) => !swipedSet.has(entry.title.id)),
    [triageCandidates, swipedSet],
  );

  const visible = useMemo(() => remaining.slice(0, 3), [remaining]);

  // Ilerleme: siralanan / toplam (geri alinan kart tekrar kuyruga girer).
  const totalCount = triageCandidates.length;
  const doneCount = Math.max(0, totalCount - remaining.length);
  const progress = totalCount > 0 ? doneCount / totalCount : 0;
  // Hizli cift dokunus / swipe + buton cakismasini engelle.
  const busyRef = useRef(false);

  // Bir yazma basarisiz olursa karti yeniden mount etmek icin (kart disari kaymis olur).
  const [resetNonce, setResetNonce] = useState(0);
  // Undo yalnizca basarili silme sonrasi gosterilir; paylasilan snackbar kuyrugu kullanilir.
  const snackbar = useSnackbarQueue({ undoMs: 5000 });
  const pushSnackbar = snackbar.push;

  const handleUndo = useCallback(
    async (pending: { id: string; titleId: string }) => {
      try {
        await restoreToWatchlist.mutateAsync(pending);
        // Karti tekrar triage kuyruguna al.
        setSwipedIds((prev) => prev.filter((x) => x !== pending.titleId));
      } catch (_e) {
        pushSnackbar({
          kind: 'notice',
          message: t('watchlist.triage.undoFailed', "Couldn't restore that title."),
        });
      }
    },
    [restoreToWatchlist, pushSnackbar, t],
  );

  const handleCommit = useCallback(
    async (dir: SwipeDirection) => {
      const activeEntry = remaining[0];
      if (!activeEntry || busyRef.current) return;
      busyRef.current = true;

      const titleId = activeEntry.title.id;
      const id = activeEntry.item.id;

      // Swipe Direction mapping:
      // - Right: High Priority (top)
      // - Left: Keep (no-op: oncelik degismez, kart sadece siradan cikar)
      // - Down: Marked Watched
      // - Up: Remove
      try {
        if (dir === 'right') {
          await setPriority.mutateAsync({ id, titleId, priority: 'top' });
        } else if (dir === 'down') {
          await markWatched.mutateAsync({ id, titleId });
        } else if (dir === 'up') {
          await removeFromWatchlist.mutateAsync({ id, titleId });
        }
      } catch (_e) {
        // Yazma basarisiz: karti gizleme, geri getir ve kullaniciya bildir.
        setResetNonce((n) => n + 1);
        pushSnackbar({
          kind: 'notice',
          message: t('watchlist.triage.actionFailed', "Couldn't save that. Please try again."),
        });
        busyRef.current = false;
        return;
      }

      busyRef.current = false;
      setSwipedIds((prev) => [...prev, titleId]);
      setWatchedId(dir === 'down' ? titleId : null);
      if (dir === 'up') {
        pushSnackbar({
          kind: 'undo',
          message: t('watchlist.triage.removedToast', 'Removed from watchlist'),
          action: {
            label: t('watchlist.triage.undo', 'Undo'),
            run: () => void handleUndo({ id, titleId }),
          },
        });
      }
    },
    [remaining, setPriority, markWatched, removeFromWatchlist, pushSnackbar, handleUndo, t],
  );

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(app)/(tabs)/watchlist');
    }
  };

  if (isLoading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.bg,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
        }}
      >
        <Text tone="muted">{t('common.loading', 'Loading…')}</Text>
        <Text tone="dim" style={{ fontSize: 12 }}>
          {t('watchlist.triageLoading', 'Loading backlog items…')}
        </Text>
      </View>
    );
  }

  if (isError) {
    return (
      <Screen scroll={false}>
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            gap: 12,
          }}
        >
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 24,
              color: colors.text,
              textAlign: 'center',
            }}
          >
            {t('watchlist.errorTitle', "Couldn't load watchlist")}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => refetch()}
            style={{
              paddingHorizontal: 20,
              minHeight: 44,
              minWidth: 44,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.accent,
              borderRadius: 12,
            }}
          >
            <Text style={{ color: colors.onAccent, fontFamily: fonts.bodyBold }}>
              {t('common.retry', 'Retry')}
            </Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const watchedEntry = entries.find((entry) => entry.item.titleId === watchedId);
  return (
    <Screen scroll={false}>
      {/* Header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 20,
          paddingTop: Math.max(12, insets.top),
          paddingBottom: 10,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.back', 'Back')}
          hitSlop={12}
          onPress={goBack}
          style={({ pressed }) => ({
            minHeight: 44,
            minWidth: 44,
            flexDirection: 'row',
            alignItems: 'center',
            opacity: pressed ? 0.7 : 1,
            gap: 4,
          })}
        >
          <ChevronLeft size={22} color={colors.text} strokeWidth={2.4} />
          <Text style={{ fontFamily: fonts.bodySemi, color: colors.textMuted, fontSize: 13 }}>
            {t('common.back', 'Back')}
          </Text>
        </Pressable>

        <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.text }}>
          {t('watchlist.triage.title', 'Triage Backlog')}
        </Text>

        <View
          style={{
            backgroundColor: 'rgba(255,255,255,0.06)',
            paddingHorizontal: 10,
            paddingVertical: 4,
            borderRadius: 12,
          }}
        >
          <Text
            style={{ fontSize: 11, color: 'rgba(245,245,240,0.4)', fontFamily: fonts.bodySemi }}
          >
            {t('watchlist.triage.left', '{{count}} left', { count: remaining.length })}
          </Text>
        </View>
      </View>

      {/* Ilerleme cubugu */}
      {totalCount > 0 && (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={t('watchlist.triage.progress', '{{done}} of {{total}} sorted', {
            done: doneCount,
            total: totalCount,
          })}
          accessibilityValue={{ min: 0, max: totalCount, now: doneCount }}
          style={{
            marginHorizontal: 20,
            height: 4,
            borderRadius: 2,
            backgroundColor: 'rgba(255,255,255,0.08)',
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              width: `${Math.round(progress * 100)}%`,
              height: '100%',
              backgroundColor: colors.accent,
            }}
          />
        </View>
      )}

      {/* Swipe yonleri: ikon + etiket (en az 11px) */}
      {remaining.length > 0 && (
        <View
          style={{
            marginHorizontal: 18,
            marginTop: 10,
            padding: 8,
            borderRadius: 12,
            backgroundColor: 'rgba(255,255,255,0.02)',
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.05)',
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-around',
            gap: 6,
          }}
        >
          <LegendChip
            icon={<ArrowRight size={13} color={colors.right} strokeWidth={2.4} />}
            label={t('watchlist.triage.legend.priority', 'Priority')}
            color={colors.right}
          />
          <LegendChip
            icon={<ArrowLeft size={13} color={colors.textMuted} strokeWidth={2.4} />}
            label={t('watchlist.triage.legend.keep', 'Keep')}
            color={colors.textMuted}
          />
          <LegendChip
            icon={<ArrowDown size={13} color={colors.down} strokeWidth={2.4} />}
            label={t('watchlist.triage.legend.watched', 'Watched')}
            color={colors.down}
          />
          <LegendChip
            icon={<ArrowUp size={13} color={colors.left} strokeWidth={2.4} />}
            label={t('watchlist.triage.legend.remove', 'Remove')}
            color={colors.left}
          />
        </View>
      )}

      {/* Card stack container */}
      <View
        style={{
          flex: 1,
          position: 'relative',
          width: '100%',
          maxWidth: MAX_CARD_WIDTH + 36,
          alignSelf: 'center',
          marginTop: 12,
          marginBottom: remaining.length > 0 ? 8 : 20,
        }}
      >
        {visible.length > 0 ? (
          visible
            .slice()
            .reverse()
            .map((entry, idx) => {
              const indexInStack = visible.length - 1 - idx;
              const isTop = indexInStack === 0;
              const depth = indexInStack;
              const scale = 1 - depth * 0.04;
              const translateY = depth * 10;

              return (
                <View
                  key={`${entry.title.id}-${resetNonce}`}
                  style={{
                    position: 'absolute',
                    left: 18,
                    right: 18,
                    top: 0,
                    bottom: 0,
                    transform: [{ scale }, { translateY }],
                    zIndex: 10 - depth,
                    pointerEvents: isTop ? 'auto' : 'none',
                  }}
                >
                  <SwipeCard
                    title={entry.title}
                    cardWidth={cardWidth}
                    cardHeight={cardHeight}
                    onCommit={handleCommit}
                    onTap={() =>
                      router.push({ pathname: '/(app)/title/[id]', params: { id: entry.title.id } })
                    }
                    disabled={!isTop}
                    zIndex={10 - depth}
                    allowUp
                    overlayLabels={{
                      right: t('watchlist.triage.overlay.priority', 'Priority'),
                      left: t('watchlist.triage.overlay.keep', 'Keep'),
                      down: t('watchlist.triage.overlay.watched', 'Watched'),
                      up: t('watchlist.triage.overlay.removed', 'Removed'),
                    }}
                  />
                </View>
              );
            })
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
            <View
              style={{
                width: 60,
                height: 60,
                borderRadius: 30,
                backgroundColor: 'rgba(61,214,140,0.1)',
                borderWidth: 1,
                borderColor: 'rgba(61,214,140,0.2)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Check size={28} color={colors.right} strokeWidth={2.4} />
            </View>
            <View style={{ gap: 6, alignItems: 'center' }}>
              <Text
                style={{
                  fontFamily: fonts.display,
                  fontSize: 22,
                  color: colors.text,
                  textAlign: 'center',
                }}
              >
                {t('watchlist.triage.clearTitle', 'Backlog Clear!')}
              </Text>
              <Text
                style={{
                  color: colors.textMuted,
                  fontSize: 13,
                  textAlign: 'center',
                  paddingHorizontal: 24,
                  lineHeight: 18,
                }}
              >
                {t(
                  'watchlist.triage.clearBody',
                  'All saved items have been triaged. Your watchlist is clean and action-ready.',
                )}
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={goBack}
              style={({ pressed }) => ({
                height: 46,
                paddingHorizontal: 24,
                backgroundColor: colors.accent,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: pressed ? 0.9 : 1,
                marginTop: 10,
              })}
            >
              <Text style={{ fontFamily: fonts.bodyBold, color: colors.onAccent, fontSize: 14 }}>
                {t('watchlist.triage.backToWatchlist', 'Back to Watchlist')}
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      {watchedEntry?.title ? (
        <TitleOpinion
          key={watchedEntry.item.titleId}
          titleId={watchedEntry.item.titleId}
          title={watchedEntry.title.title}
          reaction={watchedEntry.item.reaction}
          rating={watchedEntry.item.rating}
          crowdRating={watchedEntry.title.imdbRating}
        />
      ) : null}

      {/* Gesture olmayan alternatif: ayni 4 aksiyon buton olarak */}
      {remaining.length > 0 && (
        <View
          style={{
            flexDirection: 'row',
            gap: 8,
            width: '100%',
            maxWidth: MAX_CARD_WIDTH + 36,
            alignSelf: 'center',
            paddingHorizontal: 18,
            paddingBottom: 12,
          }}
        >
          <ActionButton
            label={t('watchlist.triage.legend.priority', 'Priority')}
            icon={<Star size={18} color={colors.right} strokeWidth={2.2} />}
            color={colors.right}
            onPress={() => handleCommit('right')}
          />
          <ActionButton
            label={t('watchlist.triage.legend.keep', 'Keep')}
            icon={<Bookmark size={18} color={colors.textMuted} strokeWidth={2.2} />}
            color={colors.textMuted}
            onPress={() => handleCommit('left')}
          />
          <ActionButton
            label={t('watchlist.triage.legend.watched', 'Watched')}
            icon={<Check size={18} color={colors.down} strokeWidth={2.4} />}
            color={colors.down}
            onPress={() => handleCommit('down')}
          />
          <ActionButton
            label={t('watchlist.triage.legend.remove', 'Remove')}
            icon={<Trash2 size={18} color={colors.left} strokeWidth={2.2} />}
            color={colors.left}
            onPress={() => handleCommit('up')}
          />
        </View>
      )}

      <UndoSnackbar items={snackbar.items} onDismiss={snackbar.dismiss} bottomOffset={8} />
    </Screen>
  );
}

function LegendChip({ icon, label, color }: { icon: ReactNode; label: string; color: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {icon}
      <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, color }}>{label}</Text>
    </View>
  );
}

function ActionButton({
  label,
  icon,
  color,
  onPress,
}: { label: string; icon: ReactNode; color: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 56,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface2,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 3,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      {icon}
      <Text style={{ fontSize: 11, fontFamily: fonts.bodySemi, color }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}
