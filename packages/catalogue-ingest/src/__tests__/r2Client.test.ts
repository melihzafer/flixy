import { createR2ObjectWriter } from '../r2Client';

describe('R2 object writer (aws4fetch)', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('PUTs a signed object with encoded key and headers', async () => {
    const calls: Request[] = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(new Request(input as string, init));
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    const writer = createR2ObjectWriter({
      endpoint: 'https://acct.r2.cloudflarestorage.com/',
      accessKeyId: 'AKIDEXAMPLE',
      secretAccessKey: 'secret',
    });
    await writer.putObject({
      bucket: 'bucket',
      key: 'catalogue/titles/movie/1 2.json.gz',
      body: 'x',
      contentType: 'application/json',
      contentEncoding: 'gzip',
      cacheControl: 'public, max-age=3600',
    });

    expect(calls).toHaveLength(1);
    const req = calls[0] as Request;
    expect(req.method).toBe('PUT');
    expect(req.url).toBe(
      'https://acct.r2.cloudflarestorage.com/bucket/catalogue/titles/movie/1%202.json.gz',
    );
    expect(req.headers.get('authorization')).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/);
    expect(req.headers.get('content-encoding')).toBe('gzip');
  });

  it('throws on non-2xx responses', async () => {
    global.fetch = jest.fn(
      async () => new Response('denied', { status: 403 }),
    ) as unknown as typeof fetch;
    const writer = createR2ObjectWriter({
      endpoint: 'https://x.example',
      accessKeyId: 'a',
      secretAccessKey: 'b',
    });
    await expect(
      writer.putObject({ bucket: 'b', key: 'k', body: 'x', contentType: 'application/json' }),
    ).rejects.toThrow(/403/);
  });
});
