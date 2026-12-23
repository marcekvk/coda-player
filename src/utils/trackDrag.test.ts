import { describe, expect, it } from 'vitest';
import { TRACK_DRAG_MIME, getTrackDragData, hasTrackDragData, setTrackDragData } from './trackDrag';

/** Minimale DataTransfer-Attrappe. */
function fakeTransfer() {
  const data = new Map<string, string>();
  return {
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    get types() {
      return [...data.keys()];
    },
  };
}

describe('trackDrag', () => {
  it('schreibt und liest die IDs und setzt zusätzlich text/plain', () => {
    const transfer = fakeTransfer();
    setTrackDragData(transfer, ['a', 'b']);
    expect(hasTrackDragData(transfer)).toBe(true);
    expect(getTrackDragData(transfer)).toEqual(['a', 'b']);
    expect(transfer.types).toContain('text/plain');
  });

  it('erkennt fremde Drags und beschädigte Daten', () => {
    const foreign = fakeTransfer();
    foreign.setData('text/plain', 'irgendwas');
    expect(hasTrackDragData(foreign)).toBe(false);
    expect(hasTrackDragData(null)).toBe(false);
    expect(getTrackDragData(foreign)).toEqual([]);

    const broken = fakeTransfer();
    broken.setData(TRACK_DRAG_MIME, '{kaputt');
    expect(getTrackDragData(broken)).toEqual([]);
    broken.setData(TRACK_DRAG_MIME, JSON.stringify(['a', 3, null]));
    expect(getTrackDragData(broken)).toEqual(['a']);
    expect(getTrackDragData(null)).toEqual([]);
  });
});
