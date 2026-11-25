import type { TFunction } from 'i18next';

// Tek kaynak: tur / mood etiketleri genres.* i18n anahtarlarindan gelir.
export const GENRE_LABEL_KEY_PREFIX = 'genres';

export function genreLabelKey(id: string): string {
  return `${GENRE_LABEL_KEY_PREFIX}.${normalizeGenreKey(id)}`;
}

// 'Sci-Fi' / 'sci fi' / 'sci_fi' -> 'sci_fi'
export function normalizeGenreKey(id: string): string {
  return id
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

// 'sci_fi' -> 'Sci fi': anahtar eksikse ham snake_case yerine okunabilir yedek.
export function humanizeGenreId(id: string): string {
  const spaced = id.replace(/[_-]+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function genreLabel(t: TFunction, id: string): string {
  return t(genreLabelKey(id), { defaultValue: humanizeGenreId(id) });
}
