import type { Title } from '@flixy/shared';

import type { WatchlistEntry } from './hooks';

/**
 * Watchlist ekraninin saf (React'siz) goruntu modeli: filtre, siralama,
 * bolumleme ve roulette havuzu. Ekran useMemo ile cagirir; testler dogrudan.
 */

export type TypeFilter = 'all' | 'movie' | 'tv';
export type WatchlistSort = 'recent' | 'az' | 'year' | 'rating' | 'mine' | 'mineAsc';
export type ValidEntry = WatchlistEntry & { title: Title };

export type ViewFilters = {
  typeFilter: TypeFilter;
  genreFilter: ReadonlySet<string>;
  serviceFilter: ReadonlySet<string>;
  sort: WatchlistSort;
};

export function sortEntries(entries: ValidEntry[], sort: WatchlistSort): ValidEntry[] {
  const sorted = [...entries];
  switch (sort) {
    case 'az':
      sorted.sort((a, b) => a.title.title.localeCompare(b.title.title));
      break;
    case 'mine':
    case 'mineAsc': {
      // Unrated titles sink to the bottom in both directions.
      const sign = sort === 'mine' ? -1 : 1;
      sorted.sort((a, b) => {
        const left = a.item.rating;
        const right = b.item.rating;
        if (left == null) return right == null ? 0 : 1;
        if (right == null) return -1;
        return (left - right) * sign;
      });
      break;
    }
    case 'year':
      sorted.sort((a, b) => (b.title.releaseYear ?? 0) - (a.title.releaseYear ?? 0));
      break;
    case 'rating':
      sorted.sort(
        (a, b) =>
          (b.title.imdbRating ?? b.title.popularity / 1000) -
          (a.title.imdbRating ?? a.title.popularity / 1000),
      );
      break;
    default:
      sorted.sort(
        (a, b) => new Date(b.item.addedAt).getTime() - new Date(a.item.addedAt).getTime(),
      );
  }
  return sorted;
}

/** Filtre sheet'indeki aktif secim sayisi (tur, tur/genre, servis, siralama). */
export function countActiveFilters(f: ViewFilters): number {
  return (
    (f.typeFilter !== 'all' ? 1 : 0) +
    (f.genreFilter.size > 0 ? 1 : 0) +
    (f.serviceFilter.size > 0 ? 1 : 0) +
    (f.sort !== 'recent' ? 1 : 0)
  );
}

export type WatchlistView = {
  /** Baslik bilgisi cozulmus ve tur filtresinden gecmis kayitlar. */
  typedEntries: ValidEntry[];
  availableGenres: string[];
  availableServices: string[];
  /** Tum filtrelerden gecen kayitlar (roulette havuzu da bunlardan beslenir). */
  validEntries: ValidEntry[];
  top: ValidEntry[];
  norm: ValidEntry[];
  watched: ValidEntry[];
  /** Basligi henuz cozulmemis kayitlar (katalogda yok / yukleniyor). */
  unresolved: WatchlistEntry[];
};

export function buildWatchlistView(entries: WatchlistEntry[], f: ViewFilters): WatchlistView {
  const resolved = entries.filter((e): e is ValidEntry => !!e.title);
  const typedEntries = resolved.filter(
    (e) => f.typeFilter === 'all' || e.title.kind === f.typeFilter,
  );

  const availableGenres = Array.from(new Set(typedEntries.flatMap((e) => e.title.genres))).sort();
  const availableServices = Array.from(
    new Set(typedEntries.flatMap((e) => e.title.availability.map((a) => a.serviceId))),
  ).sort();

  const validEntries = typedEntries
    .filter((e) => f.genreFilter.size === 0 || e.title.genres.some((g) => f.genreFilter.has(g)))
    .filter(
      (e) =>
        f.serviceFilter.size === 0 ||
        e.title.availability.some((a) => f.serviceFilter.has(a.serviceId)),
    );

  const top = sortEntries(
    validEntries.filter((e) => e.item.priority === 'top' && !e.item.watchedAt),
    f.sort,
  );
  const norm = sortEntries(
    validEntries.filter((e) => e.item.priority !== 'top' && !e.item.watchedAt),
    f.sort,
  );
  const watched = sortEntries(
    validEntries.filter((e) => !!e.item.watchedAt),
    f.sort,
  );

  // Basligi cozulmemis kayitlar tur/genre/servis ile eslestirilemez; yalnizca
  // hicbir ek filtre yokken gosterilir ki sayaclar ekrandakiyle tutarli kalsin.
  const noExtraFilters =
    countActiveFilters(f) === 0 || (countActiveFilters(f) === 1 && f.sort !== 'recent');
  const unresolved = noExtraFilters ? entries.filter((e) => !e.title) : [];

  return {
    typedEntries,
    availableGenres,
    availableServices,
    validEntries,
    top,
    norm,
    watched,
    unresolved,
  };
}

/** Roulette havuzu: gorunen (filtrelenmis) kayitlardan izlenmemis olanlar. */
export function buildRoulettePool(validEntries: ValidEntry[]): Title[] {
  return validEntries.filter((e) => !e.item.watchedAt).map((e) => e.title);
}
