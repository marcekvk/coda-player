import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

/** Ab dieser Zeilenzahl rendert die Titelliste nur noch den sichtbaren Ausschnitt. */
export const VIRTUALIZE_MIN_ROWS = 200;
/** Zusätzliche Zeilen ober- und unterhalb des Sichtbereichs (Scroll-Puffer, Tastatur, Drag). */
export const WINDOW_OVERSCAN_ROWS = 10;
/** Der Ausschnitt wird in Schritten dieser Größe verschoben; spart Renders beim Scrollen. */
const WINDOW_STEP_ROWS = 5;
const INITIAL_ROWS = 30;

export interface RowWindow {
  start: number;
  end: number;
}

export interface UseWindowedRowsOptions {
  count: number;
  /** Feste Zeilenhöhe in px (Festhöhen-Modell). */
  rowHeight: number;
  enabled: boolean;
  /** Element, dessen Oberkante die Oberkante der ersten Zeile ist (z. B. `<tbody>`). */
  anchorRef: RefObject<HTMLElement | null>;
  /** Eigener Scroll-Container (z. B. die Titelliste im Dialog); ohne ihn scrollt die Liste mit dem Dokument. */
  scrollRef?: RefObject<HTMLElement | null>;
}

/**
 * Schlankes Windowing für Listen, die mit dem Dokument oder in einem eigenen Scroll-Container (`scrollRef`) scrollen:
 * liefert den Bereich `[start, end)` der zu rendernden Zeilen. Die übrigen Zeilen ersetzen
 * Abstandshalter der Höhe `start * rowHeight` bzw. `(count - end) * rowHeight`.
 * Ausgeschaltet (`enabled === false`) liefert der Hook immer den vollen Bereich.
 */
export function useWindowedRows({
  count,
  rowHeight,
  enabled,
  anchorRef,
  scrollRef,
}: UseWindowedRowsOptions): RowWindow {
  const [range, setRange] = useState<RowWindow>({ start: 0, end: INITIAL_ROWS });

  const measure = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) {
      return;
    }
    const container = scrollRef?.current ?? null;
    // Wie weit die Oberkante der ersten Zeile über den Sichtbereich hinaus gescrollt ist, und wie hoch dieser ist.
    const viewTop = container
      ? container.getBoundingClientRect().top - anchor.getBoundingClientRect().top
      : window.scrollY - (anchor.getBoundingClientRect().top + window.scrollY);
    const viewHeight = container ? container.clientHeight || window.innerHeight : window.innerHeight;
    const first = Math.floor(viewTop / rowHeight);
    const last = Math.ceil((viewTop + viewHeight) / rowHeight);
    const start = Math.max(
      0,
      Math.floor((first - WINDOW_OVERSCAN_ROWS) / WINDOW_STEP_ROWS) * WINDOW_STEP_ROWS,
    );
    const end = Math.ceil((last + WINDOW_OVERSCAN_ROWS) / WINDOW_STEP_ROWS) * WINDOW_STEP_ROWS;
    setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, [anchorRef, scrollRef, rowHeight]);

  // Vor dem ersten Zeichnen und bei Änderung der Zeilenzahl (Suche, Filter) neu bestimmen.
  useLayoutEffect(() => {
    if (enabled) {
      measure();
    }
  }, [enabled, count, measure]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const container = scrollRef?.current ?? null;
    const scrollTarget: HTMLElement | Window = container ?? window;
    scrollTarget.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      scrollTarget.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [enabled, measure, scrollRef]);

  if (!enabled) {
    return { start: 0, end: count };
  }
  const end = Math.min(count, Math.max(range.end, 0));
  const start = Math.min(range.start, Math.max(0, end - 1));
  return { start, end };
}
