jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
  },
}));

jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => '00000000-0000-4000-a000-000000000001'),
}));

jest.mock('../../../lib/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('../../../lib/supabase', () => ({
  isSupabaseConfigured: false,
  supabase: {
    auth: {
      getSession: jest.fn(),
      onAuthStateChange: jest.fn(),
      signOut: jest.fn(),
    },
  },
}));

import { __schemas, mergeGenreCatalogue, mergeServiceCatalogue } from '../hooks';

describe('onboarding preference schema', () => {
  it('accepts local-first user ids used by anonymous and email sessions', () => {
    const base = {
      selected_services: ['netflix'],
      selected_genres: ['action', 'drama', 'thriller'],
      notifications_enabled: false,
      onboarding_completed_at: null,
      cold_start_completed_at: null,
      updated_at: '2026-06-20T00:00:00.000Z',
    };

    expect(__schemas.PrefsRowSchema.parse({ user_id: 'anon', ...base }).user_id).toBe('anon');
    expect(__schemas.PrefsRowSchema.parse({ user_id: 'user-qa@flixy.app', ...base }).user_id).toBe(
      'user-qa@flixy.app',
    );
  });
});

describe('catalogue merge', () => {
  it('keeps only region-available services the client can map, ordered by rank', () => {
    const out = mergeServiceCatalogue(
      [
        { id: 'hulu', name: 'Hulu', regions: ['US'], display_rank: 60 },
        { id: 'netflix', name: 'Netflix', regions: ['US', 'TR'], display_rank: 10 },
        // BluTV has no current TMDB provider, so it stays hidden.
        { id: 'blutv', name: 'BluTV', regions: ['US'], display_rank: 90 },
      ],
      'US',
    );
    expect(out.map((s) => s.id)).toEqual(['netflix', 'hulu']);
    expect(
      mergeServiceCatalogue([{ id: 'hulu', name: 'Hulu', regions: ['US'], display_rank: 1 }], 'TR'),
    ).toEqual([]);
  });

  it('drops genres without a local label/TMDB mapping', () => {
    const out = mergeGenreCatalogue([
      { id: 'drama', display_rank: 70 },
      { id: 'not_a_genre', display_rank: 160 },
      { id: 'action', display_rank: 10 },
    ]);
    expect(out.map((g) => g.id)).toEqual(['action', 'drama']);
  });
});
