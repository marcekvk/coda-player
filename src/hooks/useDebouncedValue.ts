import { useEffect, useState } from 'react';

/** Debounce-Zeit der Suche in Millisekunden. */
export const SEARCH_DEBOUNCE_MS = 150;

/**
 * Verzögert Änderungen von `value` um `delayMs`; jede neue Eingabe startet die Wartezeit neu.
 * Ein leerer Text gilt sofort (Löschen soll nicht nachlaufen).
 */
export function useDebouncedValue(value: string, delayMs: number = SEARCH_DEBOUNCE_MS): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    if (value === '') {
      setDebounced('');
      return;
    }
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
