#!/usr/bin/env node
// en.json icinde kodda hic referans verilmeyen anahtarlari listeler (I18N-28).
//   node scripts/i18n-unused.mjs            raporla (cikis kodu 0)
//   node scripts/i18n-unused.mjs --check    kullanilmayan anahtar varsa 1 ile cikar
//   node scripts/i18n-unused.mjs --json     makine okunur cikti (unused + dynamicOnly)
//
// Yontem: TypeScript AST ile tum string literal / template literal toplanir.
//  - tam eslesme: 'a.b.c' literal'i anahtara esittir
//  - ust dugum: 'a.b' literal'i (returnObjects) altindaki tum anahtarlari kapsar
//  - dinamik: `a.${x}.c` -> /^a\..*\.c$/ ; 'a.' + x -> onek ; '.title' sonek
//  - cogul: foo_one / foo_other, foo literal'i kullaniliyorsa kullanilmis sayilir
// "unused"      : hicbir statik/dinamik eslesme yok (silinebilir)
// "dynamicOnly" : yalnizca dinamik desenle eslesiyor (elle bakilmali, silinmez)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mobile = path.join(root, 'apps/mobile');
const EN_PATH = path.join(mobile, 'src/i18n/locales/en.json');

const SCAN_DIRS = [
  path.join(mobile, 'app'),
  path.join(mobile, 'src'),
  path.join(root, 'apps/web/app'),
  path.join(root, 'packages'),
];
const SCAN_FILES = fs
  .readdirSync(mobile)
  .filter((f) => /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(f))
  .map((f) => path.join(mobile, f));
const SKIP_DIRS = new Set(['node_modules', 'locales', '.expo', 'dist', 'build', 'coverage']);
const PLURAL = /_(zero|one|two|few|many|other)$/;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

function flatten(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    else out.push(key);
  }
  return out;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const literals = new Set(); // tam string degerleri
const prefixes = new Set(); // 'a.b.' ile biten literal'ler
const suffixes = new Set(); // '.title' ile baslayan literal'ler
const templates = []; // {re, src} dinamik desenler
const fullyDynamic = []; // sabit kismi olmayan template'ler (bilgi amacli)

function addTemplate(parts, file) {
  // parts: sabit parcalar, aralarinda bir ifade var
  const fixed = parts.join('');
  const src = parts.map(escapeRe).join('.*');
  const re = new RegExp(`^${src}$`);
  // yalnizca '.' vb. iceren desen her seyi eslestirir; bunu sayma
  if (fixed.replace(/[.\s]/g, '') === '') {
    fullyDynamic.push(path.relative(root, file));
    return;
  }
  templates.push({ re, src: parts.join('${}') });
}

function visit(node, file) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    const text = node.text;
    literals.add(text);
    if (text.endsWith('.') && text.length > 1) prefixes.add(text);
    if (text.startsWith('.') && text.length > 1) suffixes.add(text);
  } else if (ts.isTemplateExpression(node)) {
    const parts = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)];
    addTemplate(parts, file);
  }
  ts.forEachChild(node, (c) => visit(c, file));
}

const files = [...SCAN_DIRS.flatMap((d) => walk(d)), ...SCAN_FILES];
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  const kind = f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, kind);
  visit(sf, f);
}

const en = JSON.parse(fs.readFileSync(EN_PATH, 'utf8'));
const keys = flatten(en);

function staticUsed(key) {
  if (literals.has(key)) return true;
  // cogul: foo_one -> foo
  const base = key.replace(PLURAL, '');
  if (base !== key && literals.has(base)) return true;
  // ust dugum literal'i (returnObjects / alt agac)
  const segs = key.split('.');
  for (let i = 1; i < segs.length; i++) if (literals.has(segs.slice(0, i).join('.'))) return true;
  return false;
}

function dynamicUsed(key) {
  const cands = [key, key.replace(PLURAL, '')];
  for (const c of cands) {
    for (const p of prefixes) if (c.startsWith(p)) return true;
    for (const s of suffixes) if (c.endsWith(s)) return true;
    for (const t of templates) if (t.re.test(c)) return true;
  }
  return false;
}

const unused = [];
const dynamicOnly = [];
for (const k of keys) {
  if (staticUsed(k)) continue;
  if (dynamicUsed(k)) dynamicOnly.push(k);
  else unused.push(k);
}

const log = (s) =>
  process.stdout.write(`${s}
`);
const args = new Set(process.argv.slice(2));
if (args.has('--json')) {
  log(JSON.stringify({ total: keys.length, unused, dynamicOnly }, null, 2));
} else {
  log(`en.json: ${keys.length} keys, ${files.length} source files scanned`);
  log(`\nUnused (no static or dynamic reference): ${unused.length}`);
  for (const k of unused) log(`  ${k}`);
  log(`\nOnly matched by a dynamic prefix/template (review manually): ${dynamicOnly.length}`);
  if (args.has('--verbose')) for (const k of dynamicOnly) log(`  ${k}`);
  if (fullyDynamic.length) {
    log(
      `\nNote: ${fullyDynamic.length} fully dynamic template(s) ignored (no fixed text), e.g. ${[...new Set(fullyDynamic)].slice(0, 3).join(', ')}`,
    );
  }
}
if (args.has('--check') && unused.length > 0) process.exit(1);
