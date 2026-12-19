import * as Clipboard from 'expo-clipboard';
import { Platform, Share } from 'react-native';

import type { Title } from '@flixy/shared';

/**
 * Central share plumbing. Every share surface (title detail, trailers feed,
 * watchlist) goes through here so links and copy stay consistent:
 *
 * - The primary link is Flixy's own web title page (opens the PWA), not a
 *   third-party TMDB/YouTube page — shares should market Flixy.
 * - The trailer stays available as a secondary link inside the message.
 * - Android ignores `Share.share({ url })`, so the message always embeds the
 *   links; iOS additionally gets the url for rich previews.
 */

// Özel alan adına geçildiğinde paylaşılan linkler kırılmasın diye env'den okunur.
// Expo yalnızca literal `process.env.EXPO_PUBLIC_*` erişimini inline eder.
const DEFAULT_WEB_APP_ORIGIN = 'https://flixy-web.vercel.app';
export const WEB_APP_ORIGIN = (
  process.env.EXPO_PUBLIC_WEB_APP_ORIGIN?.trim() || DEFAULT_WEB_APP_ORIGIN
).replace(/\/+$/, '');

export function titleWebUrl(titleId: string): string {
  return `${WEB_APP_ORIGIN}/title/${titleId}`;
}

export function trailerUrl(title: Pick<Title, 'trailerKey'>): string | null {
  return title.trailerKey ? `https://www.youtube.com/watch?v=${title.trailerKey}` : null;
}

export type TitleShareLinks = {
  webUrl: string;
  trailerUrl: string | null;
};

export function titleShareLinks(title: Pick<Title, 'id' | 'trailerKey'>): TitleShareLinks {
  return {
    webUrl: titleWebUrl(title.id),
    trailerUrl: trailerUrl(title),
  };
}

/** Minimal translator shape so this module stays free of react-i18next. */
export type ShareTranslate = (
  key: string,
  fallback: string,
  options?: Record<string, unknown>,
) => string;

const defaultTranslate: ShareTranslate = (_key, fallback, options) =>
  fallback.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(options?.[name] ?? ''));

export function buildShareMessage(
  displayTitle: string,
  year: string | number | null | undefined,
  links: TitleShareLinks,
  translate: ShareTranslate = defaultTranslate,
): string {
  const titleWithYear = `${displayTitle}${year ? ` (${year})` : ''}`;
  const lines = [
    translate('share.message', 'Flixy pick: {{title}}', { title: titleWithYear }),
    links.webUrl,
    links.trailerUrl
      ? `${translate('share.watchTrailer', 'Watch trailer')}: ${links.trailerUrl}`
      : null,
  ];
  return lines.filter(Boolean).join('\n');
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await Clipboard.setStringAsync(text);
    return true;
  } catch {
    return false;
  }
}

export type ShareOutcome = 'shared' | 'copied' | 'dismissed' | 'failed';

/**
 * Open the native share sheet. On web, RN's Share maps to `navigator.share`,
 * which is missing on desktop browsers — fall back to copying the message so
 * the button always does something useful.
 */
export async function shareTitleMessage(input: {
  title: string;
  message: string;
  url: string;
}): Promise<ShareOutcome> {
  if (Platform.OS === 'web') {
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    if (nav && 'share' in nav && typeof nav.share === 'function') {
      try {
        // `message` already embeds the link; passing `url` too made many
        // targets (iMessage, WhatsApp) show it twice.
        await nav.share({ title: input.title, text: input.message });
        return 'shared';
      } catch (error) {
        // AbortError = user closed the OS share sheet; anything else falls
        // through to the clipboard path.
        if ((error as Error | null)?.name === 'AbortError') return 'dismissed';
      }
    }
    return (await copyText(input.message)) ? 'copied' : 'failed';
  }

  try {
    const result = await Share.share({
      title: input.title,
      message: input.message,
      // iOS-only; Android reads the message.
      url: input.url,
    });
    // Sheet kapatıldıysa (iOS) 'shared' dönmeyelim.
    return result.action === Share.dismissedAction ? 'dismissed' : 'shared';
  } catch {
    return 'dismissed';
  }
}
