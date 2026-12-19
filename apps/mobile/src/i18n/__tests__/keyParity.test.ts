import bg from '../locales/bg.json';
import de from '../locales/de.json';
import en from '../locales/en.json';
import es from '../locales/es.json';
import fr from '../locales/fr.json';
import ptBR from '../locales/pt-BR.json';
import tr from '../locales/tr.json';

type Json = { [k: string]: Json | string };

function flatten(obj: Json, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out[key] = v;
    else flatten(v, key, out);
  }
  return out;
}

const vars = (s: string) =>
  Array.from(new Set(s.match(/\{\{\s*[\w.]+\s*\}\}/g) ?? []))
    .map((v) => v.replace(/\s/g, ''))
    .sort();

const base = flatten(en as unknown as Json);
const locales: Record<string, Json> = { bg, de, es, fr, 'pt-BR': ptBR, tr } as unknown as Record<
  string,
  Json
>;

describe('locale key parity with en.json', () => {
  for (const [lang, data] of Object.entries(locales)) {
    describe(lang, () => {
      const flat = flatten(data);

      it('has exactly the same key set as en', () => {
        const missing = Object.keys(base).filter((k) => !(k in flat));
        const extra = Object.keys(flat).filter((k) => !(k in base));
        expect({ missing, extra }).toEqual({ missing: [], extra: [] });
      });

      it('uses identical {{interpolation}} variables', () => {
        const mismatched = Object.keys(base)
          .filter((k) => k in flat && vars(base[k] ?? '').join() !== vars(flat[k] ?? '').join())
          .map((k) => ({ key: k, en: vars(base[k] ?? ''), [lang]: vars(flat[k] ?? '') }));
        expect(mismatched).toEqual([]);
      });

      it('has no empty strings', () => {
        expect(
          Object.entries(flat)
            .filter(([, v]) => v.trim() === '')
            .map(([k]) => k),
        ).toEqual([]);
      });
    });
  }
});
