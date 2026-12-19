import { buildPublicSnapshot } from '../publicTaste';
import { buildTasteProfile } from '../tasteProfile';

const entry = (title: string, rating: number | null) => ({
  title,
  year: 2020,
  kind: 'movie' as const,
  genres: ['drama'],
  posterUrl: 'https://image.tmdb.org/t/p/w500/x.jpg',
  priority: 'normal' as const,
  watchedAt: '2026-05-05T10:00:00Z',
  rating,
});

describe('buildPublicSnapshot', () => {
  const snapshot = buildPublicSnapshot(
    buildTasteProfile([entry('Great', 9), entry('Plain', null)]),
    { name: ' Melih ', region: 'TR', genreName: (id) => id.toUpperCase() },
  );

  it('publishes only display fields, never watch dates or state', () => {
    expect(snapshot.loved).toEqual([
      {
        title: 'Great',
        year: 2020,
        kind: 'movie',
        rating: 9,
        poster: 'https://image.tmdb.org/t/p/w500/x.jpg',
      },
    ]);
    expect(JSON.stringify(snapshot)).not.toContain('2026-05-05');
    expect(snapshot.seen[0]).not.toHaveProperty('rating');
  });

  it('carries name, region and translated genres', () => {
    expect(snapshot).toMatchObject({ v: 1, name: 'Melih', region: 'TR', genres: ['DRAMA'] });
  });

  it('stays under the server size limit for a huge library', () => {
    const many = Array.from({ length: 3000 }, (_, i) => entry(`A rather long title ${i}`, 9));
    const big = buildPublicSnapshot(buildTasteProfile(many), { genreName: (id) => id });
    expect(JSON.stringify(big).length).toBeLessThan(40_000);
  });
});
