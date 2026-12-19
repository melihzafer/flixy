/**
 * Pure, side-effect-free copy & scheduling builder for Flixy's local
 * notifications. Keeps messaging playful, personal (using real unwatched
 * watchlist titles), and localized (EN + TR, with EN fallback for other
 * locales) while staying quiet and non-spammy.
 */

export const NOTIFICATION_CHANNELS = {
  movieNight: 'flixy-movie-night',
  watchlist: 'flixy-watchlist',
  taste: 'flixy-taste',
} as const;

export type NotificationChannelId =
  (typeof NOTIFICATION_CHANNELS)[keyof typeof NOTIFICATION_CHANNELS];

export type NotificationCategoryPrefs = {
  movieNight: boolean;
  watchlistNudge: boolean;
  midweekSpark: boolean;
};

export const DEFAULT_NOTIFICATION_CATEGORY_PREFS: NotificationCategoryPrefs = {
  movieNight: true,
  watchlistNudge: true,
  midweekSpark: true,
};

export type NotificationWatchlistPick = {
  titleId: string;
  title: string;
  priority: 'top' | 'normal';
  watchedAt: string | null;
};

export type NotificationKind = 'movie_night' | 'watchlist_nudge' | 'midweek_spark' | 'preview';

export type BuiltNotificationContent = {
  kind: NotificationKind;
  channelId: NotificationChannelId;
  categoryIdentifier: string;
  title: string;
  body: string;
  data: {
    type: NotificationKind;
    url?: string;
    titleId?: string;
  };
};

export type WeeklyNotificationSlot = BuiltNotificationContent & {
  /** Expo WeeklyTriggerInput weekday: 1 = Sunday, 4 = Wednesday, 6 = Friday. */
  weekday: number;
  hour: number;
  minute: number;
};

type SupportedLang = 'en' | 'tr';

function resolveLang(language?: string | null): SupportedLang {
  return language?.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

function cleanTitle(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.length > 42 ? `${trimmed.slice(0, 41)}…` : trimmed;
}

/**
 * Picks an unwatched title from the user's watchlist, strongly preferring
 * items marked as `top` priority so nudges highlight movies they care about.
 */
export function selectHighlightPick(
  watchlist: readonly NotificationWatchlistPick[],
  seed = 0,
): { pick: NotificationWatchlistPick | null; unwatchedCount: number } {
  const unwatched = watchlist.filter((item) => !item.watchedAt && item.title.trim().length > 0);
  if (unwatched.length === 0) {
    return { pick: null, unwatchedCount: 0 };
  }
  const topPicks = unwatched.filter((item) => item.priority === 'top');
  const pool = topPicks.length > 0 ? topPicks : unwatched;
  const idx = Math.abs(seed) % pool.length;
  return { pick: pool[idx] ?? null, unwatchedCount: unwatched.length };
}

function pickVariant<T>(variants: readonly T[], seed: number): T {
  return variants[Math.abs(seed) % variants.length] as T;
}

export function buildMovieNightMessage(
  watchlist: readonly NotificationWatchlistPick[],
  language?: string | null,
  seed = 0,
): BuiltNotificationContent {
  const lang = resolveLang(language);
  const { pick } = selectHighlightPick(watchlist, seed);

  if (pick) {
    const name = cleanTitle(pick.title);
    const variants =
      lang === 'tr'
        ? [
            {
              title: `🍿 Mısır hazırsa: ${name}?`,
              body: `Cuma akşamı geldi, ${name} listende sırasını bekliyor. Bu gece başlıyor muyuz?`,
            },
            {
              title: `🎬 Bu akşamın yıldızı: ${name}`,
              body: `40 dakika menü gezmek yerine direkt ${name} açmaya ne dersin?`,
            },
            {
              title: `🔥 ${name} seni çağırıyor`,
              body: `Haftanın yorgunluğunu atma zamanı. ${name} için koltuğa kurul!`,
            },
          ]
        : [
            {
              title: `🍿 Popcorn check: ${name}?`,
              body: `Friday night called. ${name} has been waiting patiently on your list. Press play?`,
            },
            {
              title: `🎬 Tonight's main feature: ${name}`,
              body: `Skip the 40-minute menu scroll. ${name} is already queued up and ready.`,
            },
            {
              title: `🔥 ${name} is calling dibs on tonight`,
              body: `Long week? Good excuse to dim the lights and finally watch ${name}.`,
            },
          ];
    const chosen = pickVariant(variants, seed);
    return {
      kind: 'movie_night',
      channelId: NOTIFICATION_CHANNELS.movieNight,
      categoryIdentifier: 'flixy.movie_night',
      title: chosen.title,
      body: chosen.body,
      data: {
        type: 'movie_night',
        titleId: pick.titleId,
        url: '/(app)/watchlist-planner',
      },
    };
  }

  const fallback =
    lang === 'tr'
      ? [
          {
            title: '🎬 Cuma akşamı, sonsuz arama bitti',
            body: 'Beş hızlı kaydırmada bu gecenin filmini seçelim. Mısır senden, öneri bizden.',
          },
          {
            title: '🍿 Bu gece ne izlesem krizine son',
            body: 'Flixy kartlarını 30 saniye kaydır, bu akşam tam moduna göre bir film bulalım.',
          },
        ]
      : [
          {
            title: '🎬 Friday night, zero endless scrolling',
            body: "Five quick swipes and tonight's movie is locked in. You bring the snacks.",
          },
          {
            title: '🍿 Beat the what-to-watch deadlock',
            body: '30 seconds of swiping beats 30 minutes of trailer hunting. Ready for tonight?',
          },
        ];
  const chosen = pickVariant(fallback, seed);
  return {
    kind: 'movie_night',
    channelId: NOTIFICATION_CHANNELS.movieNight,
    categoryIdentifier: 'flixy.movie_night',
    title: chosen.title,
    body: chosen.body,
    data: {
      type: 'movie_night',
      url: '/(app)/(tabs)/deck',
    },
  };
}

export function buildWatchlistNudgeMessage(
  watchlist: readonly NotificationWatchlistPick[],
  language?: string | null,
  seed = 1,
): BuiltNotificationContent {
  const lang = resolveLang(language);
  const { pick, unwatchedCount } = selectHighlightPick(watchlist, seed);

  if (pick) {
    const name = cleanTitle(pick.title);
    const others = Math.max(0, unwatchedCount - 1);
    const variants =
      lang === 'tr'
        ? [
            {
              title: `👀 ${name} sana göz kırpıyor`,
              body:
                others > 0
                  ? `Listeye ekleyip unuttun, üstelik ${others} yapım daha sırada. Pazar akşamı onun hakkı!`
                  : 'Listeye ekleyip bıraktın. Pazar koltuğunda ona bir şans verme zamanı!',
            },
            {
              title: `🛋️ Pazar planı: ${name}`,
              body:
                others > 0
                  ? `İzleme listende ${unwatchedCount} yapım bekliyor. ${name} ile açılışı yapalım mı?`
                  : `${name} hâlâ izlenmeyi bekliyor. Battaniyeyi kap ve başla!`,
            },
          ]
        : [
            {
              title: `👀 ${name} is giving you the side-eye`,
              body:
                others > 0
                  ? `You saved it (+ ${others} more) and walked away. Sunday couch time is its moment.`
                  : 'You saved it and walked away. Sunday couch time is finally its moment.',
            },
            {
              title: `🛋️ Sunday couch draft: ${name}`,
              body:
                others > 0
                  ? `${unwatchedCount} titles are waiting on your list. Kick things off with ${name}?`
                  : `${name} is still waiting in the wings. Grab a blanket and press play.`,
            },
          ];
    const chosen = pickVariant(variants, seed);
    return {
      kind: 'watchlist_nudge',
      channelId: NOTIFICATION_CHANNELS.watchlist,
      categoryIdentifier: 'flixy.weekly_picks',
      title: chosen.title,
      body: chosen.body,
      data: {
        type: 'watchlist_nudge',
        titleId: pick.titleId,
        url: '/(app)/(tabs)/watchlist',
      },
    };
  }

  const emptyCopy =
    lang === 'tr'
      ? {
          title: '🎞️ İzleme listen boş kalmasın',
          body: 'Pazar akşamı birkaç kart kaydır, bir sonraki film gecen şimdiden hazır olsun.',
        }
      : {
          title: '🎞️ Your watchlist is looking lonely',
          body: 'Swipe a few cards this Sunday so your next movie night picks itself.',
        };
  return {
    kind: 'watchlist_nudge',
    channelId: NOTIFICATION_CHANNELS.watchlist,
    categoryIdentifier: 'flixy.weekly_picks',
    title: emptyCopy.title,
    body: emptyCopy.body,
    data: {
      type: 'watchlist_nudge',
      url: '/(app)/(tabs)/deck',
    },
  };
}

export function buildMidweekSparkMessage(
  watchlist: readonly NotificationWatchlistPick[],
  language?: string | null,
  seed = 2,
): BuiltNotificationContent {
  const lang = resolveLang(language);
  const { unwatchedCount } = selectHighlightPick(watchlist, seed);
  const hasWatchlist = unwatchedCount >= 2;

  const variants =
    lang === 'tr'
      ? hasWatchlist
        ? [
            {
              title: '🎲 Karar veremiyor musun? Ruleti çevir',
              body: `Listendeki ${unwatchedCount} yapımdan birini şansa bırak. Çarşamba akşamı sürpriz olsun!`,
            },
            {
              title: '⚡ Hafta ortası hızlı tur',
              body: '30 saniyede 5 yeni kart kaydır, zevk motoru sana taze cevherler çıkarsın.',
            },
          ]
        : [
            {
              title: '⚡ Hafta ortası film keşfi',
              body: '30 saniye kaydır, algoritmayı besle, bu akşam beklenmedik bir favori yakala.',
            },
            {
              title: '🎯 1 dakikada yeni bir favori bul',
              body: 'Sıradan önerilerden sıkıldıysan yeni kartlar seni bekliyor.',
            },
          ]
      : hasWatchlist
        ? [
            {
              title: "🎲 Can't decide? Spin the Flixy Roulette",
              body: `Let fate pick from the ${unwatchedCount} titles on your list. Mid-week wild card!`,
            },
            {
              title: '⚡ Mid-week 30-second swipe sprint',
              body: 'Rate 5 fresh cards and unlock sharper picks for the weekend.',
            },
          ]
        : [
            {
              title: '⚡ Mid-week movie spark',
              body: '30 seconds of swiping beats 30 minutes of trailer scrolling. Ready for a wild card?',
            },
            {
              title: '🎯 Find a hidden gem in 60 seconds',
              body: 'Fresh cards are stacked in your deck and tuned to your taste.',
            },
          ];

  const chosen = pickVariant(variants, seed);
  return {
    kind: 'midweek_spark',
    channelId: NOTIFICATION_CHANNELS.taste,
    categoryIdentifier: 'flixy.new_for_you',
    title: chosen.title,
    body: chosen.body,
    data: {
      type: 'midweek_spark',
      url: hasWatchlist ? '/(app)/(tabs)/watchlist' : '/(app)/(tabs)/deck',
    },
  };
}

/**
 * Composes the weekly notification schedule based on the user's enabled
 * categories. Times are friendly evening hours (never 3 AM install timestamps).
 */
export function buildWeeklyNotificationPlan(options: {
  categories: NotificationCategoryPrefs;
  watchlist: readonly NotificationWatchlistPick[];
  language?: string | null;
  seed?: number;
}): WeeklyNotificationSlot[] {
  const { categories, watchlist, language, seed = 0 } = options;
  const slots: WeeklyNotificationSlot[] = [];

  // Friday 19:30 — Movie Night kickoff (weekday 6 = Friday in Expo WeeklyTriggerInput)
  if (categories.movieNight) {
    slots.push({
      ...buildMovieNightMessage(watchlist, language, seed),
      weekday: 6,
      hour: 19,
      minute: 30,
    });
  }

  // Sunday 18:00 — Watchlist nudge (weekday 1 = Sunday)
  if (categories.watchlistNudge) {
    slots.push({
      ...buildWatchlistNudgeMessage(watchlist, language, seed + 1),
      weekday: 1,
      hour: 18,
      minute: 0,
    });
  }

  // Wednesday 20:00 — Mid-week spark / roulette (weekday 4 = Wednesday)
  if (categories.midweekSpark) {
    slots.push({
      ...buildMidweekSparkMessage(watchlist, language, seed + 2),
      weekday: 4,
      hour: 20,
      minute: 0,
    });
  }

  return slots;
}

/**
 * Generates an instant fun preview notification (used by Settings > "Send a
 * preview notification") cycling through all three notification vibes.
 */
export function buildPreviewNotification(options: {
  watchlist: readonly NotificationWatchlistPick[];
  language?: string | null;
  seed?: number;
}): BuiltNotificationContent {
  const { watchlist, language, seed = Math.floor(Date.now() / 1000) } = options;
  const pickers = [
    () => buildMovieNightMessage(watchlist, language, seed),
    () => buildWatchlistNudgeMessage(watchlist, language, seed),
    () => buildMidweekSparkMessage(watchlist, language, seed),
  ];
  const base = pickVariant(pickers, seed)();
  return {
    ...base,
    kind: 'preview',
    channelId: NOTIFICATION_CHANNELS.movieNight,
    data: {
      ...base.data,
      type: 'preview',
    },
  };
}
