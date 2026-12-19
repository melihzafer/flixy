import {
  clampRating,
  meanRating,
  ratingWeight,
  reactionFromRating,
  watchedWeight,
} from '../rating';

describe('clampRating', () => {
  it('rounds to 0.1 steps inside 0.5..10', () => {
    expect(clampRating(5.64)).toBe(5.6);
    expect(clampRating(0)).toBe(0.5);
    expect(clampRating(12)).toBe(10);
  });
});

describe('reactionFromRating', () => {
  it.each([
    [10, 'loved'],
    [8, 'loved'],
    [7.9, 'liked'],
    [6, 'liked'],
    [5.9, 'meh'],
    [4, 'meh'],
    [3.9, 'disliked'],
  ])('%p -> %p', (rating, band) => {
    expect(reactionFromRating(rating)).toBe(band);
  });
});

describe('ratingWeight', () => {
  it('is continuous around the 5.5 midpoint and clamped to ±5', () => {
    expect(ratingWeight(5.5)).toBeCloseTo(0);
    expect(ratingWeight(5.6)).toBeCloseTo(0.11);
    expect(ratingWeight(10)).toBeCloseTo(4.95);
    expect(ratingWeight(0.5)).toBe(-5);
  });

  it('normalises against a harsh or generous rater', () => {
    // A harsh rater's 6 is praise; a generous rater's 7 is not.
    expect(ratingWeight(6, { userMean: 4 })).toBeGreaterThan(2);
    expect(ratingWeight(7, { userMean: 8.5 })).toBeLessThan(0);
  });

  it('keeps the 5.5 midpoint when the user mean is close to it', () => {
    expect(ratingWeight(7, { userMean: 6 })).toBeCloseTo(1.65);
  });

  it('adds a small boost when the user rates far above the crowd', () => {
    expect(ratingWeight(8.5, { crowdRating: 6 })).toBeCloseTo(ratingWeight(8.5) + 0.5);
  });
});

describe('meanRating', () => {
  it('needs at least five ratings before normalising', () => {
    expect(meanRating([4, 4, 4, 4])).toBeNull();
    expect(meanRating([4, 4, 4, 4, null, 4])).toBeCloseTo(4);
  });
});

describe('watchedWeight', () => {
  it('prefers rating, then reaction, then a weak positive for plain Seen', () => {
    expect(watchedWeight({ rating: 10, reaction: 'disliked' })).toBeCloseTo(4.95);
    expect(watchedWeight({ reaction: 'loved' })).toBe(5);
    expect(watchedWeight({ reaction: 'liked' })).toBe(3);
    expect(watchedWeight({ reaction: 'disliked' })).toBe(-3);
    expect(watchedWeight({})).toBe(0.5);
  });
});
