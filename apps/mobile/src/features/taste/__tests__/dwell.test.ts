import { dwellSignal, isQuickTrailerSkip } from '../dwell';

describe('dwellSignal', () => {
  it.each([
    ['left', 500, 'quick_pass'],
    ['left', 2000, null],
    ['left', 5000, 'considered_pass'],
    ['right', 5000, 'considered_save'],
    ['up', 5000, 'considered_save'],
    ['right', 1000, null],
    ['down', 100, null],
    ['left', 120_000, null],
  ] as const)('%s after %dms -> %p', (direction, dwell, expected) => {
    expect(dwellSignal(direction, 1000, 1000 + dwell)).toBe(expected);
  });

  it('stays silent when the card never appeared', () => {
    expect(dwellSignal('left', null, 5000)).toBeNull();
  });
});

describe('isQuickTrailerSkip', () => {
  it('only counts trailers that actually started and were dropped fast', () => {
    expect(isQuickTrailerSkip(undefined, 5000)).toBe(false);
    expect(isQuickTrailerSkip(4000, 5000)).toBe(true);
    expect(isQuickTrailerSkip(1000, 5000)).toBe(false);
  });
});
