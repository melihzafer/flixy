// Native'de Metro tree-shake yapmaz; `import { Heart } from 'lucide-react-native'`
// tum ikon setini bundle'a ceker. Bu eklenti named importlari derin ESM yoluna
// cevirir: lucide-react-native/dist/esm/icons/heart.js (kaynak kod degismez).
const fs = require('node:fs');
const path = require('node:path');

const PKG = 'lucide-react-native';
let cache = null;

// Barrel dosyasindan "Ad -> icons/dosya.js" haritasini cikarir (alias'lar dahil).
function loadMap() {
  if (cache) return cache;
  const map = new Map();
  try {
    const pkgJson = require.resolve(`${PKG}/package.json`);
    const barrel = path.join(path.dirname(pkgJson), 'dist/esm/lucide-react-native.js');
    const src = fs.readFileSync(barrel, 'utf8');
    const re = /export \{([^}]*)\} from '\.\/icons\/([^']+)';/g;
    for (const m of src.matchAll(re)) {
      for (const part of m[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/)[1];
        if (name) map.set(name, m[2]);
      }
    }
  } catch {
    // Harita okunamazsa donusum yapilmaz; barrel import calismaya devam eder.
  }
  cache = map;
  return map;
}

module.exports = function lucideDeepImports({ types: t }) {
  return {
    name: 'lucide-deep-imports',
    visitor: {
      ImportDeclaration(p) {
        const node = p.node;
        if (node.source.value !== PKG || node.importKind === 'type') return;
        const map = loadMap();
        const out = [];
        const keep = [];
        for (const spec of node.specifiers) {
          if (
            t.isImportSpecifier(spec) &&
            spec.importKind !== 'type' &&
            map.has(spec.imported.name ?? spec.imported.value)
          ) {
            const file = map.get(spec.imported.name ?? spec.imported.value);
            out.push(
              t.importDeclaration(
                [t.importDefaultSpecifier(t.identifier(spec.local.name))],
                t.stringLiteral(`${PKG}/dist/esm/icons/${file}`),
              ),
            );
          } else {
            keep.push(spec);
          }
        }
        if (out.length === 0) return;
        if (keep.length > 0) {
          out.push(t.importDeclaration(keep, node.source));
        }
        p.replaceWithMultiple(out);
      },
    },
  };
};
