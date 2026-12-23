import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

/** Ab dieser Kartenzahl rendert das Albumraster nur noch den sichtbaren Ausschnitt. */
export const VIRTUALIZE_MIN_ALBUMS = 60;
/** Zusätzliche Zeilen ober- und unterhalb des Sichtbereichs. */
export const GRID_OVERSCAN_ROWS = 2;
/** Zeilenabstand des Rasters in px (Tailwind gap-y-5); muss zu AlbumsView passen. */
export const ALBUM_GRID_GAP_Y = 20;
/** Schätzwert für Zeilenhöhe samt Abstand, bis die erste echte Zeile gemessen ist (bzw. ohne Layout). */
const FALLBACK_ROW_PITCH = 280;
const INITIAL_ITEMS = 20;

/** Spaltenzahl des Albumrasters; entspricht grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5. */
export function albumGridColumns(viewportWidth: number): number {
  if (viewportWidth >= 1280) {
    return 5;
  }
  if (viewportWidth >= 1024) {
    return 4;
  }
  if (viewportWidth >= 640) {
    return 3;
  }
  return 2;
}

export interface GridWindowInput {
  count: number;
  columns: number;
  /** Höhe einer Zeile samt Zeilenabstand. */
  rowPitch: number;
  /** Abstand der Sichtbereichs-Oberkante von der Oberkante der ersten Zeile (negativ davor). */
  viewTop: number;
  viewHeight: number;
  overscanRows?: number;
}

export interface GridWindow {
  /** Erster und letzter (exklusiv) zu rendernder Eintrag; immer an Zeilengrenzen. */
  start: number;
  end: number;
}

/** Reine Berechnung des sichtbaren Ausschnitts eines Rasters mit gleich hohen Zeilen. */
export function computeGridWindow({
  count,
  columns,
  rowPitch,
  viewTop,
  viewHeight,
  overscanRows = GRID_OVERSCAN_ROWS,
}: GridWindowInput): GridWindow {
  const totalRows = Math.ceil(count / columns);
  const firstRow = Math.floor(viewTop / rowPitch);
  const lastRow = Math.ceil((viewTop + viewHeight) / rowPitch);
  const startRow = Math.min(Math.max(0, firstRow - overscanRows), Math.max(0, totalRows - 1));
  const endRow = Math.min(totalRows, Math.max(startRow + 1, lastRow + overscanRows));
  return { start: startRow * columns, end: Math.min(count, endRow * columns) };
}

/** Höhe des Abstandshalters für `rows` ausgelassene Zeilen (der Rasterabstand zum Nachbarn kommt hinzu). */
export function gridSpacerHeight(rows: number, rowPitch: number, gap = ALBUM_GRID_GAP_Y): number {
  return rows > 0 ? Math.max(0, rows * rowPitch - gap) : 0;
}

export interface WindowedGrid extends GridWindow {
  columns: number;
  rowPitch: number;
}

export interface UseWindowedGridOptions {
  count: number;
  enabled: boolean;
  /** Das Raster-Element (`<ul>`); seine Oberkante ist die Oberkante der ersten Zeile. */
  anchorRef: RefObject<HTMLElement | null>;
  /** Selektor der gerenderten Einträge (nicht der Abstandshalter) zum Messen der Zeilenhöhe. */
  itemSelector: string;
}

/**
 * Windowing für ein Raster, das mit dem Dokument scrollt: wie `useWindowedRows`, aber mit mehreren
 * Spalten. Die Zeilenhöhe wird am ersten gerenderten Eintrag gemessen (alle Karten sind gleich hoch).
 * Ausgeschaltet liefert der Hook den vollen Bereich.
 */
export function useWindowedGrid({ count, enabled, anchorRef, itemSelector }: UseWindowedGridOptions): WindowedGrid {
  const [state, setState] = useState<WindowedGrid>(() => ({
    start: 0,
    end: INITIAL_ITEMS,
    columns: albumGridColumns(typeof window === 'undefined' ? 0 : window.innerWidth),
    rowPitch: FALLBACK_ROW_PITCH,
  }));

  const measure = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) {
      return;
    }
    const columns = albumGridColumns(window.innerWidth);
    const item = anchor.querySelector<HTMLElement>(itemSelector);
    const height = item ? item.getBoundingClientRect().height : 0;
    setState((prev) => {
      // Ungerundet: Ein Rundungsfehler je Zeile summiert sich über viele Zeilen zu sichtbaren Sprüngen.
      const rowPitch = height > 0 ? height + ALBUM_GRID_GAP_Y : prev.rowPitch;
      const top = anchor.getBoundingClientRect().top + window.scrollY;
      const range = computeGridWindow({
        count,
        columns,
        rowPitch,
        viewTop: window.scrollY - top,
        viewHeight: window.innerHeight,
      });
      return prev.start === range.start &&
        prev.end === range.end &&
        prev.columns === columns &&
        prev.rowPitch === rowPitch
        ? prev
        : { ...range, columns, rowPitch };
    });
  }, [anchorRef, count, itemSelector]);

  // Vor dem ersten Zeichnen und bei Änderung der Kartenzahl (Suche, Filter) neu bestimmen.
  useLayoutEffect(() => {
    if (enabled) {
      measure();
    }
  }, [enabled, measure]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    window.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [enabled, measure]);

  if (!enabled) {
    return { start: 0, end: count, columns: state.columns, rowPitch: state.rowPitch };
  }
  const end = Math.min(count, state.end);
  return { ...state, start: Math.min(state.start, Math.max(0, end - 1)), end };
}
