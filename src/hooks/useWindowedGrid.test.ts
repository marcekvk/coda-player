import { describe, expect, it } from 'vitest';
import { albumGridColumns, computeGridWindow, gridSpacerHeight } from './useWindowedGrid';

describe('albumGridColumns', () => {
  it('folgt den Tailwind-Breakpoints des Albumrasters', () => {
    expect(albumGridColumns(375)).toBe(2);
    expect(albumGridColumns(640)).toBe(3);
    expect(albumGridColumns(1023)).toBe(3);
    expect(albumGridColumns(1024)).toBe(4);
    expect(albumGridColumns(1280)).toBe(5);
  });
});

describe('computeGridWindow', () => {
  const base = { count: 600, columns: 5, rowPitch: 300, viewHeight: 900, overscanRows: 2 };

  it('am Anfang: sichtbare Zeilen plus Puffer, an Zeilengrenzen', () => {
    // 900 px / 300 = 3 Zeilen sichtbar, +2 Puffer = 5 Zeilen = 25 Karten
    expect(computeGridWindow({ ...base, viewTop: 0 })).toEqual({ start: 0, end: 25 });
    // Raster beginnt unterhalb des Sichtbereichs (negative Position): nur der Anfang
    expect(computeGridWindow({ ...base, viewTop: -200 })).toEqual({ start: 0, end: 25 });
  });

  it('mitten in der Liste: Fenster verschiebt sich, Start/Ende liegen auf Zeilengrenzen', () => {
    const range = computeGridWindow({ ...base, viewTop: 3000 }); // Zeile 10
    expect(range.start).toBe(8 * 5);
    expect(range.end).toBe((13 + 2) * 5);
    expect(range.start % 5).toBe(0);
  });

  it('am Ende: der Bereich endet bei count', () => {
    const range = computeGridWindow({ ...base, viewTop: 120 * 300 - 900 });
    expect(range.end).toBe(600);
    expect(range.start).toBeLessThan(600);
  });

  it('weit hinter dem Ende bleibt mindestens die letzte Zeile', () => {
    const range = computeGridWindow({ ...base, viewTop: 10_000_000 });
    expect(range.start).toBe(119 * 5);
    expect(range.end).toBe(600);
  });

  it('rendert höchstens einen kleinen Ausschnitt statt aller Karten', () => {
    for (const viewTop of [0, 5000, 20000, 35000]) {
      const { start, end } = computeGridWindow({ ...base, viewTop });
      expect(end - start).toBeLessThanOrEqual(40);
    }
  });
});

describe('gridSpacerHeight', () => {
  it('rechnet den Rasterabstand zum Nachbarn heraus', () => {
    expect(gridSpacerHeight(0, 300)).toBe(0);
    expect(gridSpacerHeight(10, 300)).toBe(10 * 300 - 20);
  });
});
