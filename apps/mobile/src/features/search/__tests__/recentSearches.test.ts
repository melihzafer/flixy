import { MAX_RECENT_SEARCHES, pushRecentSearch } from '../recentSearches';

describe('pushRecentSearch', () => {
  it('puts newest first and dedupes case-insensitively', () => {
    expect(pushRecentSearch(['dune', 'alien'], 'Dune')).toEqual(['Dune', 'alien']);
  });

  it('ignores queries shorter than 2 chars', () => {
    expect(pushRecentSearch(['dune'], ' a ')).toEqual(['dune']);
  });

  it('caps the list', () => {
    const list = ['a1', 'b2', 'c3', 'd4', 'e5'];
    const next = pushRecentSearch(list, 'f6');
    expect(next).toHaveLength(MAX_RECENT_SEARCHES);
    expect(next[0]).toBe('f6');
  });
});
