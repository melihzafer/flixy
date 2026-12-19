// Public taste page: /u/<handle> (HTML) and /u/<handle>.md (for AI assistants).
// Server-rendered on purpose: chatbots and link previews do not run the SPA.
const { renderHtml, renderMarkdown } = require('./_render');

const send = (res, status, type, body, cache) => {
  res.statusCode = status;
  res.setHeader('Content-Type', `${type}; charset=utf-8`);
  res.setHeader('Cache-Control', cache);
  res.end(body);
};

module.exports = async (req, res) => {
  const query = new URL(req.url, 'http://localhost').searchParams;
  const handle = String(req.query?.handle ?? query.get('handle') ?? '').toLowerCase();
  const markdown = (req.query?.format ?? query.get('format')) === 'md';
  const notFound = () => send(res, 404, 'text/plain', 'No public Flixy page here.', 'no-store');
  if (!/^[a-z0-9_]{3,20}$/.test(handle)) return notFound();

  const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY;
  if (!url || !key) {
    return send(res, 503, 'text/plain', 'Service not configured.', 'no-store');
  }
  try {
    const response = await fetch(`${url}/rest/v1/rpc/get_public_taste_page`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ p_handle: handle }),
    });
    if (!response) return notFound();
    if (!response.ok) throw new Error(`rpc ${response.status}`);
    const data = await response.json();
    if (!data) return notFound();
    // Short cache: switching the page off must take effect quickly.
    const cache = 'public, max-age=0, s-maxage=60';
    return markdown
      ? send(res, 200, 'text/markdown', renderMarkdown(data), cache)
      : send(res, 200, 'text/html', renderHtml(data), cache);
  } catch (error) {
    console.error('taste page failed', error);
    return send(res, 502, 'text/plain', 'Could not load this page. Try again.', 'no-store');
  }
};
