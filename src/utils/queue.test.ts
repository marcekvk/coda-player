import { describe, expect, it } from 'vitest';
import { HISTORY_LIMIT, moveIndex, pickNext, pickPrevious, pushHistory } from './queue';

const ctx = ['a', 'b', 'c'];
const base = { contextIds: ctx, queue: [], shuffle: false, repeat: 'off' as const };

describe('pickNext', () => {
  it('geht linear durch den Kontext', () => {
    expect(pickNext({ ...base, cursorId: 'a' })).toEqual({ trackId: 'b', fromQueue: false });
    expect(pickNext({ ...base, cursorId: 'b' })).toEqual({ trackId: 'c', fromQueue: false });
  });

  it('endet am Listenende ohne Wiederholen', () => {
    expect(pickNext({ ...base, cursorId: 'c' })).toBeNull();
  });

  it('springt bei "alle wiederholen" an den Anfang', () => {
    expect(pickNext({ ...base, cursorId: 'c', repeat: 'all' })).toEqual({
      trackId: 'a',
      fromQueue: false,
    });
  });

  it('beginnt vorne, wenn der aktuelle Titel nicht im Kontext liegt', () => {
    expect(pickNext({ ...base, cursorId: 'zzz' })?.trackId).toBe('a');
    expect(pickNext({ ...base, cursorId: null })?.trackId).toBe('a');
  });

  it('bevorzugt die Warteschlange vor dem Kontext', () => {
    expect(pickNext({ ...base, cursorId: 'a', queue: ['c', 'b'] })).toEqual({
      trackId: 'c',
      fromQueue: true,
    });
  });

  it('liefert null bei leerem Kontext und leerer Warteschlange', () => {
    expect(pickNext({ ...base, contextIds: [], cursorId: null })).toBeNull();
  });

  it('wählt im Shuffle nie den aktuellen Titel', () => {
    for (const r of [0, 0.3, 0.5, 0.99]) {
      const pick = pickNext({ ...base, cursorId: 'b', shuffle: true, random: () => r });
      expect(pick?.trackId).not.toBe('b');
    }
  });

  it('nutzt die Zufallszahl im Shuffle deterministisch', () => {
    const pick = pickNext({ ...base, cursorId: 'a', shuffle: true, random: () => 0.99 });
    expect(pick?.trackId).toBe('c');
  });

  it('Shuffle mit nur einem Titel: nur bei "alle wiederholen" weiter', () => {
    const single = { ...base, contextIds: ['a'], cursorId: 'a', shuffle: true };
    expect(pickNext(single)).toBeNull();
    expect(pickNext({ ...single, repeat: 'all' })?.trackId).toBe('a');
  });
});

describe('pickPrevious', () => {
  it('liefert den Vorgänger', () => {
    expect(pickPrevious(ctx, 'b', 'off')).toBe('a');
  });

  it('liefert am Anfang null, bei "alle wiederholen" den letzten Titel', () => {
    expect(pickPrevious(ctx, 'a', 'off')).toBeNull();
    expect(pickPrevious(ctx, 'a', 'all')).toBe('c');
  });

  it('liefert null bei unbekanntem Titel', () => {
    expect(pickPrevious(ctx, 'zzz', 'all')).toBeNull();
    expect(pickPrevious(ctx, null, 'all')).toBeNull();
  });
});

describe('pushHistory', () => {
  it('hängt an und vermeidet direkte Dopplungen', () => {
    expect(pushHistory(['a'], 'b')).toEqual(['a', 'b']);
    expect(pushHistory(['a', 'b'], 'b')).toEqual(['a', 'b']);
  });

  it('begrenzt die Länge', () => {
    let history: string[] = [];
    for (let i = 0; i < HISTORY_LIMIT + 10; i += 1) {
      history = pushHistory(history, `t${i}`);
    }
    expect(history).toHaveLength(HISTORY_LIMIT);
    expect(history[history.length - 1]).toBe(`t${HISTORY_LIMIT + 9}`);
  });
});

describe('moveIndex', () => {
  const list = ['a', 'b', 'c', 'd', 'e'];

  it('verschiebt vorwärts: Ziel ist die Position nach dem Verschieben', () => {
    expect(moveIndex(list, 1, 3)).toEqual(['a', 'c', 'd', 'b', 'e']);
    expect(moveIndex(list, 0, 1)).toEqual(['b', 'a', 'c', 'd', 'e']);
  });

  it('verschiebt rückwärts', () => {
    expect(moveIndex(list, 3, 1)).toEqual(['a', 'd', 'b', 'c', 'e']);
    expect(moveIndex(list, 2, 1)).toEqual(['a', 'c', 'b', 'd', 'e']);
  });

  it('unterstützt die Ränder', () => {
    expect(moveIndex(list, 4, 0)).toEqual(['e', 'a', 'b', 'c', 'd']);
    expect(moveIndex(list, 0, 4)).toEqual(['b', 'c', 'd', 'e', 'a']);
  });

  it('liefert bei gleicher Position und ungültigen Indizes dieselbe Liste', () => {
    for (const [from, to] of [[2, 2], [-1, 1], [1, -1], [5, 0], [0, 5], [1.5, 2], [0, Number.NaN], [Infinity, 0]]) {
      expect(moveIndex(list, from, to)).toBe(list);
    }
    expect(moveIndex([], 0, 0)).toEqual([]);
  });

  it('behält die Länge, verändert die Eingabe nicht und behält Dubletten', () => {
    const dup = ['a', 'b', 'a', 'c'];
    const moved = moveIndex(dup, 2, 0);
    expect(moved).toEqual(['a', 'a', 'b', 'c']);
    expect(moved).toHaveLength(dup.length);
    expect(dup).toEqual(['a', 'b', 'a', 'c']);
  });
});
