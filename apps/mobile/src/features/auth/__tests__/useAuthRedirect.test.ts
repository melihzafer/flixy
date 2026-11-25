const replace = jest.fn();
let sessionState: { data?: { session: unknown; isAnonymous: boolean }; isLoading: boolean };

jest.mock('expo-router', () => ({ router: { replace: (...a: unknown[]) => replace(...a) } }));
jest.mock('../useSession', () => ({ useSession: () => sessionState }));
jest.mock('react', () => ({ useEffect: (fn: () => void) => fn() }));

import { useAuthRedirect } from '../useAuthRedirect';

describe('useAuthRedirect', () => {
  beforeEach(() => replace.mockClear());

  it('does nothing while loading', () => {
    sessionState = { isLoading: true, data: { session: {}, isAnonymous: false } };
    useAuthRedirect();
    expect(replace).not.toHaveBeenCalled();
  });

  it('does nothing without a session', () => {
    sessionState = { isLoading: false, data: { session: null, isAnonymous: false } };
    useAuthRedirect();
    expect(replace).not.toHaveBeenCalled();
  });

  it('keeps anonymous users on auth screens', () => {
    sessionState = { isLoading: false, data: { session: {}, isAnonymous: true } };
    useAuthRedirect();
    expect(replace).not.toHaveBeenCalled();
  });

  it('redirects real sessions home', () => {
    sessionState = { isLoading: false, data: { session: {}, isAnonymous: false } };
    useAuthRedirect();
    expect(replace).toHaveBeenCalledWith('/');
  });
});
