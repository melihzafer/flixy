/**
 * SET-22: sifre degisikligi mevcut sifreyi yeniden dogrular; recovery oturumunda sormaz.
 */
const mockGetSession = jest.fn();
const mockSignIn = jest.fn();
const mockUpdateUser = jest.fn();

jest.mock('../../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: (...a: unknown[]) => mockGetSession(...a),
      signInWithPassword: (...a: unknown[]) => mockSignIn(...a),
      updateUser: (...a: unknown[]) => mockUpdateUser(...a),
      onAuthStateChange: jest.fn(),
    },
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => 'n') }));
jest.mock('expo-constants', () => ({ expoConfig: { extra: {} } }));
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: jest.fn(),
  maybeCompleteAuthSession: jest.fn(),
}));
jest.mock('../../../lib/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
let mockRecovery = false;
jest.mock('../useSession', () => ({
  setLocalSession: jest.fn(),
  authQueryKeys: { session: ['auth', 'session'] },
  useSession: () => ({ data: null }),
  isPasswordRecoverySession: () => mockRecovery,
  clearPasswordRecoverySession: () => {
    mockRecovery = false;
  },
}));
jest.mock('@tanstack/react-query', () => {
  const actual = jest.requireActual('@tanstack/react-query');
  return { ...actual, useMutation: (opts: unknown) => opts };
});

import { hasPasswordIdentity, useChangePassword } from '../hooks';

function run(input: unknown) {
  const opts = useChangePassword() as unknown as { mutationFn: (i: unknown) => Promise<void> };
  return opts.mutationFn(input);
}

const emailUser = {
  id: 'u1',
  email: 'a@b.co',
  is_anonymous: false,
  app_metadata: { provider: 'email', providers: ['email'] },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRecovery = false;
  mockGetSession.mockResolvedValue({ data: { session: { user: emailUser } } });
  mockSignIn.mockResolvedValue({ error: null });
  mockUpdateUser.mockResolvedValue({ error: null });
});

test('re-authenticates with the current password before updating', async () => {
  await run({ currentPassword: 'oldpass123', password: 'newpass123' });
  expect(mockSignIn).toHaveBeenCalledWith({ email: 'a@b.co', password: 'oldpass123' });
  expect(mockUpdateUser).toHaveBeenCalledWith({ password: 'newpass123' });
});

test('wrong current password never reaches updateUser', async () => {
  mockSignIn.mockResolvedValue({ error: { name: 'AuthApiError', status: 400 } });
  await expect(run({ currentPassword: 'nope', password: 'newpass123' })).rejects.toMatchObject({
    name: 'AuthError',
  });
  expect(mockUpdateUser).not.toHaveBeenCalled();
});

test('missing current password is rejected for password accounts', async () => {
  await expect(run({ password: 'newpass123' })).rejects.toMatchObject({ name: 'AuthError' });
  expect(mockSignIn).not.toHaveBeenCalled();
  expect(mockUpdateUser).not.toHaveBeenCalled();
});

test('recovery session skips the current-password check', async () => {
  mockRecovery = true;
  await run({ password: 'newpass123' });
  expect(mockSignIn).not.toHaveBeenCalled();
  expect(mockUpdateUser).toHaveBeenCalledWith({ password: 'newpass123' });
});

test('hasPasswordIdentity is false for Google-only users', () => {
  expect(hasPasswordIdentity(emailUser as never)).toBe(true);
  expect(
    hasPasswordIdentity({ app_metadata: { provider: 'google', providers: ['google'] } } as never),
  ).toBe(false);
});
