import type { Title, WatchlistItem } from '@flixy/shared';

import type { WatchlistEntry } from '../hooks';
import { buildRoulettePool, buildWatchlistView, countActiveFilters } from '../watchlistView';

function title(id: string, overrides: Partial<Title> = {}): Title {
  return {
    id: `00000000-0000-4000-a000-${id.padStart(12, '0')}`,
    tmdbId: Number(id),
    kind: 'movie',
    title: `Title ${id}`,
    originalTitle: null,
    overview: null,
    posterUrl: null,
    backdropUrl: null,
    trailerKey: null,
    releaseYear: 2024,
    runtimeMinutes: 110,
    contentRating: null,
    imdbRating: 7,
    criticScore: null,
    popularity: 100,
    genres: ['drama'],
    language: 'en',
    availability: [],
    ...overrides,
  };
}

function entry(
  id: string,
  t: Title | undefined,
  overrides: Partial<WatchlistItem> = {},
): WatchlistEntry {
  return {
    item: {
      id: `00000000-0000-4000-b000-${id.padStart(12, '0')}`,
      userId: '00000000-0000-4000-c000-000000000001',
      titleId: `00000000-0000-4000-a000-${id.padStart(12, '0')}`,
      priority: 'normal',
      position: Number(id),
      addedAt: `2026-01-0${id}T00:00:00.000Z`,
      watchedAt: null,
      ...overrides,
    } as WatchlistItem,
    title: t,
  };
}

const none = {
  typeFilter: 'all',
  genreFilter: new Set<string>(),
  serviceFilter: new Set<string>(),
  sort: 'recent',
} as const;

describe('buildWatchlistView', () => {
  it('keeps title-less entries visible as unresolved when no filter hides them', () => {
    const view = buildWatchlistView([entry('1', title('1')), entry('2', undefined)], none);
    expect(view.unresolved).toHaveLength(1);
    expect(view.validEntries).toHaveLength(1);
  });

  it('hides unresolved entries once a hiding filter is active', () => {
    const view = buildWatchlistView([entry('1', title('1')), entry('2', undefined)], {
      ...none,
      typeFilter: 'movie',
    });
    expect(view.unresolved).toHaveLength(0);
  });

  it('splits top, normal and watched sections', () => {
    const view = buildWatchlistView(
      [
        entry('1', title('1'), { priority: 'top' }),
        entry('2', title('2')),
        entry('3', title('3'), { watchedAt: '2026-02-01T00:00:00.000Z' }),
      ],
      none,
    );
    expect(view.top).toHaveLength(1);
    expect(view.norm).toHaveLength(1);
    expect(view.watched).toHaveLength(1);
  });
});

describe('roulette pool', () => {
  it('only draws from visible unwatched entries (respects genre filter)', () => {
    const entries = [
      entry('1', title('1', { genres: ['drama'] })),
      entry('2', title('2', { genres: ['comedy'] })),
      entry('3', title('3', { genres: ['comedy'] }), { watchedAt: '2026-02-01T00:00:00.000Z' }),
    ];
    const view = buildWatchlistView(entries, { ...none, genreFilter: new Set(['comedy']) });
    const pool = buildRoulettePool(view.validEntries);
    expect(pool.map((p) => p.title)).toEqual(['Title 2']);
  });
});

describe('countActiveFilters', () => {
  it('counts type, genre, service and sort', () => {
    expect(countActiveFilters(none)).toBe(0);
    expect(
      countActiveFilters({
        typeFilter: 'tv',
        genreFilter: new Set(['a']),
        serviceFilter: new Set(['b']),
        sort: 'az',
      }),
    ).toBe(4);
  });
});
