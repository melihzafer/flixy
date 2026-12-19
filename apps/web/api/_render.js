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
/* Hallmark · redesign: polish · posture: restrained · shape: public taste page */
:root{--bg:#0A0A0B;--surface:#111113;--surface-2:#1A1A1D;--border:rgba(255,255,255,0.08);--border-strong:rgba(255,255,255,0.14);--text:#F5F5F0;--muted:rgba(245,245,240,0.68);--accent:#FF4D1C;--accent-hover:#E84618;--on-accent:#170806;color-scheme:dark}
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--text);overflow-x:clip;font:15px/1.55 system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
:focus-visible{outline:2px solid var(--accent);outline-offset:3px;border-radius:6px}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:0.01ms !important;transition-duration:0.01ms !important}}
main{max-width:760px;margin:0 auto;padding:28px 20px 56px}
a.brand{color:var(--accent);font:italic 700 20px/1.2 Georgia,serif;text-decoration:none;display:inline-block;margin-bottom:20px;padding:4px 0}
h1{font:italic 700 clamp(28px,4.5vw,38px)/1.18 Georgia,serif;margin:0 0 8px;letter-spacing:-0.02em;text-wrap:balance}
h2{font-size:15px;font-weight:600;color:var(--muted);margin:32px 0 12px;letter-spacing:-0.01em;text-wrap:balance}
p.lead{color:var(--muted);margin:0}
ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
@media(min-width:640px){ul{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}}
li{display:flex;gap:12px;align-items:center;padding:12px;background:var(--surface);border:1px solid var(--border);border-radius:12px;min-width:0}
li div{flex:1;min-width:0}
li strong{display:block;font-size:14px;line-height:1.35;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
li small{display:block;color:var(--muted);font-size:13px;margin-top:2px}
li b{font-variant-numeric:tabular-nums;font-size:13px;font-weight:600;color:var(--text);background:var(--surface-2);padding:4px 8px;border-radius:8px;flex:none}
img,.ph{width:46px;height:69px;border-radius:6px;background:var(--surface-2);object-fit:cover;flex:none}
.cta-wrap{margin-top:36px;display:flex;justify-content:center}
a.cta{display:inline-flex;align-items:center;justify-content:center;width:100%;max-width:360px;min-height:48px;padding:12px 20px;border-radius:14px;background:var(--accent);color:var(--on-accent);text-align:center;font-weight:700;text-decoration:none;white-space:nowrap;transition:background 160ms ease}
a.cta:hover{background:var(--accent-hover)}
a.cta:active{transform:translateY(1px)}
footer{margin-top:20px;font-size:13px;line-height:1.6;color:var(--muted);text-align:center}
footer a{color:var(--accent);text-decoration:underline;text-underline-offset:3px;padding:4px 2px;display:inline-block}
</style>
</head>
<body>
<main>
<a class="brand" href="/">Flixy</a>
<h1>${name}</h1>
<p class="lead">${genres(data).length ? `Favourite genres: ${escapeHtml(genres(data).join(', '))}` : 'Movie and series taste'}</p>
${sections}
<div class="cta-wrap"><a class="cta" href="/">Build your own taste on Flixy</a></div>
<footer>Asking an AI? Give it <a href="/u/${handle}.md">the text version</a> and say: “${ASK}”</footer>
</main>
</body>
</html>`;
}

module.exports = { renderHtml, renderMarkdown };
