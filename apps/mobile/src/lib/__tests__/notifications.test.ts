const setNotificationHandler = jest.fn();
const setNotificationChannelAsync = jest.fn(async (_id: string, _channel: unknown) => ({}));
const setNotificationCategoryAsync = jest.fn(async (_id: string, _actions: unknown) => ({}));
const getPermissionsAsync = jest.fn();
const requestPermissionsAsync = jest.fn();
const getAllScheduledNotificationsAsync = jest.fn();
const cancelScheduledNotificationAsync = jest.fn(async (_id: string) => undefined);
const scheduleNotificationAsync = jest.fn(async (_input: unknown) => 'sched-id');
const getExpoPushTokenAsync = jest.fn(async (_opts?: unknown) => ({
  data: 'ExponentPushToken[abc123]',
}));

const upsertMock = jest.fn(async (_row: unknown, _opts?: unknown) => ({ error: null }));
const updateIsMock = jest.fn(async (_col: string, _val: unknown) => ({ error: null }));
const updateEqMock = jest.fn((_col: string, _val: string) => ({ is: updateIsMock }));
const updateMock = jest.fn((_patch: unknown) => ({ eq: updateEqMock }));

let platformOS = 'android';
let executionEnvironment = 'bare';

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return platformOS;
    },
  },
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get executionEnvironment() {
      return executionEnvironment;
    },
    expoConfig: {
      extra: {
        eas: { projectId: 'eas-project-123' },
      },
    },
  },
  ExecutionEnvironment: { StoreClient: 'storeClient', Bare: 'bare' },
}));

jest.mock('expo-notifications', () => ({
  setNotificationHandler: (...args: unknown[]) => setNotificationHandler(...args),
  setNotificationChannelAsync: (id: string, channel: unknown) =>
    setNotificationChannelAsync(id, channel),
  setNotificationCategoryAsync: (id: string, actions: unknown) =>
    setNotificationCategoryAsync(id, actions),
  getPermissionsAsync: (...args: unknown[]) => getPermissionsAsync(...args),
  requestPermissionsAsync: (...args: unknown[]) => requestPermissionsAsync(...args),
  getAllScheduledNotificationsAsync: (...args: unknown[]) =>
    getAllScheduledNotificationsAsync(...args),
  cancelScheduledNotificationAsync: (id: string) => cancelScheduledNotificationAsync(id),
  scheduleNotificationAsync: (input: unknown) => scheduleNotificationAsync(input),
  getExpoPushTokenAsync: (opts?: unknown) => getExpoPushTokenAsync(opts),
  AndroidImportance: { HIGH: 4, DEFAULT: 3 },
  AndroidNotificationVisibility: { PUBLIC: 1 },
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  SchedulableTriggerInputTypes: { WEEKLY: 'weekly', TIME_INTERVAL: 'timeInterval' },
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

jest.mock('../logger', () => ({ logger: { info: jest.fn(), warn: jest.fn() } }));
jest.mock('../../i18n', () => ({ __esModule: true, default: { language: 'tr' } }));
jest.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: () => ({
      upsert: (row: unknown, opts?: unknown) => upsertMock(row, opts),
      update: (patch: unknown) => updateMock(patch),
    }),
  },
}));

import { NOTIFICATION_CHANNELS } from '../../features/notifications/notificationCopy';
import {
  __resetNotificationsStateForTests,
  cancelAllFlixyNotifications,
  disablePushTokensForUser,
  requestPushPermissionAndRegister,
  sendFunPreviewNotification,
  syncScheduledNotifications,
} from '../notifications';

describe('Android notifications engine', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    __resetNotificationsStateForTests();
    platformOS = 'android';
    executionEnvironment = 'bare';
    getPermissionsAsync.mockResolvedValue({ granted: false, status: 'undetermined' });
    requestPermissionsAsync.mockResolvedValue({ granted: true, status: 'granted' });
    getAllScheduledNotificationsAsync.mockResolvedValue([]);
  });

  it('creates all 3 Android notification channels BEFORE requesting permission and persists push token', async () => {
    const order: string[] = [];
    setNotificationChannelAsync.mockImplementation(async (id: string) => {
      order.push(`channel:${id}`);
      return {};
    });
    requestPermissionsAsync.mockImplementation(async () => {
      order.push('requestPermissions');
      return { granted: true, status: 'granted' };
    });

    const token = await requestPushPermissionAndRegister('user-1');

    expect(token).toBe('ExponentPushToken[abc123]');
    expect(order.slice(0, 3)).toEqual([
      `channel:${NOTIFICATION_CHANNELS.movieNight}`,
      `channel:${NOTIFICATION_CHANNELS.watchlist}`,
      `channel:${NOTIFICATION_CHANNELS.taste}`,
    ]);
    expect(order[3]).toBe('requestPermissions');
    expect(getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'eas-project-123' });
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'user-1',
        token: 'ExponentPushToken[abc123]',
        platform: 'android',
        disabled_at: null,
      }),
      { onConflict: 'user_id,token' },
    );
  });

  it('schedules weekly notifications with Android channelId and cancels stale Flixy ones only', async () => {
    getAllScheduledNotificationsAsync.mockResolvedValue([
      { identifier: 'old-flixy', content: { data: { type: 'watchlist_reminder' } } },
      { identifier: 'other-app', content: { data: { type: 'custom_other' } } },
    ]);

    const ids = await syncScheduledNotifications({
      categories: { movieNight: true, watchlistNudge: true, midweekSpark: false },
      watchlist: [],
      language: 'tr',
      seed: 0,
    });

    expect(cancelScheduledNotificationAsync).toHaveBeenCalledWith('old-flixy');
    expect(cancelScheduledNotificationAsync).not.toHaveBeenCalledWith('other-app');
    expect(ids).toHaveLength(2);
    expect(scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({ sound: 'default', color: '#FF4D1C' }),
        trigger: expect.objectContaining({
          type: 'weekly',
          weekday: 6,
          hour: 19,
          minute: 30,
          channelId: NOTIFICATION_CHANNELS.movieNight,
        }),
      }),
    );
  });

  it('cancels all managed notifications and disables push tokens when turned off', async () => {
    getAllScheduledNotificationsAsync.mockResolvedValue([
      { identifier: 'n1', content: { data: { type: 'movie_night' } } },
      { identifier: 'n2', content: { data: { type: 'midweek_spark' } } },
    ]);

    await cancelAllFlixyNotifications();
    await disablePushTokensForUser('user-1');

    expect(cancelScheduledNotificationAsync).toHaveBeenCalledTimes(2);
    expect(updateEqMock).toHaveBeenCalledWith('user_id', 'user-1');
  });

  it('schedules a 3-second fun preview notification on Android', async () => {
    getPermissionsAsync.mockResolvedValue({ granted: true, status: 'granted' });
    const res = await sendFunPreviewNotification({ watchlist: [], language: 'tr', seed: 0 });

    expect(res.delivered).toBe(true);
    expect(scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        trigger: expect.objectContaining({
          type: 'timeInterval',
          seconds: 3,
          repeats: false,
          channelId: NOTIFICATION_CHANNELS.movieNight,
        }),
      }),
    );
  });

  it('returns preview content without calling native module on web', async () => {
    platformOS = 'web';
    const res = await sendFunPreviewNotification({ watchlist: [], language: 'en', seed: 0 });
    expect(res.delivered).toBe(false);
    expect(res.content.title.length).toBeGreaterThan(0);
    expect(scheduleNotificationAsync).not.toHaveBeenCalled();
  });
});
