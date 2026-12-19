jest.mock('expo-constants', () => ({
  expoConfig: {
    extra: {
      tmdbApiKey: 'test-key',
    },
  },
}));

import { discoverTmdbTitles, fetchTmdbTitle, mapTmdbToTitle } from '../tmdb';

describe('TMDB request reliability', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('attaches an abort signal to external requests', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        id: 123,
        title: 'Test title',
        genres: [],
      }),
    } as Response);

    await fetchTmdbTitle(123, 'movie');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('uses a YouTube teaser when a title has no official trailer', () => {
    const title = mapTmdbToTitle(
      {
        id: 456,
        title: 'Teaser title',
        genres: [],
        videos: {
          results: [{ type: 'Teaser', site: 'YouTube', key: 'teaser-key' }],
        },
      },
      'movie',
    );

    expect(title.trailerKey).toBe('teaser-key');
  });
});

describe('TMDB auth and 429 handling', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('retries 429 honouring Retry-After and then succeeds', async () => {
    jest.useFakeTimers();
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        statusText: 'Too Many',
        headers: { get: () => '1' },
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: 9, title: 'T', genres: [] }),
      } as Response);
    const p = fetchTmdbTitle(9, 'movie');
    await jest.advanceTimersByTimeAsync(1100);
    await p;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });
});

describe('discoverTmdbTitles service filtering (STAB-39)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('queries per provider and tags availability only with the matched service', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input));
      const provider = url.searchParams.get('with_watch_providers');
      // Netflix and Prime each query an OR-list of their regional/tier ids.
      const id = provider === '8|1796' ? 1 : 2;
      return {
        ok: true,
        json: async () => ({ results: [{ id, title: `T${id}`, genre_ids: [], popularity: id }] }),
      } as Response;
    });

    const titles = await discoverTmdbTitles({
      kinds: ['movie'],
      serviceIds: ['netflix', 'prime_video'],
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      fetchMock.mock.calls.map((call) =>
        new URL(String(call[0])).searchParams.get('with_watch_providers'),
      ),
    ).toContain('9|119|2100');
    expect(titles).toHaveLength(2);
    for (const title of titles) expect(title.availability).toHaveLength(1);
    const byService = titles.map((t) => t.availability[0]?.serviceId).sort();
    expect(byService).toEqual(['netflix', 'prime_video']);
  });
});
