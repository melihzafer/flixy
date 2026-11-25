import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, Clapperboard, Link2, Share2, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { TitleDisplay } from '../features/catalogue/display';
import { buildShareMessage, copyText, shareTitleMessage } from '../lib/share';
import { colors, fonts, radii, spacing } from '../theme/tokens';
import { Text } from './Text';
import { WebModal } from './WebModal';

type ShareCardModalProps = {
  visible: boolean;
  onClose: () => void;
  display: TitleDisplay | null;
  /** Primary link — the Flixy web page for this title. */
  shareUrl: string | null;
  /** Optional secondary YouTube trailer link, appended to the message. */
  trailerUrl?: string | null;
  onShared?: () => void;
};

export function ShareCardModal({
  visible,
  onClose,
  display,
  shareUrl,
  trailerUrl = null,
  onShared,
}: ShareCardModalProps) {
  const { t } = useTranslation();
  const [shared, setShared] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCopiedTimer = useCallback(() => {
    if (copiedTimer.current) {
      clearTimeout(copiedTimer.current);
      copiedTimer.current = null;
    }
  }, []);

  // "Copied!" 2 sn sonra geri döner; modal kapanınca/unmount olunca timer temizlenir.
  const flashCopied = useCallback(() => {
    clearCopiedTimer();
    setCopied(true);
    copiedTimer.current = setTimeout(() => {
      copiedTimer.current = null;
      setCopied(false);
    }, 2000);
  }, [clearCopiedTimer]);

  useEffect(() => {
    if (!visible) {
      clearCopiedTimer();
      setShared(false);
      setCopied(false);
      setError(null);
    }
  }, [visible, clearCopiedTimer]);

  useEffect(() => clearCopiedTimer, [clearCopiedTimer]);

  if (!display) return null;

  const message = buildShareMessage(
    display.title,
    display.year,
    { webUrl: shareUrl ?? '', trailerUrl },
    (key, fallback, options) => t(key, { defaultValue: fallback, ...options }) as string,
  );

  const handleShare = async () => {
    setError(null);
    const outcome = await shareTitleMessage({
      title: t('share.subject', { defaultValue: 'Flixy: {{title}}', title: display.title }),
      message,
      url: shareUrl ?? '',
    });
    if (outcome === 'shared') {
      setShared(true);
      onShared?.();
    } else if (outcome === 'copied') {
      // Desktop web without navigator.share: the message went to the
      // clipboard instead — surface that on the copy row.
      flashCopied();
      onShared?.();
    } else if (outcome === 'failed') {
      setError(t('share.failed', 'Could not share. Please try again.'));
    }
    // 'dismissed': kullanıcı kendi kapattı, hata göstermeye gerek yok.
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    setError(null);
    const ok = await copyText(shareUrl);
    if (ok) {
      flashCopied();
      onShared?.();
    } else setError(t('share.copyFailed', 'Could not copy the link.'));
  };

  const sharedLabel = shared ? t('share.shared', 'Shared!') : t('share.viaApps', 'Share via apps');

  return (
    <WebModal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { paddingBottom: spacing[5] + insets.bottom }]}
          onPress={(e) => e.stopPropagation()}
          accessibilityViewIsModal
        >
          {/* Close handle */}
          <View style={styles.handleBar} />

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('share.close', 'Close share card')}
            hitSlop={6}
            onPress={onClose}
            style={styles.closeButton}
          >
            <X size={18} color={colors.textMuted} strokeWidth={2.2} />
          </Pressable>

          {/* Share card preview */}
          <Text style={styles.previewLabel}>{t('share.preview', 'Preview')}</Text>
          <View style={styles.card}>
            {display.posterUrl ? (
              <Image
                source={{ uri: display.posterUrl }}
                style={styles.poster}
                contentFit="cover"
                transition={150}
              />
            ) : (
              <LinearGradient
                colors={display.gradient as unknown as readonly [string, string, string, string]}
                style={styles.posterFallback}
              >
                <Text style={styles.posterFallbackText}>
                  {display.title.charAt(0).toUpperCase()}
                </Text>
              </LinearGradient>
            )}
            <LinearGradient
              colors={['transparent', 'rgba(10,10,11,0.95)']}
              style={styles.posterOverlay}
            />

            <View style={styles.cardContent}>
              <Text style={styles.flixyBadge}>FLIXY</Text>
              <Text style={styles.cardTitle} numberOfLines={2}>
                {display.title}
              </Text>
              <View style={styles.metaRow}>
                {display.year ? <Text style={styles.metaText}>{display.year}</Text> : null}
                {display.rating ? (
                  <>
                    {display.year ? <Text style={styles.metaDot}>·</Text> : null}
                    <Text style={styles.metaText}>{display.rating}</Text>
                  </>
                ) : null}
                {display.runtime ? (
                  <>
                    <Text style={styles.metaDot}>·</Text>
                    <Text style={styles.metaText}>{display.runtime}</Text>
                  </>
                ) : null}
                {display.score ? (
                  <>
                    <Text style={styles.metaDot}>·</Text>
                    <Text style={styles.metaText}>★ {display.score.toFixed(1)}</Text>
                  </>
                ) : null}
              </View>
              {display.hook ? (
                <Text style={styles.cardHook} numberOfLines={2}>
                  {display.hook}
                </Text>
              ) : null}
            </View>
          </View>

          {/* Link preview */}
          {shareUrl ? (
            <View style={styles.linkBox}>
              <Link2 size={14} color={colors.textMuted} strokeWidth={2} />
              <Text style={styles.linkText} numberOfLines={1}>
                {shareUrl.replace(/^https?:\/\//, '')}
              </Text>
            </View>
          ) : null}
          {trailerUrl ? (
            <View style={styles.linkBox}>
              <Clapperboard size={14} color={colors.textMuted} strokeWidth={2} />
              <Text style={styles.linkText} numberOfLines={1}>
                {t('share.watchTrailer', 'Watch trailer')} ·{' '}
                {trailerUrl.replace(/^https?:\/\//, '')}
              </Text>
            </View>
          ) : null}

          {/* Actions */}
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={sharedLabel}
              accessibilityLiveRegion="polite"
              onPress={handleShare}
              style={({ pressed }) => [styles.primaryAction, pressed && styles.actionPressed]}
            >
              <Share2 size={18} color={colors.onAccent} strokeWidth={2.3} />
              <Text style={styles.primaryActionText}>{sharedLabel}</Text>
            </Pressable>

            {shareUrl ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  copied ? t('share.copied', 'Copied!') : t('share.copyLink', 'Copy link')
                }
                accessibilityLiveRegion="polite"
                onPress={handleCopyLink}
                style={({ pressed }) => [styles.secondaryAction, pressed && styles.actionPressed]}
              >
                {copied ? (
                  <Check size={16} color={colors.accent} strokeWidth={2.5} />
                ) : (
                  <Link2 size={16} color={colors.text} strokeWidth={2.2} />
                )}
                <Text style={styles.secondaryActionText}>
                  {copied ? t('share.copied', 'Copied!') : t('share.copyLink', 'Copy link')}
                </Text>
              </Pressable>
            ) : null}
          </View>

          {error ? (
            <Text
              style={styles.errorText}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
            >
              {error}
            </Text>
          ) : null}
        </Pressable>
      </Pressable>
    </WebModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    paddingHorizontal: spacing[5],
    paddingTop: spacing[3],
    gap: spacing[4],
  },
  handleBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(245,245,240,0.2)',
    alignSelf: 'center',
    marginBottom: spacing[1],
  },
  closeButton: {
    position: 'absolute',
    top: spacing[2],
    right: spacing[3],
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(245,245,240,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  card: {
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  poster: {
    width: '100%',
    height: 180,
  },
  posterFallback: {
    width: '100%',
    height: 180,
    alignItems: 'center',
    justifyContent: 'center',
  },
  posterFallbackText: {
    fontFamily: fonts.display,
    fontSize: 56,
    color: colors.text,
  },
  posterOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 100,
  },
  cardContent: {
    padding: spacing[4],
    gap: spacing[2],
    marginTop: -48,
  },
  flixyBadge: {
    color: colors.accent,
    fontFamily: fonts.bodySemi,
    fontSize: 11,
    letterSpacing: 1.4,
  },
  cardTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 27,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
  },
  metaDot: {
    color: colors.textDim,
    fontSize: 10,
  },
  cardHook: {
    color: 'rgba(245,245,240,0.55)',
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
  },
  linkBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderRadius: radii.md,
    backgroundColor: 'rgba(245,245,240,0.04)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  linkText: {
    flex: 1,
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
  },
  previewLabel: {
    color: colors.textDim,
    fontFamily: fonts.bodySemi,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  errorText: {
    color: colors.danger,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    textAlign: 'center',
  },
  actions: {
    gap: spacing[3],
  },
  primaryAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 54,
    borderRadius: radii.md,
    backgroundColor: colors.accent,
  },
  primaryActionText: {
    color: colors.onAccent,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  secondaryAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    borderRadius: radii.md,
    backgroundColor: 'rgba(245,245,240,0.05)',
    borderWidth: 1,
    borderColor: colors.border2,
  },
  secondaryActionText: {
    color: colors.text,
    fontFamily: fonts.bodySemi,
    fontSize: 14,
  },
  actionPressed: {
    opacity: 0.82,
  },
});
