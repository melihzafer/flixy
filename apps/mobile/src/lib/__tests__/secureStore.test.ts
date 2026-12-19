/**
 * secureStore adapter: native chunking round-trip + cleanup (expo-secure-store mocked).
 */

const mockStore = new Map<string, string>();

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 'after-first-unlock',
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockStore.set(key, value);
  }),
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockStore.delete(key);
  }),
}));

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

import { secureStoreAdapter } from '../secureStore';

beforeEach(() => {
  mockStore.clear();
});

describe('secureStoreAdapter (native)', () => {
  it('stores small values under a single key', async () => {
    await secureStoreAdapter.setItem('k', 'hello');
    expect(mockStore.get('k')).toBe('hello');
    expect(await secureStoreAdapter.getItem('k')).toBe('hello');
  });

  it('returns null for missing keys', async () => {
    expect(await secureStoreAdapter.getItem('missing')).toBeNull();
  });

  it('chunks large values and stitches them back', async () => {
    const big = 'x'.repeat(1800 * 2 + 50);
    await secureStoreAdapter.setItem('big', big);
    expect(mockStore.get('big.__chunks')).toBe('3');
    expect(await secureStoreAdapter.getItem('big')).toBe(big);
  });

  it('returns null when a chunk is missing', async () => {
    await secureStoreAdapter.setItem('big', 'y'.repeat(4000));
    mockStore.delete('big.1');
    expect(await secureStoreAdapter.getItem('big')).toBeNull();
  });

  it('removes every chunk and the index on removeItem', async () => {
    await secureStoreAdapter.setItem('big', 'z'.repeat(4000));
    await secureStoreAdapter.removeItem('big');
    expect(mockStore.size).toBe(0);
  });

  it('clears a stale chunked layout when overwriting with a small value', async () => {
    await secureStoreAdapter.setItem('k', 'a'.repeat(4000));
    await secureStoreAdapter.setItem('k', 'small');
    expect(mockStore.get('k')).toBe('small');
    expect(mockStore.has('k.__chunks')).toBe(false);
    expect(mockStore.has('k.0')).toBe(false);
    expect(await secureStoreAdapter.getItem('k')).toBe('small');
  });
});
