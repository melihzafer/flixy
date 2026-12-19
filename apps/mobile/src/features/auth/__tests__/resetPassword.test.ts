/**
 * AUTH-01: Supabase modunda sifre sifirlama/degistirme gercekten calismali.
 * - Oturum varsa updateUser({password}) cagrilir -> 'updated'.
 * - Oturum yoksa sadece e-posta gonderilir -> 'email_sent' (basari mesaji gosterilmez).
 */
const mockGetSession = jest.fn();
const mockUpdateUser = jest.fn();
const mockResetForEmail = jest.fn();

jest.mock('../../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: (...a: unknown[]) => mockGetSession(...a),
      updateUser: (...a: unknown[]) => mockUpdateUser(...a),
      resetPasswordForEmail: (...a: unknown[]) => mockResetForEmail(...a),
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
jest.mock('../useSession', () => ({
  setLocalSession: jest.fn(),
  authQueryKeys: { session: ['auth', 'session'] },
  useSession: () => ({ data: null }),
}));

import { useResetPassword } from '../hooks';

// useMutation'in options'ini yakalayip MutationObserver ile calistiriyoruz (renderer gerekmez).
jest.mock('@tanstack/react-query', () => {
  const actual = jest.requireActual('@tanstack/react-query');
  return { ...actual, useMutation: (opts: unknown) => opts };
});

function run(inputValue: unknown) {
  const opts = useResetPassword() as unknown as {
    mutationFn: (i: unknown) => Promise<string>;
  };
  return opts.mutationFn(inputValue);
}

const input = { email: 'a@b.co', password: 'Passw0rd!x', confirmPassword: 'Passw0rd!x' };

beforeEach(() => {
  jest.clearAllMocks();
  mockUpdateUser.mockResolvedValue({ error: null });
  mockResetForEmail.mockResolvedValue({ error: null });
});

test('updates the password when a real session exists', async () => {
  mockGetSession.mockResolvedValue({
    data: { session: { user: { id: 'u1', is_anonymous: false } } },
  });
  await expect(run(input)).resolves.toBe('updated');
  expect(mockUpdateUser).toHaveBeenCalledWith({ password: 'Passw0rd!x' });
  expect(mockResetForEmail).not.toHaveBeenCalled();
});

test('only sends the email when there is no session (never claims updated)', async () => {
  mockGetSession.mockResolvedValue({ data: { session: null } });
  await expect(run(input)).resolves.toBe('email_sent');
  expect(mockUpdateUser).not.toHaveBeenCalled();
  expect(mockResetForEmail).toHaveBeenCalled();
});

test('surfaces updateUser errors instead of success', async () => {
  mockGetSession.mockResolvedValue({
    data: { session: { user: { id: 'u1', is_anonymous: false } } },
  });
  mockUpdateUser.mockResolvedValue({ error: new Error('weak password') });
  await expect(run(input)).rejects.toThrow('weak password');
});
