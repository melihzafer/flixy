const test = require('node:test');
const assert = require('node:assert');

const { renderHtml, renderMarkdown } = require('../api/_render');
const handler = require('../api/u');

const page = {
  v: 1,
  handle: 'melih',
  name: 'Melih <script>alert(1)</script>',
  region: 'TR',
  genres: ['Comedy', 'Drama'],
  loved: [
    {
      title: 'New "Girl" & co',
      year: 2011,
      kind: 'tv',
      rating: 9.2,
      poster: 'https://image.tmdb.org/t/p/w500/a.jpg',
    },
    { title: 'Bad poster', kind: 'movie', poster: 'javascript:alert(1)' },
  ],
  liked: [],
  disliked: [{ title: 'Awful', year: 1999, kind: 'movie' }],
  seen: [],
  saved: [],
};

test('HTML escapes user content and only embeds TMDB posters', () => {
  const html = renderHtml(page);
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('New &quot;Girl&quot; &amp; co'));
  assert.ok(html.includes('src="https://image.tmdb.org/t/p/w154/a.jpg"'));
  assert.ok(!html.includes('javascript:alert'));
});

test('HTML omits empty sections and shows scores', () => {
  const html = renderHtml(page);
  assert.ok(html.includes('9.2/10'));
  assert.ok(html.includes('Not for me'));
  assert.ok(!html.includes('Liked</h2>'));
});

test('Markdown is a prompt-ready version of the same data', () => {
  const md = renderMarkdown(page);
  assert.match(md, /- New "Girl" & co \(2011, series\) — 9\.2\/10/);
  assert.ok(md.includes('Favourite genres: Comedy, Drama'));
  assert.ok(md.includes('Recommend'));
});

test('survives malformed snapshots', () => {
  assert.doesNotThrow(() => renderHtml({ handle: 'x', loved: 'nope', genres: null }));
});

test('HTML exposes profile metadata and parseable JSON-LD', () => {
  const html = renderHtml(page);
  assert.ok(html.includes('<meta property="og:type" content="profile">'));
  assert.ok(html.includes('<meta name="twitter:card" content="summary">'));
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match);
  const ld = JSON.parse(match[1]);
  assert.strictEqual(ld['@type'], 'ProfilePage');
  assert.strictEqual(ld.mainEntity['@type'], 'Person');
  assert.strictEqual(ld.mainEntity.name, page.name);
  assert.strictEqual(ld.mainEntity.alternateName, '@melih');
  assert.strictEqual(ld.hasPart['@type'], 'ItemList');
  assert.strictEqual(ld.hasPart.itemListElement.length, 2);
  assert.strictEqual(ld.hasPart.itemListElement[0].name, 'New "Girl" & co');
});

test('JSON-LD escapes script-breaking content', () => {
  const evil = '</script><script>alert(1)</script>';
  const html = renderHtml({
    handle: 'melih',
    name: evil,
    genres: [],
    loved: [{ title: evil, kind: 'movie' }],
    liked: [],
    disliked: [],
    seen: [],
    saved: [],
  });
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match);
  assert.ok(!match[1].includes('</script>'));
  assert.ok(!match[1].includes('<'));
  assert.ok(!html.includes('<script>alert(1)</script>'));
  const ld = JSON.parse(match[1]);
  assert.strictEqual(ld.mainEntity.name, evil);
  assert.strictEqual(ld.hasPart.itemListElement[0].name, evil);
});

test('poster allow-list rejects non-TMDB origins and http', () => {
  const html = renderHtml({
    handle: 'melih',
    name: 'Melih',
    genres: [],
    loved: [
      { title: 'Http', poster: 'http://image.tmdb.org/t/p/w500/a.jpg' },
      { title: 'Evil', poster: 'https://evil.example/t/p/w500/a.jpg' },
      { title: 'Suffix', poster: 'https://image.tmdb.org.evil.example/t/p/w500/a.jpg' },
    ],
    liked: [],
    disliked: [],
    seen: [],
    saved: [],
  });
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('evil.example'));
  assert.ok(!html.includes('http://image.tmdb.org'));
});

const ENV_KEYS = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_ANON_KEY',
];

const snapshotEnv = () => Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

const restoreEnv = (snapshot) => {
  for (const key of ENV_KEYS) {
    if (snapshot[key] === undefined) delete process.env[key];
    else process.env[key] = snapshot[key];
  }
};

const setEnv = (values) => {
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, values);
};

const callHandler = async (path) => {
  const res = {
    statusCode: 0,
    headers: {},
    body: undefined,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(body) {
      this.body = body;
    },
  };
  await handler({ url: path, query: {} }, res);
  return res;
};

test('u.js rejects invalid handles without fetching', async () => {
  const originalFetch = global.fetch;
  const originalEnv = snapshotEnv();
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return { ok: true, json: async () => null };
  };
  try {
    setEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://supabase.example',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
    });
    const res = await callHandler('/api/u?handle=Bad%20Handle!');
    assert.strictEqual(res.statusCode, 404);
    assert.strictEqual(res.body, 'No public Flixy page here.');
    assert.strictEqual(calls, 0);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(originalEnv);
  }
});

test('u.js returns 503 when Supabase env is missing', async () => {
  const originalFetch = global.fetch;
  const originalEnv = snapshotEnv();
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return { ok: true, json: async () => null };
  };
  try {
    setEnv({});
    const res = await callHandler('/api/u?handle=melih');
    assert.strictEqual(res.statusCode, 503);
    assert.strictEqual(res.headers['content-type'], 'text/plain; charset=utf-8');
    assert.strictEqual(res.headers['cache-control'], 'no-store');
    assert.strictEqual(res.body, 'Service not configured.');
    assert.strictEqual(calls, 0);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(originalEnv);
  }
});

test('u.js returns 404 when fetch returns null', async () => {
  const originalFetch = global.fetch;
  const originalEnv = snapshotEnv();
  global.fetch = async () => null;
  try {
    setEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://supabase.example',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
    });
    const res = await callHandler('/api/u?handle=melih');
    assert.strictEqual(res.statusCode, 404);
    assert.strictEqual(res.body, 'No public Flixy page here.');
  } finally {
    global.fetch = originalFetch;
    restoreEnv(originalEnv);
  }
});

test('u.js renders HTML and Markdown for a published snapshot', async () => {
  const originalFetch = global.fetch;
  const originalEnv = snapshotEnv();
  const snapshot = {
    v: 1,
    handle: 'melih',
    name: 'Melih',
    region: 'TR',
    genres: ['Comedy'],
    loved: [{ title: 'New "Girl" & co', year: 2011, kind: 'tv', rating: 9.2 }],
    liked: [],
    disliked: [],
    seen: [],
    saved: [],
  };
  global.fetch = async (url, options) => {
    assert.strictEqual(url, 'https://supabase.example/rest/v1/rpc/get_public_taste_page');
    assert.strictEqual(options.method, 'POST');
    assert.deepStrictEqual(JSON.parse(options.body), { p_handle: 'melih' });
    return { ok: true, status: 200, json: async () => snapshot };
  };
  try {
    setEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://supabase.example',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
    });
    const htmlRes = await callHandler('/api/u?handle=melih');
    assert.strictEqual(htmlRes.statusCode, 200);
    assert.strictEqual(htmlRes.headers['content-type'], 'text/html; charset=utf-8');
    assert.strictEqual(htmlRes.headers['cache-control'], 'public, max-age=0, s-maxage=60');
    assert.ok(htmlRes.body.includes('New &quot;Girl&quot; &amp; co'));

    const mdRes = await callHandler('/api/u?handle=melih&format=md');
    assert.strictEqual(mdRes.statusCode, 200);
    assert.strictEqual(mdRes.headers['content-type'], 'text/markdown; charset=utf-8');
    assert.strictEqual(mdRes.headers['cache-control'], 'public, max-age=0, s-maxage=60');
    assert.match(mdRes.body, /- New "Girl" & co \(2011, series\) — 9\.2\/10/);
  } finally {
    global.fetch = originalFetch;
    restoreEnv(originalEnv);
  }
});

test('u.js returns 502 when fetch fails', async () => {
  const originalFetch = global.fetch;
  const originalEnv = snapshotEnv();
  const originalConsoleError = console.error;
  console.error = () => {};
  global.fetch = async () => {
    throw new Error('network down');
  };
  try {
    setEnv({
      EXPO_PUBLIC_SUPABASE_URL: 'https://supabase.example',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
    });
    const res = await callHandler('/api/u?handle=melih');
    assert.strictEqual(res.statusCode, 502);
    assert.strictEqual(res.headers['cache-control'], 'no-store');
  } finally {
    console.error = originalConsoleError;
    global.fetch = originalFetch;
    restoreEnv(originalEnv);
  }
});
