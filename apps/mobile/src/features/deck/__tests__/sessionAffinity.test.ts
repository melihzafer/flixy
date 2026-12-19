import { rerankTail } from '../sessionAffinity';

const genres: Record<string, string[]> = {
  a: ['drama'],
  b: ['drama'],
  c: ['drama'],
  d: ['drama'],
  e: ['comedy'],
  f: ['horror'],
  g: ['drama'],
};
const ids = Object.keys(genres);
const run = (actions: { genres: string[]; weight: number }[], swiped: string[] = []) =>
  rerankTail(ids, (id) => genres[id] ?? [], actions, new Set(swiped), 3);

describe('rerankTail', () => {
  it('keeps the order when the session says nothing', () => {
    expect(run([])).toEqual(ids);
  });

  it('never moves the cards already on screen', () => {
    const out = run([{ genres: ['horror'], weight: 5 }]);
    expect(out.slice(0, 3)).toEqual(['a', 'b', 'c']);
  });

  it('pulls a liked genre forward and pushes a rejected one back', () => {
    expect(run([{ genres: ['horror'], weight: 5 }])[3]).toBe('f');
    const out = run([{ genres: ['comedy'], weight: -4 }]);
    expect(out.indexOf('e')).toBeGreaterThan(ids.indexOf('e'));
  });

  it('counts the visible stack from the first unswiped card', () => {
    const out = run([{ genres: ['horror'], weight: 5 }], ['a', 'b']);
    // c, d, e are on screen now, so only f and g may move.
    expect(out.slice(0, 5)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect([...out].sort()).toEqual([...ids].sort());
  });
});
