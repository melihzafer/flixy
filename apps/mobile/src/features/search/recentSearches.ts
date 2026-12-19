import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'flixy.search.recent.v1';
export const MAX_RECENT_SEARCHES = 5;

function sanitize(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim().length >= 2 && !out.includes(item)) {
      out.push(item);
    }
  }
  return out.slice(0, MAX_RECENT_SEARCHES);
}

/** Son aramaları ekler (en yeni başta, tekrarsız, en fazla 5). */
export function pushRecentSearch(list: string[], query: string): string[] {
  const trimmed = query.trim();
  if (trimmed.length < 2) return list;
  const lower = trimmed.toLowerCase();
  const rest = list.filter((item) => item.toLowerCase() !== lower);
  return [trimmed, ...rest].slice(0, MAX_RECENT_SEARCHES);
}

export async function loadRecentSearches(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? sanitize(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export async function saveRecentSearches(list: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(sanitize(list)));
  } catch {
    // Kalıcı depolama başarısız olursa sessizce geç; oturum içi liste yine çalışır.
  }
}
