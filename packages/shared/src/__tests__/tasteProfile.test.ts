import { type ProfileEntry, buildTasteProfile } from '../tasteProfile';
import { type PromptStrings, buildTastePrompt } from '../tastePrompt';

const entry = (title: string, over: Partial<ProfileEntry> = {}): ProfileEntry => ({
  title,
  year: 2020,
  kind: 'movie',
  genres: ['drama'],
  posterUrl: null,
  priority: 'normal',
  watchedAt: '2026-01-01T00:00:00Z',
  ...over,
});

const entries = [
  entry('Great', { rating: 9.2, genres: ['sci_fi'] }),
  entry('Chip Love', { reaction: 'loved', genres: ['sci_fi', 'drama'] }),
  entry('Fine', { rating: 6.5 }),
  entry('Awful', { rating: 2, genres: ['horror'] }),
  entry('Meh', { rating: 5, kind: 'tv' }),
  entry('Unrated'),
  entry('Top Saved', { priority: 'top', watchedAt: null, genres: ['comedy'] }),
  entry('Later', { watchedAt: null }),
];

describe('buildTasteProfile', () => {
  const profile = buildTasteProfile(entries);

  it('sorts titles into opinion buckets, best score first', () => {
    expect(profile.loved.map((e) => e.title)).toEqual(['Great', 'Chip Love', 'Top Saved']);
    expect(profile.liked.map((e) => e.title)).toEqual(['Fine']);
    expect(profile.disliked.map((e) => e.title)).toEqual(['Awful']);
    expect(profile.seen.map((e) => e.title)).toEqual(['Meh', 'Unrated']);
    expect(profile.saved.map((e) => e.title)).toEqual(['Later']);
  });

  it('ranks genres by liking and leaves out rejected ones', () => {
    expect(profile.topGenres[0]).toEqual({ id: 'sci_fi', share: 1 });
    expect(profile.topGenres.map((g) => g.id)).not.toContain('horror');
  });

  it('summarises counts, average score and movie share', () => {
    expect(profile.watchedCount).toBe(6);
    expect(profile.ratedCount).toBe(5);
    expect(profile.averageRating).toBeCloseTo((9.2 + 6.5 + 2 + 5) / 4);
    expect(profile.movieShare).toBeCloseTo(7 / 8);
  });

  it('is empty-safe', () => {
    const empty = buildTasteProfile([]);
    expect(empty.topGenres).toEqual([]);
    expect(empty.averageRating).toBeNull();
    expect(empty.movieShare).toBe(0);
  });
});

const strings: PromptStrings = {
  intro: 'About my taste',
  request: 'Request',
  context: 'Context',
  region: 'Country',
  services: 'I subscribe to',
  genres: 'Favourite genres',
  loved: 'Loved',
  liked: 'Liked',
  disliked: 'Not for me',
  seen: 'Already seen',
  saved: 'Already on my list',
  movie: 'movie',
  series: 'series',
  instructions: 'Recommend 10.',
};

describe('buildTastePrompt', () => {
  const prompt = buildTastePrompt(buildTasteProfile(entries), {
    strings,
    request: 'A movie for tonight',
    region: 'TR',
    services: ['Netflix', 'MUBI'],
    genreName: (id) => id.toUpperCase(),
  });

  it('carries the request, context, opinions and instructions', () => {
    expect(prompt).toContain('A movie for tonight');
    expect(prompt).toContain('Country: TR');
    expect(prompt).toContain('I subscribe to: Netflix, MUBI');
    expect(prompt).toContain('- Great (2020, movie) — 9.2/10');
    expect(prompt).toContain('- Meh (2020, series) — 5.0/10');
    expect(prompt).toContain('Favourite genres: SCI_FI');
    expect(prompt.trim().endsWith('Recommend 10.')).toBe(true);
  });

  it('omits empty sections and caps long lists', () => {
    const many = Array.from({ length: 200 }, (_, i) => entry(`T${i}`, { rating: 9 }));
    const out = buildTastePrompt(buildTasteProfile(many), {
      strings,
      request: 'x',
      genreName: (id) => id,
    });
    expect(out).not.toContain('Not for me');
    expect(out).not.toContain('Country');
    expect(out.split('\n').filter((line) => line.startsWith('- ')).length).toBeLessThanOrEqual(25);
  });
});
