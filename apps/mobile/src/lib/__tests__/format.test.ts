import i18n from 'i18next';

import { formatDate, formatNumber } from '../format';

describe('format helpers', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  beforeAll(async () => {
    if (!i18n.isInitialized)
      await i18n.init({
        lng: 'en',
        resources: { en: { translation: {} }, de: { translation: {} } },
      });
    else await i18n.changeLanguage('en');
  });

  it('formats numbers with the current language', async () => {
    await i18n.changeLanguage('en');
    expect(formatNumber(1234567.5)).toBe(new Intl.NumberFormat('en').format(1234567.5));
    await i18n.changeLanguage('de');
    expect(formatNumber(1234567.5)).toBe(new Intl.NumberFormat('de').format(1234567.5));
  });

  it('formats dates with the current language', async () => {
    const d = new Date(Date.UTC(2024, 2, 5, 12));
    const opts: Intl.DateTimeFormatOptions = {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    };
    await i18n.changeLanguage('en');
    expect(formatDate(d, opts)).toBe(new Intl.DateTimeFormat('en', opts).format(d));
    await i18n.changeLanguage('de');
    expect(formatDate(d, opts)).toBe(new Intl.DateTimeFormat('de', opts).format(d));
  });

  it('returns an empty string for invalid input', () => {
    expect(formatNumber(Number.NaN)).toBe('');
    expect(formatDate('not a date')).toBe('');
  });

  it('accepts an explicit locale override', () => {
    expect(formatNumber(1000, undefined, 'de')).toBe(new Intl.NumberFormat('de').format(1000));
  });
});
