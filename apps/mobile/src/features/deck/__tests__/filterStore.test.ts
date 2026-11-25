const storage = new Map<string, string>();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => storage.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      storage.set(k, v);
    }),
    removeItem: jest.fn(async (k: string) => {
      storage.delete(k);
    }),
  },
}));

import { useDeckFilters } from '../filterStore';

const get = () => useDeckFilters.getState();
const flush = () => new Promise((r) => setImmediate(r));

describe('useDeckFilters', () => {
  beforeEach(() => get().reset());

  it('starts with forYou on and both kinds', () => {
    expect(get().forYou).toBe(true);
    expect(get().kinds).toEqual(['movie', 'tv']);
    expect(get().blindDate).toBe(false);
  });

  it('never lets the last kind be toggled off', () => {
    get().toggleKind('tv');
    expect(get().kinds).toEqual(['movie']);
    get().toggleKind('movie');
    expect(get().kinds).toEqual(['movie']);
    get().toggleKind('tv');
    expect(get().kinds).toEqual(['movie', 'tv']);
  });

  it('applies a complete draft in one update and resets to defaults', () => {
    get().apply({ ...get(), genres: ['18'], minYear: 2000, maxYear: 2020, forYou: false });
    expect(get().genres).toEqual(['18']);
    expect(get().minYear).toBe(2000);
    expect(get().forYou).toBe(false);
    get().reset();
    expect(get().genres).toBeNull();
    expect(get().forYou).toBe(true);
  });

  it('sets runtime and years and toggles blind date', () => {
    get().setRuntime(60, 120);
    get().setYears(1990, null);
    get().toggleBlindDate();
    expect(get()).toMatchObject({
      minRuntime: 60,
      maxRuntime: 120,
      minYear: 1990,
      maxYear: null,
      blindDate: true,
    });
  });

  it('persists only data fields, not actions', async () => {
    get().setCountry('TR');
    await flush();
    const raw = storage.get('flixy.deck_filters.v2');
    expect(raw).toBeDefined();
    const saved = JSON.parse(raw as string);
    expect(saved.version).toBe(2);
    expect(saved.state.country).toBe('TR');
    expect(saved.state.reset).toBeUndefined();
  });
});
