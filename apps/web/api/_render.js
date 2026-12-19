// Renders a published taste snapshot. Everything in it is user-controlled data:
// escape all text and only allow TMDB poster URLs.

const SECTIONS = [
  ['loved', 'Loved'],
  ['liked', 'Liked'],
  ['disliked', 'Not for me'],
  ['seen', 'Also seen'],
  ['saved', 'On the watchlist'],
];
const MAX_ITEMS = 40;
const ASK =
  'Recommend 10 titles that fit this taste. Do not repeat anything listed here. Explain each in one line.';

const text = (value, max = 200) => (typeof value === 'string' ? value.slice(0, max) : '');
const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

const list = (value) =>
  (Array.isArray(value) ? value : [])
    .filter((item) => item && typeof item.title === 'string')
    .slice(0, MAX_ITEMS);

const genres = (data) =>
  (Array.isArray(data.genres) ? data.genres : []).map((g) => text(g, 40)).filter(Boolean);

const poster = (url) =>
  typeof url === 'string' && /^https:\/\/image\.tmdb\.org\/t\/p\/w\d+\/[\w.-]+$/.test(url)
    ? url.replace(/\/w\d+\//, '/w154/')
    : null;

const meta = (item) =>
  [Number.isInteger(item.year) ? item.year : null, item.kind === 'tv' ? 'series' : 'movie']
    .filter(Boolean)
    .join(', ');

const score = (item) => (Number.isFinite(item.rating) ? `${item.rating.toFixed(1)}/10` : '');

const owner = (data) => text(data.name, 60) || `@${text(data.handle, 20)}`;

const jsonLd = (data) => {
  const handle = text(data.handle, 20);
  const items = [...list(data.loved), ...list(data.liked)].slice(0, MAX_ITEMS);
  const payload = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    mainEntity: {
      '@type': 'Person',
      name: owner(data),
      alternateName: `@${handle}`,
    },
  };
  if (items.length) {
    payload.hasPart = {
      '@type': 'ItemList',
      itemListElement: items.map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: text(item.title),
      })),
    };
  }
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
};

function renderMarkdown(data) {
  const lines = [`# ${owner(data)}'s movie and series taste (from Flixy)`];
  const about = [];
  if (data.region) about.push(`Country: ${text(data.region, 8)}`);
  if (genres(data).length) about.push(`Favourite genres: ${genres(data).join(', ')}`);
  if (about.length) lines.push(about.join('\n'));
  for (const [key, label] of SECTIONS) {
    const items = list(data[key]);
    if (!items.length) continue;
    lines.push(
      `## ${label}\n${items
        .map((i) => `- ${text(i.title)} (${meta(i)})${score(i) ? ` — ${score(i)}` : ''}`)
        .join('\n')}`,
    );
  }
  lines.push(ASK);
  return `${lines.join('\n\n')}\n`;
}

function renderHtml(data) {
  const name = escapeHtml(owner(data));
  const handle = encodeURIComponent(text(data.handle, 20));
  const description = `${name} on Flixy: favourite genres ${escapeHtml(genres(data).join(', '))}`;
  const sections = SECTIONS.map(([key, label]) => {
    const items = list(data[key]);
    if (!items.length) return '';
    const cards = items
      .map((item) => {
        const src = poster(item.poster);
        return `<li>${src ? `<img src="${src}" alt="" width="46" height="69" loading="lazy">` : '<span class="ph"></span>'}<div><strong>${escapeHtml(text(item.title))}</strong><small>${escapeHtml(meta(item))}</small></div>${score(item) ? `<b>${score(item)}</b>` : ''}</li>`;
      })
      .join('');
    return `<section><h2>${label}</h2><ul>${cards}</ul></section>`;
  }).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name} · Flixy taste</title>
<meta name="description" content="${description}">
<meta property="og:title" content="${name} · Flixy taste">
<meta property="og:description" content="${description}">
<meta property="og:type" content="profile">
<meta name="twitter:card" content="summary">
<meta name="robots" content="noindex">
<script type="application/ld+json">${jsonLd(data)}</script>
<link rel="alternate" type="text/markdown" href="/u/${handle}.md">
<style>
body{margin:0;background:#0a0a0b;color:#f5f5f0;font:15px/1.5 system-ui,sans-serif}
main{max-width:640px;margin:0 auto;padding:24px 16px 48px}
h1{font:italic 700 30px/1.2 Georgia,serif;margin:0 0 4px}
h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#a8a8a4;margin:28px 0 8px}
p{color:#a8a8a4;margin:0}
ul{list-style:none;margin:0;padding:0}
li{display:flex;gap:12px;align-items:center;padding:8px 0;border-bottom:1px solid #242428}
li div{flex:1;min-width:0}
li small{display:block;color:#a8a8a4}
img,.ph{width:46px;height:69px;border-radius:6px;background:#242428;object-fit:cover;flex:none}
a.cta{display:block;margin-top:32px;padding:14px;border-radius:14px;background:#ff4d1c;color:#170806;text-align:center;font-weight:700;text-decoration:none}
footer{margin-top:16px;font-size:13px;color:#a8a8a4;text-align:center}
footer a{color:#ff4d1c}
</style>
</head>
<body>
<main>
<h1>${name}</h1>
<p>${genres(data).length ? `Favourite genres: ${escapeHtml(genres(data).join(', '))}` : 'Movie and series taste'}</p>
${sections}
<a class="cta" href="/">Build your own taste on Flixy</a>
<footer>Asking an AI? Give it <a href="/u/${handle}.md">the text version</a> and say: “${ASK}”</footer>
</main>
</body>
</html>`;
}

module.exports = { renderHtml, renderMarkdown };
