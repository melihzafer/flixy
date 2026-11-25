#!/usr/bin/env node
// packages/catalogue-ingest/src (kaynak) -> supabase/functions/_shared/catalogue (Deno kopyasi)
// Kullanim:
//   node scripts/sync-catalogue.mjs          kopyalar (pnpm sync:catalogue)
//   node scripts/sync-catalogue.mjs --check  fark varsa 1 ile cikar (CI drift kontrolu)
// Deno, goreli importlarda .ts uzantisi ister; kopyalarken eklenir.
// embeddings.ts yalnizca _shared tarafinda yasar ve senkronize edilmez.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'packages/catalogue-ingest/src');
const dstDir = path.join(root, 'supabase/functions/_shared/catalogue');

// cli/index/r2Export Node'a ozgu; Deno kopyasina girmez
const FILES = [
  'backfill',
  'cache',
  'http',
  'ingest',
  'mapper',
  'omdbClient',
  'omdbEnrich',
  'supabaseWriter',
  'tmdbClient',
  'traktClient',
  'traktSync',
  'types',
];

const HEADER =
  '// AUTO-GENERATED: packages/catalogue-ingest/src kaynagindan `pnpm sync:catalogue` ile uretilir. Elle duzenleme.\n';

const lf = (text) => text.replace(/\r\n/g, '\n');

function toDeno(source) {
  const body = lf(source).replace(
    /(\bfrom\s+|\bimport\s*\(\s*)'(\.{1,2}\/[^']+?)'/g,
    (match, prefix, spec) => (/\.(ts|js|json)$/.test(spec) ? match : `${prefix}'${spec}.ts'`),
  );
  return HEADER + body;
}

const check = process.argv.includes('--check');
const drift = [];

for (const name of FILES) {
  const from = path.join(srcDir, `${name}.ts`);
  const to = path.join(dstDir, `${name}.ts`);
  const expected = toDeno(fs.readFileSync(from, 'utf8'));
  const actual = fs.existsSync(to) ? lf(fs.readFileSync(to, 'utf8')) : null;
  if (actual === expected) continue;
  drift.push(name);
  if (!check) fs.writeFileSync(to, expected);
}

if (check) {
  if (drift.length > 0) {
    process.stderr.write(`Catalogue drift: ${drift.join(', ')}\n`);
    process.stderr.write('Run `pnpm sync:catalogue` and commit the result.\n');
    process.exit(1);
  }
  process.stdout.write('Catalogue copy is in sync.\n');
} else {
  const summary = drift.length ? `Synced: ${drift.join(', ')}` : 'Already in sync.';
  process.stdout.write(`${summary}\n`);
}
