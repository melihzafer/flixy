import * as Localization from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import { setTmdbLanguage } from '../lib/tmdb';

import en from './locales/en.json';

type Bundle = Record<string, unknown>;

// I18N-29 / LITE-08: yalnizca en (fallback) ve aktif dil acilista parse edilir.
// Diger diller dil degisince tembel yuklenir. Statik require haritasi Metro ve
// web build'de calisir (dynamic import / import.meta gerektirmez); Metro bir
// modulun fabrikasini require cagrilana kadar calistirmaz.
const LOADERS: Record<string, () => Bundle> = {
  tr: () => require('./locales/tr.json') as Bundle,
  bg: () => require('./locales/bg.json') as Bundle,
  de: () => require('./locales/de.json') as Bundle,
  es: () => require('./locales/es.json') as Bundle,
  fr: () => require('./locales/fr.json') as Bundle,
  'pt-BR': () => require('./locales/pt-BR.json') as Bundle,
};

/** Bir dilin paketini senkron yukler; bilinmeyen dil (or. 'pt', 'en-US') icin bos paket. */
export function loadLocaleBundle(lng: string): Bundle {
  if (lng === 'en') return en as Bundle;
  const load = LOADERS[lng];
  return load ? load() : {};
}

// i18next backend: changeLanguage, paket store'a girmeden cozulmez; bu yuzden
// ekran yeni dille ilk renderda dogru metni gosterir (ingilizce flash'i yok).
const lazyBackend = {
  type: 'backend' as const,
  init() {},
  read(lng: string, _ns: string, cb: (err: Error | null, data?: Bundle | false) => void) {
    try {
      cb(null, loadLocaleBundle(lng));
    } catch (e) {
      cb(e instanceof Error ? e : new Error(String(e)), false);
    }
  },
};

// Languages users can actually pick today. Translations for the rest are
// incomplete, so they are hidden from the selectors and excluded from
// auto-detection until they are finished.
export const ENABLED_LANGUAGES = ['en', 'tr'] as const;
export type EnabledLanguage = (typeof ENABLED_LANGUAGES)[number];

const ENABLED_LANG_SET = new Set<string>(ENABLED_LANGUAGES);

export function isLanguageEnabled(code: string): boolean {
  return ENABLED_LANG_SET.has(code);
}

function detectInitialLanguage(): string {
  const locales = Localization.getLocales() ?? [];
  for (const loc of locales) {
    const tag = loc.languageTag?.replace('_', '-');
    if (tag && ENABLED_LANG_SET.has(tag)) return tag;
    const code = loc.languageCode;
    if (code && ENABLED_LANG_SET.has(code)) return code;
  }
  return 'en';
}

const initialLanguage = detectInitialLanguage();

// Acilis dili senkron yuklenir (ilk render'da dil flash'i olmasin).
const resources: Record<string, { translation: Bundle }> = {
  en: { translation: en as Bundle },
};
if (initialLanguage !== 'en') {
  resources[initialLanguage] = { translation: loadLocaleBundle(initialLanguage) };
}

void i18n
  .use(lazyBackend)
  .use(initReactI18next)
  .init({
    resources,
    partialBundledLanguages: true,
    lng: initialLanguage,
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    compatibilityJSON: 'v3',
  });

// Keep TMDB content (titles, overviews for both movies and series) localized to
// the active app language, and re-localize whenever the user switches it.
setTmdbLanguage(initialLanguage);
i18n.on('languageChanged', (lng) => setTmdbLanguage(lng));

export default i18n;
