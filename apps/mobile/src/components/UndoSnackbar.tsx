import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts } from '../theme/tokens';
import { Text } from './Text';

/**
 * Tek bir snackbar kaydi. `kind: 'undo'` olanlar kuyrukta birikir: ust uste
 * yapilan iki silme de geri alinabilir kalir. `notice` kayitlari (hata, bilgi)
 * kisa omurludur ve kuyruktaki geri alma kayitlarini silmez.
 */
export type SnackbarItem = {
  id: number;
  kind: 'undo' | 'notice';
  message: string;
  /** Sagdaki aksiyon (Undo, Show all...). */
  action?: { label: string; run: () => void };
};

type QueueOptions = {
  /** Geri alma penceresi (ms). Her yeni undo kaydi tum undo kayitlarinin suresini yeniler. */
  undoMs?: number;
  /** Notice omru (ms). */
  noticeMs?: number;
};

/**
 * Snackbar kuyrugu: `push` ile kayit ekle, `UndoSnackbar`'a `items` ve `onDismiss` ver.
 * Tek bir zamanlayici, en yakin bitis zamanina kurulur ve unmount'ta temizlenir.
 */
export function useSnackbarQueue({ undoMs = 5000, noticeMs = 4000 }: QueueOptions = {}) {
  const [items, setItems] = useState<SnackbarItem[]>([]);
  const expiry = useRef(new Map<number, { at: number; kind: SnackbarItem['kind'] }>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextId = useRef(1);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (expiry.current.size === 0) return;
    const soonest = Math.min(...[...expiry.current.values()].map((e) => e.at));
    timer.current = setTimeout(
      () => {
        const now = Date.now();
        for (const [id, e] of expiry.current) if (e.at <= now) expiry.current.delete(id);
        setItems((current) => current.filter((it) => expiry.current.has(it.id)));
        schedule();
      },
      Math.max(0, soonest - Date.now()),
    );
  }, []);

  const push = useCallback(
    (item: Omit<SnackbarItem, 'id'>) => {
      const id = nextId.current++;
      const now = Date.now();
      if (item.kind === 'undo') {
        // Yeni bir geri alma kaydi, onceki geri alma kayitlarinin da suresini uzatir.
        for (const [key, e] of expiry.current) {
          if (e.kind === 'undo') expiry.current.set(key, { at: now + undoMs, kind: 'undo' });
        }
      }
      expiry.current.set(id, {
        at: now + (item.kind === 'undo' ? undoMs : noticeMs),
        kind: item.kind,
      });
      setItems((current) => [...current, { ...item, id }]);
      schedule();
      return id;
    },
    [noticeMs, schedule, undoMs],
  );

  const dismiss = useCallback(
    (id: number) => {
      expiry.current.delete(id);
      setItems((current) => current.filter((it) => it.id !== id));
      schedule();
    },
    [schedule],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return { items, push, dismiss };
}

type Props = {
  items: SnackbarItem[];
  onDismiss: (id: number) => void;
  /** Birden fazla geri alinabilir kayit varsa gosterilir, orn. "+1 more". */
  moreLabel?: (count: number) => string;
  /** Alt bosluk (tab bar vb. icin). */
  bottomOffset?: number;
};

/**
 * Yeniden kullanilabilir Undo snackbar'i. En son kaydi gosterir; Undo ona
 * uygulanir ve bir onceki kayit (hala suresi dolmadiysa) ortaya cikar.
 */
export function UndoSnackbar({ items, onDismiss, moreLabel, bottomOffset = 16 }: Props) {
  const insets = useSafeAreaInsets();
  const current = items[items.length - 1];
  if (!current) return null;

  const pendingUndos = items.filter((it) => it.kind === 'undo').length;
  const extra = current.kind === 'undo' ? pendingUndos - 1 : pendingUndos;
  const action = current.action;

  return (
    <View
      accessibilityLiveRegion="polite"
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 16,
        right: 16,
        bottom: bottomOffset + insets.bottom,
        zIndex: 50,
      }}
    >
      <View
        style={{
          minHeight: 48,
          borderRadius: 14,
          paddingLeft: 16,
          paddingRight: action ? 4 : 16,
          paddingVertical: 4,
          backgroundColor: colors.surface2,
          borderWidth: 1,
          borderColor: colors.border2,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: colors.text, fontSize: 13 }}>{current.message}</Text>
          {extra > 0 && moreLabel ? (
            <Text style={{ color: colors.textMuted, fontSize: 11 }}>{moreLabel(extra)}</Text>
          ) : null}
        </View>
        {action ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action.label}
            hitSlop={8}
            onPress={() => {
              onDismiss(current.id);
              action.run();
            }}
            style={{
              minHeight: 44,
              minWidth: 44,
              paddingHorizontal: 12,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: colors.accent, fontFamily: fonts.bodyBold, fontSize: 14 }}>
              {action.label}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
