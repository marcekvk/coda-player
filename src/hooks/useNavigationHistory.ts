import { useCallback, useEffect, useRef } from 'react';
import { canGoBack, canGoForward, normalizeLocation, sameLocation, useNavHistoryStore } from '../store/navHistory';
import type { NavLocation } from '../store/navHistory';

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export interface NavigationHistory {
  canGoBack: boolean;
  canGoForward: boolean;
  goBack: () => void;
  goForward: () => void;
}

/**
 * Verlauf der Ansichtswechsel. Die App hält den Ort weiter selbst (Ansicht, Playlist, Künstler, Album);
 * dieser Hook zeichnet jede Änderung auf und stellt bei Zurück/Vor den gespeicherten Ort über `apply` wieder her.
 *
 * - `hold`: solange wahr, wird nichts aufgezeichnet. So entsteht für Sprünge, die in zwei Schritten ankommen
 *   (Künstler öffnen schließt erst das Album und wechselt dann die Ansicht), kein Zwischenort im Verlauf.
 * - Während einer Wiederherstellung (`restoring`) werden Zwischenzustände ebenfalls übergangen, bis der Zielort
 *   erreicht ist.
 * - Tastatur: Alt + Pfeil links/rechts. In Eingabefeldern gehört die Tastenkombination dem Feld (Wortsprung),
 *   und wer sie bereits behandelt hat (Regal: Album verschieben), behält sie.
 */
export function useNavigationHistory(
  location: NavLocation,
  apply: (location: NavLocation) => void,
  hold = false,
): NavigationHistory {
  const back = useNavHistoryStore((state) => canGoBack(state));
  const forward = useNavHistoryStore((state) => canGoForward(state));
  const record = useNavHistoryStore((state) => state.record);
  const step = useNavHistoryStore((state) => state.step);
  const restoring = useRef<NavLocation | null>(null);

  const normalized = normalizeLocation(location);
  const key = JSON.stringify(normalized);
  const latest = useRef({ normalized, apply });
  latest.current = { normalized, apply };

  useEffect(() => {
    if (hold) {
      return;
    }
    if (restoring.current) {
      if (sameLocation(restoring.current, latest.current.normalized)) {
        restoring.current = null;
      }
      return;
    }
    record(latest.current.normalized);
  }, [key, hold, record]);

  const go = useCallback(
    (delta: -1 | 1) => {
      const target = step(delta);
      if (!target) {
        return;
      }
      if (!sameLocation(target, latest.current.normalized)) {
        restoring.current = target;
        latest.current.apply(target);
      }
    },
    [step],
  );
  const goBack = useCallback(() => go(-1), [go]);
  const goForward = useCallback(() => go(1), [go]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) {
        return;
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
        return;
      }
      if (isEditable(event.target)) {
        return;
      }
      event.preventDefault();
      go(event.key === 'ArrowLeft' ? -1 : 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [go]);

  return { canGoBack: back, canGoForward: forward, goBack, goForward };
}
