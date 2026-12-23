import { useCallback, useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

/** Ob die Systemeinstellung „Bewegung reduzieren“ aktiv ist; reagiert auf Änderungen zur Laufzeit. */
export function useReducedMotion(): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    const list = typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;
    list?.addEventListener('change', onChange);
    return () => list?.removeEventListener('change', onChange);
  }, []);
  const getSnapshot = () => (typeof window.matchMedia === 'function' ? window.matchMedia(QUERY).matches : false);
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
