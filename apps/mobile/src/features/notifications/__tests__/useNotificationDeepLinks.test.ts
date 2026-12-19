const push = jest.fn();
const remove = jest.fn();
const clearLast = jest.fn();
let lastResponse: unknown = null;
let listener: ((r: unknown) => void) | null = null;
let cleanup: (() => void) | undefined;
let platformOS = 'android';
let executionEnvironment = 'bare';

jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => push(...a) } }));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get executionEnvironment() {
      return executionEnvironment;
    },
  },
  ExecutionEnvironment: { StoreClient: 'storeClient', Bare: 'bare' },
}));
jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return platformOS;
    },
  },
}));
jest.mock('expo-notifications', () => ({
  getLastNotificationResponseAsync: jest.fn(async () => lastResponse),
  clearLastNotificationResponseAsync: (...a: unknown[]) => clearLast(...a),
  addNotificationResponseReceivedListener: jest.fn((cb: (r: unknown) => void) => {
    listener = cb;
    return { remove };
  }),
}));
jest.mock('../../../lib/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn() } }));
jest.mock('react', () => ({
  useEffect: (fn: () => (() => void) | undefined) => {
    cleanup = fn();
  },
}));

import { isSafeNotificationUrl, useNotificationDeepLinks } from '../useNotificationDeepLinks';

const UUID = '123e4567-e89b-42d3-a456-426614174000';
const flush = () => new Promise((r) => setImmediate(r));
let seq = 0;
const resp = (data: Record<string, unknown> | undefined, identifier?: string) => ({
  notification: { request: { identifier, content: { data } } },
});
const uid = () => `notif-${++seq}`;

describe('isSafeNotificationUrl', () => {
  it('accepts in-app (app) routes', () => {
    expect(isSafeNotificationUrl('/(app)/(tabs)/watchlist')).toBe(true);
    expect(isSafeNotificationUrl('/(app)/settings')).toBe(true);
  });

  it('rejects non-strings, other groups, traversal and long urls', () => {
    expect(isSafeNotificationUrl(undefined)).toBe(false);
    expect(isSafeNotificationUrl(42)).toBe(false);
    expect(isSafeNotificationUrl('/(auth)/sign-in')).toBe(false);
    expect(isSafeNotificationUrl('https://evil.example')).toBe(false);
    expect(isSafeNotificationUrl('/(app)/../(auth)/x')).toBe(false);
    expect(isSafeNotificationUrl(`/(app)/${'a'.repeat(200)}`)).toBe(false);
  });
});

describe('useNotificationDeepLinks', () => {
  beforeEach(() => {
    push.mockClear();
    remove.mockClear();
    clearLast.mockReset().mockResolvedValue(undefined);
    lastResponse = null;
    listener = null;
    cleanup = undefined;
    platformOS = 'android';
    executionEnvironment = 'bare';
  });

  it('does nothing on web', async () => {
    platformOS = 'web';
    useNotificationDeepLinks();
    await flush();
    expect(listener).toBeNull();
    expect(cleanup).toBeUndefined();
  });

  it('does nothing in Expo Go', async () => {
    executionEnvironment = 'storeClient';
    useNotificationDeepLinks();
    await flush();
    expect(listener).toBeNull();
  });

  it('routes a cold-start titleId and clears the last response', async () => {
    lastResponse = resp({ titleId: UUID }, uid());
    useNotificationDeepLinks();
    await flush();
    expect(push).toHaveBeenCalledWith({ pathname: '/(app)/title/[id]', params: { id: UUID } });
    expect(clearLast).toHaveBeenCalled();
  });

  it('routes warm taps with a safe url', async () => {
    useNotificationDeepLinks();
    await flush();
    listener?.(resp({ url: '/(app)/(tabs)/watchlist' }, uid()));
    expect(push).toHaveBeenCalledWith('/(app)/(tabs)/watchlist');
  });

  it('normalizes legacy /(app)/watchlist deep links to the watchlist tab', async () => {
    useNotificationDeepLinks();
    await flush();
    listener?.(resp({ url: '/(app)/watchlist' }, uid()));
    expect(push).toHaveBeenCalledWith('/(app)/(tabs)/watchlist');
  });

  it('ignores dismiss action button taps', async () => {
    useNotificationDeepLinks();
    await flush();
    listener?.({
      actionIdentifier: 'dismiss',
      ...resp({ url: '/(app)/(tabs)/watchlist' }, uid()),
    });
    expect(push).not.toHaveBeenCalled();
  });

  it('rejects a non-uuid titleId and unsafe urls', async () => {
    useNotificationDeepLinks();
    await flush();
    listener?.(resp({ titleId: 'not-a-uuid' }, uid()));
    listener?.(resp({ url: '/(auth)/sign-in' }, uid()));
    listener?.(resp({ url: 'https://evil.example' }, uid()));
    expect(push).not.toHaveBeenCalled();
  });

  it('ignores payloads without data', async () => {
    useNotificationDeepLinks();
    await flush();
    listener?.(resp(undefined, uid()));
    expect(push).not.toHaveBeenCalled();
  });

  it('dedupes repeated deliveries of the same identifier', async () => {
    useNotificationDeepLinks();
    await flush();
    const id = uid();
    listener?.(resp({ titleId: UUID }, id));
    listener?.(resp({ titleId: UUID }, id));
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('swallows router errors', async () => {
    push.mockImplementationOnce(() => {
      throw new Error('nav');
    });
    useNotificationDeepLinks();
    await flush();
    expect(() => listener?.(resp({ titleId: UUID }, uid()))).not.toThrow();
  });

  it('removes the subscription on cleanup', async () => {
    useNotificationDeepLinks();
    await flush();
    cleanup?.();
    expect(remove).toHaveBeenCalled();
  });
});
