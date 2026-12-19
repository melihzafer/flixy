import {
  DEFAULT_NOTIFICATION_CATEGORY_PREFS,
  NOTIFICATION_CHANNELS,
  type NotificationWatchlistPick,
  buildMidweekSparkMessage,
  buildMovieNightMessage,
  buildPreviewNotification,
  buildWatchlistNudgeMessage,
  buildWeeklyNotificationPlan,
  selectHighlightPick,
} from '../notificationCopy';

const PICKS: NotificationWatchlistPick[] = [
  {
    titleId: '11111111-1111-4111-8111-111111111111',
    title: 'Already Watched Movie',
    priority: 'top',
    watchedAt: '2026-12-01T20:00:00Z',
  },
  {
    titleId: '22222222-2222-4222-8222-222222222222',
    title: 'Normal Queue Film',
    priority: 'normal',
    watchedAt: null,
  },
  {
    titleId: '33333333-3333-4333-8333-333333333333',
    title: 'Arrival',
    priority: 'top',
    watchedAt: null,
  },
];

describe('selectHighlightPick', () => {
  it('excludes watched items and strongly prefers top-priority unwatched titles', () => {
    const result = selectHighlightPick(PICKS, 0);
    expect(result.unwatchedCount).toBe(2);
    expect(result.pick?.title).toBe('Arrival');
    expect(result.pick?.titleId).toBe('33333333-3333-4333-8333-333333333333');
  });

  it('returns null when every title is already watched', () => {
    const result = selectHighlightPick([PICKS[0] as NotificationWatchlistPick], 0);
    expect(result.pick).toBeNull();
    expect(result.unwatchedCount).toBe(0);
  });
});

describe('fun notification copy builders', () => {
  it('builds personalized English and Turkish Friday movie-night messages with titleId', () => {
    const enMsg = buildMovieNightMessage(PICKS, 'en-US', 0);
    expect(enMsg.channelId).toBe(NOTIFICATION_CHANNELS.movieNight);
    expect(enMsg.title).toContain('Arrival');
    expect(enMsg.data.titleId).toBe('33333333-3333-4333-8333-333333333333');

    const trMsg = buildMovieNightMessage(PICKS, 'tr-TR', 0);
    expect(trMsg.title).toContain('Arrival');
    expect(trMsg.body).toMatch(/Cuma|gece/i);
  });

  it('falls back cleanly to discover deck when watchlist is empty', () => {
    const msg = buildMovieNightMessage([], 'tr', 0);
    expect(msg.data.titleId).toBeUndefined();
    expect(msg.data.url).toBe('/(app)/(tabs)/deck');
  });

  it('mentions remaining unwatched count in watchlist nudge', () => {
    const enMsg = buildWatchlistNudgeMessage(PICKS, 'en', 0);
    expect(enMsg.channelId).toBe(NOTIFICATION_CHANNELS.watchlist);
    expect(enMsg.title).toContain('Arrival');
    expect(enMsg.body).toContain('1 more');

    const trMsg = buildWatchlistNudgeMessage(PICKS, 'tr', 0);
    expect(trMsg.body).toContain('1 yapım');
  });

  it('links mid-week roulette spark to watchlist when user has 2+ unwatched items', () => {
    const withList = buildMidweekSparkMessage(PICKS, 'tr', 0);
    expect(withList.channelId).toBe(NOTIFICATION_CHANNELS.taste);
    expect(withList.data.url).toBe('/(app)/(tabs)/watchlist');

    const empty = buildMidweekSparkMessage([], 'en', 0);
    expect(empty.data.url).toBe('/(app)/(tabs)/deck');
  });

  it('schedules friendly evening slots only for enabled categories', () => {
    const all = buildWeeklyNotificationPlan({
      categories: DEFAULT_NOTIFICATION_CATEGORY_PREFS,
      watchlist: PICKS,
      language: 'tr',
      seed: 0,
    });
    expect(all).toHaveLength(3);
    expect(all.map((s) => [s.kind, s.weekday, s.hour, s.minute])).toEqual([
      ['movie_night', 6, 19, 30],
      ['watchlist_nudge', 1, 18, 0],
      ['midweek_spark', 4, 20, 0],
    ]);

    const onlyFriday = buildWeeklyNotificationPlan({
      categories: { movieNight: true, watchlistNudge: false, midweekSpark: false },
      watchlist: PICKS,
      language: 'en',
      seed: 0,
    });
    expect(onlyFriday).toHaveLength(1);
    expect(onlyFriday[0]?.kind).toBe('movie_night');
  });

  it('builds a preview notification tagged with kind preview', () => {
    const preview = buildPreviewNotification({ watchlist: PICKS, language: 'tr', seed: 1 });
    expect(preview.kind).toBe('preview');
    expect(preview.data.type).toBe('preview');
    expect(preview.channelId).toBe(NOTIFICATION_CHANNELS.movieNight);
  });
});
