import { scrubSentryBreadcrumb, scrubSentryEvent } from '../scrub';

describe('sentry scrub', () => {
  it('removes api_key from urls and Authorization headers', () => {
    const b = scrubSentryBreadcrumb({
      category: 'fetch',
      data: {
        url: 'https://api.themoviedb.org/3/movie/1?language=en&api_key=SECRET&x=1',
        headers: { Authorization: 'Bearer abc.def' },
      },
    });
    expect(JSON.stringify(b)).not.toContain('SECRET');
    expect(JSON.stringify(b)).not.toContain('abc.def');
    expect((b.data as { url: string }).url).toContain('x=1');
  });

  it('scrubs events (message + request url)', () => {
    const e = scrubSentryEvent({
      message: 'fail ?api_key=SECRET',
      request: { url: 'https://a/b?api_key=SECRET' },
    });
    expect(JSON.stringify(e)).not.toContain('SECRET');
  });
});
