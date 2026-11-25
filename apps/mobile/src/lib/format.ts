import i18n from 'i18next';

// Aktif i18n diline göre Intl tabanlı biçimlendirme yardımcıları.

function currentLocale(): string {
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  return lang.replace('_', '-');
}

function safeLocale(locale: string): string {
  try {
    return Intl.NumberFormat.supportedLocalesOf([locale])[0] ?? 'en';
  } catch {
    return 'en';
  }
}

export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  locale: string = currentLocale(),
): string {
  if (!Number.isFinite(value)) return '';
  return new Intl.NumberFormat(safeLocale(locale), options).format(value);
}

export function formatDate(
  value: Date | string | number,
  options: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' },
  locale: string = currentLocale(),
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(safeLocale(locale), options).format(date);
}
