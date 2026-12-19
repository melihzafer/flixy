import { composeDeck } from '../composer';
import type { TasteSignal, Title } from '../index';
import { buildTasteSignal, withColdStartPrior } from '../taste';

function mkTitle(over: Partial<Title>): Title {
  return {
    id: over.id ?? '00000000-0000-0000-0000-000000000001',
    tmdbId: 1,
    kind: 'movie',
    title: 't',
    originalTitle: 't',
    overview: null,
    posterUrl: null,
    backdropUrl: null,
    trailerKey: null,
    releaseYear: 2020,
    runtimeMinutes: 100,
    imdbRating: 7,
    popularity: 500,
    genres: ['drama'],
    language: 'en',
    availability: [],
    ...over,
  };
}

const noTaste: TasteSignal = {
  positiveGenres: {},
  negativeGenres: {},
  positiveLanguages: {},
  negativeLanguages: {},
  positiveKinds: {},
  negativeKinds: {},
  totalSwipes: 0,
};

describe('composeDeck', () => {
  it('returns popularity-ordered deck on cold start', () => {
    const candidates = [
      mkTitle({ id: '00000000-0000-0000-0000-000000000001', popularity: 100 }),
      mkTitle({ id: '00000000-0000-0000-0000-000000000002', popularity: 900 }),
      mkTitle({ id: '00000000-0000-0000-0000-000000000003', popularity: 500 }),
    ];
    const { cards } = composeDeck({
      candidates,
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 3,
    });
    expect(cards[0]?.title.id).toBe('00000000-0000-0000-0000-000000000002');
  });

  it('respects excludeIds (Layer 1 hard exclude)', () => {
    const candidates = [
      mkTitle({ id: '00000000-0000-0000-0000-000000000001' }),
      mkTitle({ id: '00000000-0000-0000-0000-000000000002' }),
    ];
    const { cards } = composeDeck({
      candidates,
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(['00000000-0000-0000-0000-000000000001']),
      passedTitleProfiles: [
        {
          id: '00000000-0000-0000-0000-000000000001',
          genres: ['drama'],
          language: 'en',
          kind: 'movie',
        },
      ],
    });
    expect(
      cards.find((c) => c.title.id === '00000000-0000-0000-0000-000000000001'),
    ).toBeUndefined();
  });

  it('demotes recently-passed titles via cooldown', () => {
    const passed = mkTitle({ id: '00000000-0000-0000-0000-000000000001', popularity: 1000 });
    const fresh = mkTitle({ id: '00000000-0000-0000-0000-000000000002', popularity: 200 });
    const { cards } = composeDeck({
      candidates: [passed, fresh],
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(['00000000-0000-0000-0000-000000000001']),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
    });
    expect(cards[0]?.title.id).toBe('00000000-0000-0000-0000-000000000002');
  });

  it('boosts titles available on owned services', () => {
    const owned = mkTitle({
      id: '00000000-0000-0000-0000-000000000001',
      popularity: 100,
      availability: [
        {
          serviceId: 'netflix',
          region: 'US',
          offerType: 'subscription',
          deepLink: null,
          observedAt: '2026-01-01T00:00:00Z',
        },
      ],
    });
    const unowned = mkTitle({ id: '00000000-0000-0000-0000-000000000002', popularity: 200 });
    const { cards, diagnostics } = composeDeck({
      candidates: [owned, unowned],
      taste: noTaste,
      ownedServiceIds: ['netflix'],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
    });
    expect(cards[0]?.title.id).toBe('00000000-0000-0000-0000-000000000001');
    expect(diagnostics.candidateCount).toBe(2);
    expect(diagnostics.eligibleCount).toBe(2);
    expect(diagnostics.finalCardsCount).toBe(2);
  });

  it('marks isNarrow when pool smaller than target', () => {
    const { isNarrow, cards } = composeDeck({
      candidates: [mkTitle({})],
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 50,
    });
    expect(isNarrow).toBe(true);
    expect(cards.length).toBe(1);
  });

  it('returns an empty deck when candidates are undefined', () => {
    const { cards, isNarrow, diagnostics } = composeDeck({
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 3,
    });

    expect(cards).toEqual([]);
    expect(isNarrow).toBe(true);
    expect(diagnostics).toMatchObject({
      candidateCount: 0,
      eligibleCount: 0,
      finalCardsCount: 0,
      excludedCount: 0,
    });
  });

  it('normalizes malformed title arrays before scoring', () => {
    const malformedTitle = {
      ...mkTitle({ id: '00000000-0000-0000-0000-000000000001' }),
      availability: undefined,
      genres: undefined,
    } as unknown as Title;

    const { cards, diagnostics } = composeDeck({
      candidates: [malformedTitle],
      taste: noTaste,
      ownedServiceIds: ['netflix'],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 1,
    });

    expect(cards).toHaveLength(1);
    expect(cards[0]?.title.genres).toEqual([]);
    expect(cards[0]?.title.availability).toEqual([]);
    expect(diagnostics.candidateCount).toBe(1);
  });

  it('reports exclusion diagnostics', () => {
    const excludedId = '00000000-0000-0000-0000-000000000001';
    const { diagnostics } = composeDeck({
      candidates: [
        mkTitle({ id: excludedId }),
        mkTitle({ id: '00000000-0000-0000-0000-000000000002' }),
      ],
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set([excludedId]),
      shownLast7d: new Set([excludedId]),
      excludeIds: new Set([excludedId]),
      targetSize: 2,
    });

    expect(diagnostics).toMatchObject({
      candidateCount: 2,
      eligibleCount: 1,
      finalCardsCount: 1,
      excludedCount: 1,
      exclusions: {
        '00000000-0000-0000-0000-000000000001': ['exclude_ids', 'passed_recently', 'shown_last_7d'],
      },
    });
  });

  it('breaks runs of same-genre cards (diversity)', () => {
    const candidates = Array.from({ length: 8 }, (_, i) =>
      mkTitle({
        id: `00000000-0000-0000-0000-00000000000${i + 1}`,
        popularity: 1000 - i,
        genres: i < 6 ? ['drama'] : ['comedy'],
      }),
    );
    const { cards } = composeDeck({
      candidates,
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 8,
    });
    let run = 0;
    let last = '';
    for (const c of cards) {
      const g = c.title.genres[0] ?? '';
      if (g === last) run += 1;
      else {
        run = 1;
        last = g;
      }
      expect(run).toBeLessThanOrEqual(3);
    }
  });

  it('boosts personalization using recommendationScores', () => {
    const defaultTitle = mkTitle({ id: '00000000-0000-0000-0000-000000000001', popularity: 500 });
    const recommendedTitle = mkTitle({
      id: '00000000-0000-0000-0000-000000000002',
      popularity: 400,
    });

    const deckWithout = composeDeck({
      candidates: [defaultTitle, recommendedTitle],
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
    });
    expect(deckWithout.cards[0]?.title.id).toBe('00000000-0000-0000-0000-000000000001');

    const deckWith = composeDeck({
      candidates: [defaultTitle, recommendedTitle],
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
      recommendationScores: {
        '00000000-0000-0000-0000-000000000002': 0.9,
      },
    });
    expect(deckWith.cards[0]?.title.id).toBe('00000000-0000-0000-0000-000000000002');
  });

  it('drops non-finite and clamps out-of-range recommendation scores', () => {
    const candidates = [
      mkTitle({ id: '00000000-0000-0000-0000-000000000001', popularity: 500 }),
      mkTitle({ id: '00000000-0000-0000-0000-000000000002', popularity: 500 }),
      mkTitle({ id: '00000000-0000-0000-0000-000000000003', popularity: 500 }),
      mkTitle({ id: '00000000-0000-0000-0000-000000000004', popularity: 500 }),
    ];
    const { cards } = composeDeck({
      candidates,
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 4,
      now: new Date('2026-07-06T00:00:00Z'),
      recommendationScores: {
        [candidates[0]?.id ?? '']: Number.NaN,
        [candidates[1]?.id ?? '']: Number.POSITIVE_INFINITY,
        [candidates[2]?.id ?? '']: -0.5,
        [candidates[3]?.id ?? '']: 2,
      },
    });

    const traceById = new Map(cards.map((card) => [card.title.id, card.trace]));
    expect(traceById.get(candidates[0]?.id ?? '')?.personalization).toBe(0);
    expect(traceById.get(candidates[1]?.id ?? '')?.personalization).toBe(0);
    expect(traceById.get(candidates[2]?.id ?? '')?.personalization).toBe(0);
    expect(traceById.get(candidates[3]?.id ?? '')?.personalization).toBeCloseTo(0.45);

    for (const card of cards) {
      expect(Number.isFinite(card.trace.finalScore)).toBe(true);
      expect(
        card.trace.positiveFactors.every(({ contribution }) => Number.isFinite(contribution)),
      ).toBe(true);
      expect(
        card.trace.negativeFactors.every(({ contribution }) => Number.isFinite(contribution)),
      ).toBe(true);
    }
  });

  it('does not apply freshness boost to future release years', () => {
    const now = new Date('2026-07-06T00:00:00Z');
    const current = mkTitle({
      id: '00000000-0000-0000-0000-000000000001',
      releaseYear: 2026,
      popularity: 500,
    });
    const future = mkTitle({
      id: '00000000-0000-0000-0000-000000000002',
      releaseYear: 2027,
      popularity: 500,
    });
    const { cards } = composeDeck({
      candidates: [current, future],
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
      now,
    });

    const traceById = new Map(cards.map((card) => [card.title.id, card.trace]));
    expect(traceById.get(current.id)?.freshness).toBeGreaterThan(0);
    expect(traceById.get(future.id)?.freshness).toBe(0);
  });

  it('uses userSeed to vary otherwise tied card order', () => {
    const candidates = Array.from({ length: 8 }, (_, i) =>
      mkTitle({
        id: `00000000-0000-0000-0000-00000000010${i}`,
        popularity: 500,
        genres: ['drama'],
      }),
    );

    const base = {
      candidates,
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set<string>(),
      shownLast7d: new Set<string>(),
      excludeIds: new Set<string>(),
      targetSize: 8,
    };

    const first = composeDeck({ ...base, userSeed: 'user-a' }).cards.map((c) => c.title.id);
    const second = composeDeck({ ...base, userSeed: 'user-b' }).cards.map((c) => c.title.id);

    expect(first).not.toEqual(second);
  });

  it('boosts titles matching selected vibes', () => {
    const vibeMatch = mkTitle({
      id: '00000000-0000-0000-0000-000000000001',
      popularity: 400,
      genres: ['horror'],
    });
    const nonMatch = mkTitle({
      id: '00000000-0000-0000-0000-000000000002',
      popularity: 500,
      genres: ['comedy'],
    });
    const { cards } = composeDeck({
      candidates: [vibeMatch, nonMatch],
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
      vibes: ['dark'],
    });
    expect(cards[0]?.title.id).toBe('00000000-0000-0000-0000-000000000001');
  });

  it('boosts titles whose language matches preferred country', () => {
    const turkishTitle = mkTitle({
      id: '00000000-0000-0000-0000-000000000001',
      popularity: 400,
      language: 'tr',
    });
    const englishTitle = mkTitle({
      id: '00000000-0000-0000-0000-000000000002',
      popularity: 500,
      language: 'en',
    });
    const { cards } = composeDeck({
      candidates: [turkishTitle, englishTitle],
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
      preferredCountries: ['TR'],
    });
    expect(cards[0]?.title.language).toBe('tr');
  });

  it('personalizes from the cold-start onboarding prior alone (zero swipes)', () => {
    const comedy = mkTitle({
      id: '00000000-0000-0000-0000-000000000001',
      popularity: 500,
      genres: ['comedy'],
    });
    const drama = mkTitle({
      id: '00000000-0000-0000-0000-000000000002',
      popularity: 500,
      genres: ['drama'],
    });
    const taste = withColdStartPrior(noTaste, ['comedy']);
    const { cards } = composeDeck({
      candidates: [drama, comedy],
      taste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
    });
    expect(cards[0]?.title.id).toBe('00000000-0000-0000-0000-000000000001');
  });

  it('drops a repeatedly-passed genre below neutral titles', () => {
    const now = new Date('2026-07-06T00:00:00Z');
    const taste = buildTasteSignal(
      Array.from({ length: 10 }, () => ({
        direction: 'left',
        genres: ['horror'],
        occurredAt: now.toISOString(),
      })),
      { now },
    );
    const horror = mkTitle({
      id: '00000000-0000-0000-0000-000000000001',
      popularity: 900,
      genres: ['horror'],
    });
    const drama = mkTitle({
      id: '00000000-0000-0000-0000-000000000002',
      popularity: 500,
      genres: ['drama'],
    });
    const { cards } = composeDeck({
      candidates: [horror, drama],
      taste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
      now,
    });
    expect(cards[0]?.title.id).toBe('00000000-0000-0000-0000-000000000002');
  });

  it('boosts a repeatedly-saved genre above more popular titles', () => {
    const now = new Date('2026-07-06T00:00:00Z');
    const taste = buildTasteSignal(
      Array.from({ length: 10 }, () => ({
        direction: 'right',
        genres: ['comedy'],
        occurredAt: now.toISOString(),
      })),
      { now },
    );
    const comedy = mkTitle({
      id: '00000000-0000-0000-0000-000000000001',
      popularity: 300,
      genres: ['comedy'],
    });
    const drama = mkTitle({
      id: '00000000-0000-0000-0000-000000000002',
      popularity: 600,
      genres: ['drama'],
    });
    const { cards } = composeDeck({
      candidates: [drama, comedy],
      taste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
      now,
    });
    expect(cards[0]?.title.id).toBe('00000000-0000-0000-0000-000000000001');
  });

  it('produces an identical deck for identical inputs (deterministic feed)', () => {
    const now = new Date('2026-07-06T00:00:00Z');
    const candidates = Array.from({ length: 30 }, (_, i) =>
      mkTitle({
        id: `00000000-0000-0000-0000-${String(i + 1).padStart(12, '0')}`,
        popularity: ((i * 137) % 900) + 50,
        genres: [['drama', 'comedy', 'action', 'horror'][i % 4] as string],
        releaseYear: i % 5 === 0 ? 2026 : 2015,
      }),
    );
    const opts = {
      candidates,
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set<string>(),
      shownLast7d: new Set<string>(),
      excludeIds: new Set<string>(),
      targetSize: 20,
      userSeed: 'user-a',
      now,
    };
    const first = composeDeck(opts).cards.map((c) => c.title.id);
    const second = composeDeck(opts).cards.map((c) => c.title.id);
    expect(first).toEqual(second);
    expect(first.length).toBe(20);
  });

  it('fills the 65/10/10/15 default feed mix and reports source counts', () => {
    const now = new Date('2026-07-06T00:00:00Z');
    const candidates = Array.from({ length: 30 }, (_, i) =>
      mkTitle({
        id: `00000000-0000-0000-0000-${String(i + 1).padStart(12, '0')}`,
        popularity: ((i * 137) % 900) + 50,
        genres: [['drama', 'comedy', 'action', 'horror'][i % 4] as string],
        releaseYear: i % 5 === 0 ? 2026 : 2015,
      }),
    );
    const { cards, diagnostics } = composeDeck({
      candidates,
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 20,
      now,
    });

    expect(cards).toHaveLength(20);
    for (const card of cards) {
      expect(['personalized', 'trending', 'fresh', 'exploration']).toContain(card.trace.source);
      expect(card.trace.positiveFactors.length).toBeGreaterThan(0);
      expect(card.trace.negativeFactors).toEqual([]);
    }
    expect(diagnostics.sources.personalized).toBe(13);
    expect(diagnostics.sources.trending).toBe(2);
    expect(diagnostics.sources.fresh).toBe(2);
    expect(diagnostics.sources.exploration).toBe(3);
    const total = Object.values(diagnostics.sources).reduce((a, b) => a + b, 0);
    expect(total).toBe(cards.length);
  });

  it('never resurfaces excluded ids through any feed-mix slice', () => {
    const now = new Date('2026-07-06T00:00:00Z');
    const candidates = Array.from({ length: 30 }, (_, i) =>
      mkTitle({
        id: `00000000-0000-0000-0000-${String(i + 1).padStart(12, '0')}`,
        popularity: ((i * 137) % 900) + 50,
        releaseYear: i % 5 === 0 ? 2026 : 2015,
      }),
    );
    const excluded = new Set(candidates.slice(0, 10).map((c) => c.id));
    const { cards } = composeDeck({
      candidates,
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: excluded,
      targetSize: 20,
      now,
    });
    for (const card of cards) {
      expect(excluded.has(card.title.id)).toBe(false);
    }
  });

  it('removes a language after three pass signals in For You', () => {
    const dislikedHindi = mkTitle({
      id: '00000000-0000-0000-0000-000000000071',
      language: 'hi',
      genres: ['drama'],
      popularity: 900,
    });
    const english = mkTitle({
      id: '00000000-0000-0000-0000-000000000072',
      language: 'en',
      genres: ['drama'],
      popularity: 100,
    });

    const { cards } = composeDeck({
      candidates: [dislikedHindi, english],
      taste: {
        ...noTaste,
        negativeLanguages: { hi: 3 },
        totalSwipes: 3,
      },
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 10,
      forYou: true,
    });

    expect(cards.map((card) => card.title.id)).toEqual([english.id]);
  });

  it('suppresses dominant genres and languages outside For You while keeping mixed genres eligible', () => {
    const disliked = mkTitle({
      id: '00000000-0000-0000-0000-000000000073',
      genres: ['horror'],
      language: 'hi',
    });
    const mixed = mkTitle({
      id: '00000000-0000-0000-0000-000000000074',
      genres: ['horror', 'drama'],
      language: 'en',
    });
    const drama = mkTitle({
      id: '00000000-0000-0000-0000-000000000075',
      genres: ['drama'],
      language: 'en',
    });

    const { cards, diagnostics } = composeDeck({
      candidates: [disliked, mixed, drama],
      taste: {
        ...noTaste,
        negativeGenres: { horror: 3 },
        negativeLanguages: { hi: 3 },
        totalSwipes: 6,
      },
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 3,
    });

    expect(cards).toHaveLength(2);
    expect(cards.map((card) => card.title.id)).toEqual(
      expect.arrayContaining([mixed.id, drama.id]),
    );
    expect(diagnostics.exclusions[disliked.id]).toEqual(['disliked_genres', 'disliked_language']);
  });

  it('penalizes candidates similar to passed profiles and exposes pass_similarity', () => {
    const similar = mkTitle({
      id: '00000000-0000-0000-0000-000000000076',
      genres: ['horror'],
      language: 'en',
      kind: 'movie',
      popularity: 500,
    });
    const dissimilar = mkTitle({
      id: '00000000-0000-0000-0000-000000000077',
      genres: ['drama'],
      language: 'ko',
      kind: 'tv',
      popularity: 500,
    });

    const { cards } = composeDeck({
      candidates: [similar, dissimilar],
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
      passedTitleProfiles: [
        {
          id: '00000000-0000-0000-0000-000000000078',
          genres: ['horror'],
          language: 'en',
          kind: 'movie',
        },
      ],
    });

    expect(cards[0]?.title.id).toBe(dissimilar.id);
    expect(cards[1]?.trace.negativeFactors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ factor: 'pass_similarity', contribution: expect.any(Number) }),
      ]),
    );
  });

  it('penalizes titles similar to ones the user watched and disliked', () => {
    const similar = mkTitle({
      id: '00000000-0000-0000-0000-000000000090',
      genres: ['horror'],
      popularity: 500,
    });
    const other = mkTitle({
      id: '00000000-0000-0000-0000-000000000091',
      genres: ['drama'],
      language: 'ko',
      kind: 'tv',
      popularity: 500,
    });
    const { cards } = composeDeck({
      candidates: [similar, other],
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
      dislikedTitleProfiles: [
        {
          id: '00000000-0000-0000-0000-000000000092',
          genres: ['horror'],
          language: 'en',
          kind: 'movie',
        },
      ],
    });

    expect(cards[0]?.title.id).toBe(other.id);
    expect(cards[1]?.trace.negativeFactors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ factor: 'disliked_similarity', contribution: -2 }),
      ]),
    );
  });

  it('keeps at least 30% movies and 30% series when both are available', () => {
    const candidates = Array.from({ length: 20 }, (_, index) =>
      mkTitle({
        id: `00000000-0000-0000-0000-${String(index + 80).padStart(12, '0')}`,
        kind: index < 14 ? 'movie' : 'tv',
        popularity: 1000 - index * 10,
        genres: [index % 2 === 0 ? 'drama' : 'comedy'],
      }),
    );
    const { cards } = composeDeck({
      candidates,
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 10,
      forYou: true,
    });
    const movieCount = cards.filter((card) => card.title.kind === 'movie').length;
    const tvCount = cards.filter((card) => card.title.kind === 'tv').length;

    expect(movieCount).toBeGreaterThanOrEqual(3);
    expect(tvCount).toBeGreaterThanOrEqual(3);
  });

  it('tilts scoring toward taste signal in For You mode', () => {
    const loved = mkTitle({
      id: '00000000-0000-0000-0000-000000000001',
      popularity: 100,
      genres: ['drama'],
    });
    const popular = mkTitle({
      id: '00000000-0000-0000-0000-000000000002',
      popularity: 1000,
      genres: ['horror'],
    });
    const taste: TasteSignal = {
      positiveGenres: { drama: 30 },
      negativeGenres: {},
      positiveLanguages: {},
      negativeLanguages: {},
      positiveKinds: {},
      negativeKinds: {},
      totalSwipes: 60,
    };
    const { cards } = composeDeck({
      candidates: [loved, popular],
      taste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
      forYou: true,
    });
    expect(cards[0]?.title.id).toBe('00000000-0000-0000-0000-000000000001');
  });

  it('raises exploration to 30% when explorationRatio override is passed', () => {
    const now = new Date('2026-07-06T00:00:00Z');
    const candidates = Array.from({ length: 30 }, (_, i) =>
      mkTitle({
        id: `00000000-0000-0000-0000-${String(i + 200).padStart(12, '0')}`,
        kind: i % 2 === 0 ? 'movie' : 'tv',
        popularity: 1000 - i * 10,
        releaseYear: i % 3 === 0 ? 2026 : 2015,
        genres: [i % 2 === 0 ? 'drama' : 'comedy'],
      }),
    );
    const { cards, diagnostics } = composeDeck({
      candidates,
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 20,
      explorationRatio: 0.3,
      now,
    });
    expect(cards).toHaveLength(20);
    expect(diagnostics.sources.exploration).toBe(6);
    expect(diagnostics.sources.trending).toBe(2);
    expect(diagnostics.sources.fresh).toBe(2);
    expect(diagnostics.sources.personalized).toBe(10);
    for (const card of cards.filter((c) => c.trace.source === 'exploration')) {
      expect(card.trace.reason?.kind).toBe('exploration');
    }
  });

  it('separates same director and same franchise within a rolling 10-card window', () => {
    const candidates = [
      mkTitle({
        id: '00000000-0000-0000-0000-000000000301',
        title: 'Dune: Part One',
        directors: ['Denis Villeneuve'],
        popularity: 1000,
        genres: ['sci_fi'],
      }),
      mkTitle({
        id: '00000000-0000-0000-0000-000000000302',
        title: 'Dune: Part Two',
        directors: ['Denis Villeneuve'],
        popularity: 990,
        genres: ['sci_fi'],
      }),
      mkTitle({
        id: '00000000-0000-0000-0000-000000000303',
        title: 'John Wick 3',
        directors: ['Chad Stahelski'],
        popularity: 980,
        genres: ['action'],
      }),
      mkTitle({
        id: '00000000-0000-0000-0000-000000000304',
        title: 'John Wick 4',
        directors: ['Chad Stahelski'],
        popularity: 970,
        genres: ['action'],
      }),
      ...[
        'Arrival',
        'Whiplash',
        'Memento',
        'Parasite',
        'Interstellar',
        'Inception',
        'Her',
        'Moonlight',
        'Ex Machina',
        'Prisoners',
        'Zodiac',
        'Heat',
      ].map((title, i) =>
        mkTitle({
          id: `00000000-0000-0000-0000-${String(i + 310).padStart(12, '0')}`,
          title,
          directors: [`Director ${i + 1}`],
          popularity: 900 - i * 20,
          genres: [i % 2 === 0 ? 'drama' : 'comedy'],
        }),
      ),
    ];

    const { cards } = composeDeck({
      candidates,
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 16,
    });
    expect(cards).toHaveLength(16);
    const dunePositions = cards
      .map((c, idx) => (c.title.title.startsWith('Dune:') ? idx : -1))
      .filter((idx) => idx >= 0);
    expect(dunePositions).toHaveLength(2);
    expect((dunePositions[1] ?? 0) - (dunePositions[0] ?? 0)).toBeGreaterThan(10);
    const wickPositions = cards
      .map((c, idx) => (c.title.title.startsWith('John Wick') ? idx : -1))
      .filter((idx) => idx >= 0);
    expect(wickPositions).toHaveLength(2);
    expect((wickPositions[1] ?? 0) - (wickPositions[0] ?? 0)).toBeGreaterThan(10);
    const firstTenDirectors = cards.slice(0, 10).map((c) => c.title.directors?.[0]);
    expect(new Set(firstTenDirectors).size).toBe(firstTenDirectors.length);
  });

  it('gracefully keeps colliding titles when pool is too small to separate them', () => {
    const candidates = [
      mkTitle({
        id: '00000000-0000-0000-0000-000000000401',
        title: 'Dune: Part One',
        directors: ['Denis Villeneuve'],
      }),
      mkTitle({
        id: '00000000-0000-0000-0000-000000000402',
        title: 'Dune: Part Two',
        directors: ['Denis Villeneuve'],
      }),
    ];
    const { cards } = composeDeck({
      candidates,
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
    });
    expect(cards).toHaveLength(2);
  });

  it('applies Flixy engagement stats only when impressions exist and propagates reasons', () => {
    const sparse = mkTitle({
      id: '00000000-0000-0000-0000-000000000501',
      popularity: 500,
    });
    const mature = mkTitle({
      id: '00000000-0000-0000-0000-000000000502',
      popularity: 500,
    });
    const { cards } = composeDeck({
      candidates: [sparse, mature],
      taste: noTaste,
      ownedServiceIds: [],
      passedRecently: new Set(),
      shownLast7d: new Set(),
      excludeIds: new Set(),
      targetSize: 2,
      engagementStats: {
        [sparse.id]: { impressions: 0, wilsonScore: 1 },
        [mature.id]: { impressions: 40, wilsonScore: 0.9 },
      },
      recommendationReasons: {
        [mature.id]: { kind: 'because_loved', seedTitle: 'Arrival' },
      },
    });
    expect(cards[0]?.title.id).toBe(mature.id);
    expect(cards[0]?.trace.reason).toEqual({ kind: 'because_loved', seedTitle: 'Arrival' });
    expect(cards[0]?.trace.positiveFactors).toEqual(
      expect.arrayContaining([expect.objectContaining({ factor: 'flixy_engagement' })]),
    );
    expect(cards[1]?.trace.positiveFactors.some((f) => f.factor === 'flixy_engagement')).toBe(
      false,
    );
  });
});
