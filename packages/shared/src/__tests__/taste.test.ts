import type { TasteEventType } from '../schemas/tasteEvent';
import {
  COLD_START_GENRE_PRIOR,
  TASTE_DECAY_DAYS,
  buildTasteSignal,
  buildWatchlistTasteSignal,
  withColdStartPrior,
} from '../taste';

const NOW = new Date('2026-07-06T00:00:00Z');
const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString();

describe('buildTasteSignal', () => {
  it('weights directions: Top Pick 5x, Save 2x, Seen 0.5x, Pass negative', () => {
    const taste = buildTasteSignal(
      [
        { direction: 'up', genres: ['action'], occurredAt: daysAgo(0) },
        { direction: 'right', genres: ['comedy'], occurredAt: daysAgo(0) },
        { direction: 'down', genres: ['drama'], occurredAt: daysAgo(0) },
        { direction: 'left', genres: ['horror'], occurredAt: daysAgo(0) },
      ],
      { now: NOW },
    );

    expect(taste.positiveGenres.action).toBeCloseTo(5);
    expect(taste.positiveGenres.comedy).toBeCloseTo(2);
    expect(taste.positiveGenres.drama).toBeCloseTo(0.5);
    expect(taste.negativeGenres.horror).toBeCloseTo(1);
    expect(taste.totalSwipes).toBe(4);
  });

  it('treats Seen (down) with no opinion as a weak positive, never a dislike', () => {
    const taste = buildTasteSignal(
      [{ direction: 'down', genres: ['drama'], occurredAt: daysAgo(0) }],
      { now: NOW },
    );
    expect(taste.negativeGenres.drama).toBeUndefined();
    expect(taste.positiveGenres.drama).toBeCloseTo(0.5);
  });

  it('decays old swipes: a TASTE_DECAY_DAYS-old swipe weighs 1/e of a fresh one', () => {
    const fresh = buildTasteSignal(
      [{ direction: 'right', genres: ['drama'], occurredAt: daysAgo(0) }],
      { now: NOW },
    );
    const old = buildTasteSignal(
      [{ direction: 'right', genres: ['drama'], occurredAt: daysAgo(TASTE_DECAY_DAYS) }],
      { now: NOW },
    );
    expect(old.positiveGenres.drama).toBeCloseTo((fresh.positiveGenres.drama ?? 0) / Math.E, 5);
  });

  it('recent behavior outweighs old behavior of the opposite sign', () => {
    // 3 old passes on comedy vs 1 fresh save: the save must win.
    const taste = buildTasteSignal(
      [
        { direction: 'left', genres: ['comedy'], occurredAt: daysAgo(90) },
        { direction: 'left', genres: ['comedy'], occurredAt: daysAgo(90) },
        { direction: 'left', genres: ['comedy'], occurredAt: daysAgo(90) },
        { direction: 'right', genres: ['comedy'], occurredAt: daysAgo(0) },
      ],
      { now: NOW },
    );
    const net = (taste.positiveGenres.comedy ?? 0) - (taste.negativeGenres.comedy ?? 0);
    expect(net).toBeGreaterThan(0);
  });

  it('ignores undone swipes and unknown directions', () => {
    const taste = buildTasteSignal(
      [
        { direction: 'right', genres: ['drama'], occurredAt: daysAgo(0), isUndone: true },
        { direction: 'diagonal', genres: ['drama'], occurredAt: daysAgo(0) },
      ],
      { now: NOW },
    );
    expect(taste.positiveGenres.drama).toBeUndefined();
    expect(taste.totalSwipes).toBe(0);
  });

  it('grants full weight when the timestamp is missing or invalid', () => {
    const taste = buildTasteSignal(
      [
        { direction: 'right', genres: ['drama'] },
        { direction: 'right', genres: ['comedy'], occurredAt: 'not-a-date' },
      ],
      { now: NOW },
    );
    expect(taste.positiveGenres.drama).toBeCloseTo(2);
    expect(taste.positiveGenres.comedy).toBeCloseTo(2);
  });

  it('weights trailer watches above detail opens but below watched and top pick', () => {
    const taste = buildTasteSignal(
      [
        { direction: 'right', itemId: 'saved', genres: ['comedy'], occurredAt: daysAgo(0) },
        { direction: 'up', itemId: 'top', genres: ['action'], occurredAt: daysAgo(0) },
      ],
      {
        now: NOW,
        tasteEvents: [
          {
            eventId: 'detail',
            itemId: 'detail-title',
            itemType: 'movie',
            genres: ['drama'],
            occurredAt: daysAgo(0),
            eventType: 'open_details',
          },
          {
            eventId: 'trailer',
            itemId: 'trailer-title',
            itemType: 'tv',
            genres: ['sci_fi'],
            occurredAt: daysAgo(0),
            eventType: 'watch_trailer',
          },
        ],
      },
    );

    expect(taste.positiveGenres.drama).toBeCloseTo(1);
    expect(taste.positiveGenres.sci_fi).toBeCloseTo(2);
    expect(taste.positiveGenres.comedy).toBeCloseTo(2);
    expect(taste.positiveGenres.action).toBeCloseTo(5);
  });

  it('applies the same 30-day decay to local taste events', () => {
    const taste = buildTasteSignal([], {
      now: NOW,
      tasteEvents: [
        {
          eventId: 'old-detail',
          itemId: 'title',
          itemType: 'movie',
          genres: ['drama'],
          occurredAt: daysAgo(TASTE_DECAY_DAYS),
          eventType: 'open_details',
        },
      ],
    });
    expect(taste.positiveGenres.drama).toBeCloseTo(1 / Math.E, 5);
  });

  it('keeps a pass stronger than weak detail opens for the same item', () => {
    const taste = buildTasteSignal(
      [
        {
          direction: 'left',
          itemId: 'passed',
          genres: ['horror'],
          occurredAt: daysAgo(1),
        },
      ],
      {
        now: NOW,
        tasteEvents: [
          {
            eventId: 'detail-after-pass',
            itemId: 'passed',
            itemType: 'movie',
            genres: ['horror'],
            occurredAt: daysAgo(0),
            eventType: 'open_details',
          },
        ],
      },
    );
    expect(taste.positiveGenres.horror).toBeUndefined();
    expect(taste.negativeGenres.horror).toBeGreaterThan(0);
  });
});

describe('buildWatchlistTasteSignal', () => {
  it('uses the strongest watchlist state without double-counting: top 5x, saved 2x, unrated watched 0.5x', () => {
    const taste = buildWatchlistTasteSignal(
      [
        { genres: ['action'], language: 'en', kind: 'movie', priority: 'top', watchedAt: null },
        {
          genres: ['drama'],
          language: 'tr',
          kind: 'tv',
          priority: 'normal',
          watchedAt: daysAgo(0),
        },
        { genres: ['comedy'], language: 'en', kind: 'movie', priority: 'normal', watchedAt: null },
        {
          genres: ['thriller'],
          language: 'en',
          kind: 'movie',
          priority: 'top',
          watchedAt: daysAgo(0),
        },
      ],
      [],
      { now: NOW },
    );

    expect(taste.positiveGenres.action).toBeCloseTo(5);
    expect(taste.positiveGenres.drama).toBeCloseTo(0.5);
    expect(taste.positiveGenres.comedy).toBeCloseTo(2);
    expect(taste.positiveGenres.thriller).toBeCloseTo(5);
    expect(taste.positiveLanguages.en).toBeCloseTo(12);
    expect(taste.positiveKinds.movie).toBeCloseTo(12);
  });

  it('lets a rating or reaction override the state weight, including negatively', () => {
    const base = { language: 'en', kind: 'movie' as const, priority: 'normal' as const };
    const taste = buildWatchlistTasteSignal(
      [
        { ...base, genres: ['horror'], watchedAt: daysAgo(0), reaction: 'disliked' },
        { ...base, genres: ['drama'], watchedAt: daysAgo(0), rating: 10 },
        { ...base, genres: ['comedy'], watchedAt: daysAgo(0), reaction: 'loved' },
      ],
      [],
      { now: NOW },
    );

    expect(taste.negativeGenres.horror).toBeCloseTo(3);
    expect(taste.positiveGenres.horror).toBeUndefined();
    expect(taste.positiveGenres.drama).toBeCloseTo(4.95);
    expect(taste.positiveGenres.comedy).toBeCloseTo(5);
  });

  it('turns three passes for a language into a durable negative signal', () => {
    const taste = buildWatchlistTasteSignal(
      [],
      [
        {
          direction: 'left',
          genres: ['animation'],
          language: 'hi',
          kind: 'movie',
          occurredAt: daysAgo(0),
        },
        {
          direction: 'left',
          genres: ['animation'],
          language: 'hi',
          kind: 'movie',
          occurredAt: daysAgo(0),
        },
        {
          direction: 'left',
          genres: ['animation'],
          language: 'hi',
          kind: 'movie',
          occurredAt: daysAgo(0),
        },
      ],
      { now: NOW },
    );

    expect(taste.negativeGenres.animation).toBeCloseTo(3);
    expect(taste.negativeLanguages.hi).toBeCloseTo(3);
  });

  it('incorporates local detail and trailer events with their existing weights', () => {
    const taste = buildWatchlistTasteSignal([], [], {
      now: NOW,
      tasteEvents: [
        {
          eventId: 'details',
          itemId: 'details-title',
          itemType: 'movie',
          genres: ['drama'],
          occurredAt: daysAgo(0),
          eventType: 'open_details',
        },
        {
          eventId: 'trailer',
          itemId: 'trailer-title',
          itemType: 'tv',
          genres: ['sci_fi'],
          occurredAt: daysAgo(0),
          eventType: 'watch_trailer',
        },
      ],
    });

    expect(taste.positiveGenres.drama).toBeCloseTo(1);
    expect(taste.positiveGenres.sci_fi).toBeCloseTo(2);
    expect(taste.positiveKinds.movie).toBeCloseTo(1);
    expect(taste.positiveKinds.tv).toBeCloseTo(2);
  });

  it('does not double-count local events for active watchlist state or undone passes', () => {
    const taste = buildWatchlistTasteSignal(
      [
        {
          itemId: 'saved-title',
          genres: ['drama'],
          language: 'en',
          kind: 'movie',
          priority: 'normal',
          watchedAt: null,
        },
      ],
      [
        {
          direction: 'left',
          itemId: 'undone-title',
          genres: ['horror'],
          occurredAt: daysAgo(0),
          isUndone: true,
        },
      ],
      {
        now: NOW,
        tasteEvents: [
          {
            eventId: 'saved-trailer',
            itemId: 'saved-title',
            itemType: 'movie',
            genres: ['drama'],
            occurredAt: daysAgo(0),
            eventType: 'watch_trailer',
          },
        ],
      },
    );

    expect(taste.positiveGenres.drama).toBeCloseTo(2);
    expect(taste.negativeGenres.horror).toBeUndefined();
    expect(taste.totalSwipes).toBe(1);
  });
});

describe('withColdStartPrior', () => {
  it('adds the prior to selected genres without mutating the input', () => {
    const base = {
      positiveGenres: { drama: 2 },
      negativeGenres: {},
      positiveLanguages: {},
      negativeLanguages: {},
      positiveKinds: {},
      negativeKinds: {},
      totalSwipes: 1,
    };
    const seeded = withColdStartPrior(base, ['drama', 'comedy']);

    expect(seeded.positiveGenres.drama).toBeCloseTo(2 + COLD_START_GENRE_PRIOR);
    expect(seeded.positiveGenres.comedy).toBeCloseTo(COLD_START_GENRE_PRIOR);
    expect(seeded.totalSwipes).toBe(1);
    expect(base.positiveGenres.drama).toBe(2);
    expect(base.positiveGenres).not.toHaveProperty('comedy');
  });

  it('returns the input unchanged for an empty selection', () => {
    const base = {
      positiveGenres: {},
      negativeGenres: {},
      positiveLanguages: {},
      negativeLanguages: {},
      positiveKinds: {},
      negativeKinds: {},
      totalSwipes: 0,
    };
    expect(withColdStartPrior(base, [])).toBe(base);
    expect(withColdStartPrior(base, null)).toBe(base);
  });
});

describe('implicit signals', () => {
  const event = (eventType: TasteEventType, itemId: string, genre: string) => ({
    eventId: `${eventType}-${itemId}`,
    itemId,
    itemType: 'movie' as const,
    genres: [genre],
    occurredAt: daysAgo(0),
    eventType,
  });
  const pass = { direction: 'left', itemId: 'p', genres: ['horror'], occurredAt: daysAgo(0) };

  it('makes an instant pass stronger and a considered pass weaker', () => {
    const weigh = (tasteEvents: ReturnType<typeof event>[]) =>
      buildTasteSignal([pass], { now: NOW, tasteEvents }).negativeGenres.horror;

    expect(weigh([])).toBeCloseTo(1);
    expect(weigh([event('quick_pass', 'p', 'horror')])).toBeCloseTo(1.5);
    expect(weigh([event('considered_pass', 'p', 'horror')])).toBeCloseTo(0.5);
  });

  it('treats Not interested as the strongest pass, whatever the dwell said', () => {
    const taste = buildTasteSignal([pass], {
      now: NOW,
      tasteEvents: [
        event('not_interested', 'p', 'horror'),
        event('considered_pass', 'p', 'horror'),
      ],
    });
    expect(taste.negativeGenres.horror).toBeCloseTo(4);
  });

  it('ignores a dwell modifier once its pass is undone', () => {
    const taste = buildTasteSignal([{ ...pass, isUndone: true }], {
      now: NOW,
      tasteEvents: [event('quick_pass', 'p', 'horror')],
    });
    expect(taste.negativeGenres.horror).toBeUndefined();
  });

  it('adds share and considered-save bonuses on top of a saved title', () => {
    const taste = buildWatchlistTasteSignal(
      [
        {
          itemId: 's',
          genres: ['drama'],
          language: 'en',
          kind: 'movie',
          priority: 'normal',
          watchedAt: null,
        },
      ],
      [],
      {
        now: NOW,
        tasteEvents: [
          event('share_title', 's', 'drama'),
          event('considered_save', 's', 'drama'),
          // Saved then removed: the dwell bonus must not outlive the save.
          event('considered_save', 'gone', 'comedy'),
        ],
      },
    );
    expect(taste.positiveGenres.drama).toBeCloseTo(2 + 4 + 0.5);
    expect(taste.positiveGenres.comedy).toBeUndefined();
  });
});
