import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * PWA yükleme istemi için ziyaret sayacı. İstem, kullanıcı uygulamayı
 * birkaç ayrı oturumda kullanmadan (ilgi göstermeden) gösterilmez.
 */
const VISITS_KEY = 'flixy.pwa_install.visits.v1';

/** Bu kadar ayrı oturumdan önce istem gösterilmez. */
export const MIN_VISITS_BEFORE_PROMPT = 3;

let bumped: Promise<number> | null = null;

/** Oturum başına bir kez sayacı artırır ve güncel sayıyı döner. */
export function bumpPwaVisit(): Promise<number> {
  if (!bumped) {
    bumped = (async () => {
      try {
        const raw = await AsyncStorage.getItem(VISITS_KEY);
        const next = (raw ? Number(raw) || 0 : 0) + 1;
        await AsyncStorage.setItem(VISITS_KEY, String(next));
        return next;
      } catch {
        // Depolama yoksa istemi hiç bastırmayalım diye eşiği geçmiş say.
        return MIN_VISITS_BEFORE_PROMPT;
      }
    })();
  }
  return bumped;
}

export function hasEnoughVisits(visits: number): boolean {
  return visits >= MIN_VISITS_BEFORE_PROMPT;
}
