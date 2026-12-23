import { describe, expect, it } from 'vitest';
import {
  EMPTY_HISTORY,
  HISTORY_LIMIT,
  canGoBack,
  canGoForward,
  normalizeLocation,
  recordLocation,
  sameLocation,
  stepHistory,
  useNavHistoryStore,
} from './navHistory';
import type { HistoryState, NavLocation } from './navHistory';

const loc = (overrides: Partial<NavLocation> = {}): NavLocation => ({
  view: 'library',
  folderId: null,
  artistKey: null,
  albumKey: null,
  ...overrides,
});

const record = (...locations: NavLocation[]): HistoryState => locations.reduce(recordLocation, EMPTY_HISTORY);
const current = (state: HistoryState) => state.entries[state.index];

describe('normalizeLocation / sameLocation', () => {
  it('setzt Felder zurück, die für die Ansicht ohne Bedeutung sind', () => {
    expect(normalizeLocation(loc({ view: 'library', folderId: 'f', artistKey: 'k' }))).toEqual(loc());
    expect(normalizeLocation(loc({ view: 'playlists', folderId: 'f', artistKey: 'k' }))).toEqual(loc({ view: 'playlists', folderId: 'f' }));
    expect(normalizeLocation(loc({ view: 'artists', artistKey: 'k', folderId: 'f' }))).toEqual(loc({ view: 'artists', artistKey: 'k' }));
  });

  it('vergleicht alle Felder', () => {
    expect(sameLocation(loc(), loc())).toBe(true);
    expect(sameLocation(loc(), loc({ albumKey: 'a' }))).toBe(false);
    expect(sameLocation(loc({ view: 'queue' }), loc())).toBe(false);
    expect(sameLocation(null, loc())).toBe(false);
  });
});

describe('recordLocation', () => {
  it('der erste Ort ist der Anfang; ohne Zurück-Ziel', () => {
    const state = record(loc({ view: 'discover' }));
    expect(state.entries).toHaveLength(1);
    expect(canGoBack(state)).toBe(false);
    expect(canGoForward(state)).toBe(false);
  });

  it('derselbe Ort noch einmal ergibt keinen neuen Eintrag', () => {
    const state = record(loc(), loc(), loc());
    expect(state.entries).toHaveLength(1);
  });

  it('Ansichtswechsel und Öffnen von Album, Playlist, Künstler und Ordner sind eigene Schritte', () => {
    const state = record(
      loc({ view: 'discover' }),
      loc({ view: 'library' }),
      loc({ view: 'library', albumKey: 'album-1' }),
      loc({ view: 'artists', artistKey: 'k' }),
      loc({ view: 'playlists', folderId: 'f' }),
      loc({ view: 'playlists', folderId: 'f', albumKey: '\u0000playlist\u0000p' }),
    );
    expect(state.entries.map((e) => `${e.view}|${e.albumKey ?? ''}|${e.artistKey ?? ''}|${e.folderId ?? ''}`)).toEqual([
      'discover|||',
      'library|||',
      'library|album-1||',
      'artists||k|',
      'playlists|||f',
      'playlists|\u0000playlist\u0000p||f',
    ]);
    expect(state.index).toBe(5);
  });

  it('ein neuer Ort nach einem Schritt zurück verwirft den Vorwärts-Teil (wie im Browser)', () => {
    let state = record(loc({ view: 'discover' }), loc({ view: 'library' }), loc({ view: 'artists' }));
    state = stepHistory(stepHistory(state, -1), -1);
    expect(canGoForward(state)).toBe(true);
    state = recordLocation(state, loc({ view: 'queue' }));
    expect(state.entries.map((e) => e.view)).toEqual(['discover', 'queue']);
    expect(canGoForward(state)).toBe(false);
    expect(canGoBack(state)).toBe(true);
  });

  it('Album schließen auf den Ort davor zählt als Schritt zurück: "Vor" öffnet es wieder, nichts doppelt', () => {
    let state = record(loc(), loc({ albumKey: 'a' }));
    state = recordLocation(state, loc());
    expect(state.entries).toHaveLength(2);
    expect(state.index).toBe(0);
    expect(canGoForward(state)).toBe(true);
    expect(current(stepHistory(state, 1)).albumKey).toBe('a');
  });

  it('Album schließen auf einen anderen Ort ist ein normaler neuer Eintrag', () => {
    const state = record(loc(), loc({ albumKey: 'a' }), loc({ view: 'queue' }));
    expect(state.entries).toHaveLength(3);
    expect(current(state).view).toBe('queue');
  });

  it('begrenzt den Stapel auf HISTORY_LIMIT und behält die neuesten Einträge', () => {
    let state: HistoryState = EMPTY_HISTORY;
    for (let i = 0; i < HISTORY_LIMIT + 20; i += 1) {
      state = recordLocation(state, loc({ view: 'artists', artistKey: `k${i}` }));
    }
    expect(state.entries).toHaveLength(HISTORY_LIMIT);
    expect(state.index).toBe(HISTORY_LIMIT - 1);
    expect(current(state).artistKey).toBe(`k${HISTORY_LIMIT + 19}`);
    expect(state.entries[0].artistKey).toBe('k20');
  });
});

describe('stepHistory', () => {
  it('geht zurück und vor und bleibt an den Enden stehen', () => {
    const state = record(loc({ view: 'discover' }), loc({ view: 'library' }));
    expect(stepHistory(state, 1)).toBe(state);
    const back = stepHistory(state, -1);
    expect(current(back).view).toBe('discover');
    expect(stepHistory(back, -1)).toBe(back);
    expect(current(stepHistory(back, 1)).view).toBe('library');
  });
});

describe('useNavHistoryStore', () => {
  it('step liefert den Zielort oder null und reset leert den Verlauf', () => {
    const store = useNavHistoryStore.getState();
    store.record(loc({ view: 'discover' }));
    store.record(loc({ view: 'library' }));
    expect(useNavHistoryStore.getState().step(1)).toBeNull();
    expect(useNavHistoryStore.getState().step(-1)?.view).toBe('discover');
    expect(useNavHistoryStore.getState().step(-1)).toBeNull();
    useNavHistoryStore.getState().reset();
    expect(useNavHistoryStore.getState().entries).toEqual([]);
  });
});
