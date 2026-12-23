import { describe, expect, it } from 'vitest';
import type { PlayHistoryEntry } from '../types/music';
import {
  PLAY_HISTORY_LIMIT,
  limitPlayHistory,
  recordPlay,
  removeFromPlayHistory,
  replaceInPlayHistory,
  sanitizePlayHistory,
  uniqueHistoryTrackIds,
} from './playHistory';

const entry = (trackId: string, minute = 0): PlayHistoryEntry => ({
  trackId,
  playedAt: new Date(Date.UTC(2026, 11, 9, 12, minute)).toISOString(),
});

describe('recordPlay', () => {
  it('fügt vorn ein (neueste zuerst) mit Zeitpunkt', () => {
    const result = recordPlay([entry('a')], 'b', '2026-12-09T13:00:00.000Z');
    expect(result.map((e) => e.trackId)).toEqual(['b', 'a']);
    expect(result[0].playedAt).toBe('2026-12-09T13:00:00.000Z');
  });

  it('derselbe Titel direkt hintereinander wird nicht doppelt aufgezeichnet (gleiche Array-Instanz)', () => {
    const history = [entry('a')];
    expect(recordPlay(history, 'a', '2026-12-09T13:00:00.000Z')).toBe(history);
  });

  it('derselbe Titel nach einem anderen wird erneut aufgezeichnet', () => {
    let history: PlayHistoryEntry[] = [];
    for (const id of ['a', 'b', 'a']) {
      history = recordPlay(history, id, '2026-12-09T13:00:00.000Z');
    }
    expect(history.map((e) => e.trackId)).toEqual(['a', 'b', 'a']);
  });

  it('begrenzt auf 500: die ältesten fallen heraus', () => {
    let history: PlayHistoryEntry[] = [];
    for (let i = 0; i < PLAY_HISTORY_LIMIT + 25; i += 1) {
      history = recordPlay(history, `t${i}`, '2026-12-09T13:00:00.000Z');
    }
    expect(history).toHaveLength(PLAY_HISTORY_LIMIT);
    expect(history[0].trackId).toBe(`t${PLAY_HISTORY_LIMIT + 24}`);
    expect(history[history.length - 1].trackId).toBe('t25');
  });

  it('limitPlayHistory behält die neuesten und ändert kurze Verläufe nicht', () => {
    const short = [entry('a'), entry('b')];
    expect(limitPlayHistory(short)).toBe(short);
    expect(limitPlayHistory([entry('a'), entry('b'), entry('c')], 2).map((e) => e.trackId)).toEqual(['a', 'b']);
  });
});

describe('sanitizePlayHistory', () => {
  it('Nichtlisten = leer; ungültige Einträge (ohne ID, ohne gültiges Datum) fallen weg', () => {
    expect(sanitizePlayHistory(undefined)).toEqual([]);
    expect(sanitizePlayHistory({})).toEqual([]);
    expect(
      sanitizePlayHistory([entry('a'), null, 'x', { trackId: '', playedAt: entry('b').playedAt }, { trackId: 'c', playedAt: 'gestern' }, { trackId: 'd' }, entry('e')]).map((e) => e.trackId),
    ).toEqual(['a', 'e']);
  });
  it('kürzt auf das Limit, die ersten (neuesten) bleiben', () => {
    const many = Array.from({ length: PLAY_HISTORY_LIMIT + 10 }, (_, i) => entry(`t${i}`));
    const result = sanitizePlayHistory(many);
    expect(result).toHaveLength(PLAY_HISTORY_LIMIT);
    expect(result[0].trackId).toBe('t0');
  });
});

describe('Verlauf pflegen', () => {
  it('removeFromPlayHistory entfernt alle Einträge eines Titels (ohne Treffer dieselbe Instanz)', () => {
    const history = [entry('a'), entry('b'), entry('a')];
    expect(removeFromPlayHistory(history, 'a').map((e) => e.trackId)).toEqual(['b']);
    expect(removeFromPlayHistory(history, 'x')).toBe(history);
  });
  it('replaceInPlayHistory tauscht die ID und zieht aufeinanderfolgende Dubletten zusammen', () => {
    const history = [entry('a'), entry('b'), entry('c')];
    expect(replaceInPlayHistory(history, 'b', 'a').map((e) => e.trackId)).toEqual(['a', 'c']);
    expect(replaceInPlayHistory(history, 'x', 'a')).toBe(history);
  });
  it('uniqueHistoryTrackIds: eindeutig, in Verlaufsreihenfolge', () => {
    expect(uniqueHistoryTrackIds([entry('a'), entry('b'), entry('a'), entry('c')])).toEqual(['a', 'b', 'c']);
  });
});
