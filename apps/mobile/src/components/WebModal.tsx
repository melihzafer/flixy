import { useEffect, useRef } from 'react';
import { Modal, type ModalProps, Platform, View } from 'react-native';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Paylasilan modal sarmalayicisi. Native'de duz RN `Modal`.
 * Web'de: Escape ile kapanir (onRequestClose), Tab odagi modal icinde tutulur
 * (focus trap), acilista ilk odaklanabilir ogeye gecilir ve kapaninca odak
 * onceki ogeye geri verilir.
 */
export function WebModal({ children, visible, onRequestClose, ...rest }: ModalProps) {
  const containerRef = useRef<View | null>(null);
  const closeRef = useRef(onRequestClose);
  closeRef.current = onRequestClose;

  useEffect(() => {
    if (Platform.OS !== 'web' || !visible || typeof document === 'undefined') return;

    const previous = document.activeElement as HTMLElement | null;
    const getRoot = () => containerRef.current as unknown as HTMLElement | null;
    const getFocusable = () => {
      const root = getRoot();
      if (!root || typeof root.querySelectorAll !== 'function') return [] as HTMLElement[];
      return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.getAttribute('aria-hidden') !== 'true',
      );
    };

    // Modal icerigi portal'a bir sonraki karede yerlesir; odagi ondan sonra al.
    const focusTimer = setTimeout(() => {
      const root = getRoot();
      if (!root || (document.activeElement && root.contains(document.activeElement))) return;
      const [first] = getFocusable();
      first?.focus();
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeRef.current?.({} as never);
        return;
      }
      if (event.key !== 'Tab') return;
      const items = getFocusable();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0] as HTMLElement;
      const last = items[items.length - 1] as HTMLElement;
      const active = document.activeElement as HTMLElement | null;
      const root = getRoot();
      const inside = !!active && !!root?.contains(active);
      if (event.shiftKey && (!inside || active === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || active === last)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown, true);
      previous?.focus?.();
    };
  }, [visible]);

  return (
    <Modal visible={visible} onRequestClose={onRequestClose} {...rest}>
      <View ref={containerRef} style={{ flex: 1 }}>
        {children}
      </View>
    </Modal>
  );
}
