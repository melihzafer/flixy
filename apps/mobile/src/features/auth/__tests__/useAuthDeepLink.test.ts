const completeMock = jest.fn();
const remove = jest.fn();
let listener: ((e: { url: string }) => void) | null = null;
let initialUrl: string | null = null;
let cleanup: (() => void) | undefined;

jest.mock('expo-linking', () => ({
  getInitialURL: jest.fn(async () => initialUrl),
  addEventListener: jest.fn((_: string, cb: (e: { url: string }) => void) => {
    listener = cb;
    return { remove };
  }),
}));
jest.mock('../oauthCallback', () => ({
  completeOAuthCallbackUrl: (...a: unknown[]) => completeMock(...a),
}));
jest.mock('../../../lib/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn() } }));
jest.mock('react', () => ({
  useEffect: (fn: () => (() => void) | undefined) => {
    cleanup = fn();
  },
}));

import { useAuthDeepLink } from '../useAuthDeepLink';

const flush = () => new Promise((r) => setImmediate(r));

describe('useAuthDeepLink', () => {
  beforeEach(() => {
    completeMock.mockReset().mockResolvedValue({ handled: true, flow: 'oauth' });
    remove.mockClear();
    listener = null;
    initialUrl = null;
  });

  it('handles the cold-start URL', async () => {
    initialUrl = 'flixy://auth/callback?code=abc';
    useAuthDeepLink();
    await flush();
    expect(completeMock).toHaveBeenCalledWith(initialUrl, 'deep_link');
  });

  it('ignores a missing initial URL', async () => {
    useAuthDeepLink();
    await flush();
    expect(completeMock).not.toHaveBeenCalled();
  });

  it('handles warm URLs and swallows callback errors', async () => {
    useAuthDeepLink();
    completeMock.mockRejectedValueOnce(new Error('boom'));
    listener?.({ url: 'flixy://auth/callback?code=x' });
    await flush();
    expect(completeMock).toHaveBeenCalledWith('flixy://auth/callback?code=x', 'deep_link');
  });

  it('removes the listener on cleanup', () => {
    useAuthDeepLink();
    cleanup?.();
    expect(remove).toHaveBeenCalled();
  });
});
