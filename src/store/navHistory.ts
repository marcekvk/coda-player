import { create } from 'zustand';
import type { ViewId } from '../components/Sidebar';

/**
 * Verlauf der Ansichtswechsel (Zurück/Vor in der Kopfzeile, wie der Browser-Verlauf).
 *
 * Ein Eintrag ist ein Ort in der App: Hauptbereich, ggf. geöffneter Ordner, geöffneter Künstler
 * und geöffnetes Album (auch Platte und Playlist sind ein Dialog über der Ansicht; ihr Schlüssel steht in `albumKey`). Der Stapel liegt bewusst NUR im Arbeitsspeicher: Er verweist auf Schlüssel und Ids, die
 * beim nächsten Start nicht mehr existieren müssen, und ein frisch gestartetes Programm beginnt wie ein neuer
 * Browser-Tab ohne Zurück-Ziel. Er ist auf `HISTORY_LIMIT` Einträge begrenzt.
 */
export interface NavLocation {
  view: ViewId;
  /** Geöffneter Ordner (nur Ansicht "Playlists"). */
  folderId: string | null;
  /** Geöffneter Künstler (nur Ansicht "Künstler"). */
  artistKey: string | null;
  /** Geöffnetes Album, Platte oder Playlist (Dialog über der Ansicht; Schlüssel wie in `AlbumRequest.key`). */
  albumKey: string | null;
}

export const HISTORY_LIMIT = 100;

/** Setzt Felder zurück, die für die Ansicht keine Bedeutung haben, damit gleiche Orte gleich aussehen. */
export function normalizeLocation(location: NavLocation): NavLocation {
  return {
    view: location.view,
    folderId: location.view === 'playlists' ? location.folderId : null,
    artistKey: location.view === 'artists' ? location.artistKey : null,
    albumKey: location.albumKey,
  };
}

export function sameLocation(a: NavLocation | null | undefined, b: NavLocation | null | undefined): boolean {
  if (!a || !b) {
    return a === b;
  }
  return (
    a.view === b.view &&
    a.folderId === b.folderId &&
    a.artistKey === b.artistKey &&
    a.albumKey === b.albumKey
  );
}

export interface HistoryState {
  entries: NavLocation[];
  /** Position des aktuellen Ortes in `entries`; -1 solange noch nichts aufgezeichnet ist. */
  index: number;
}

export const EMPTY_HISTORY: HistoryState = { entries: [], index: -1 };

/**
 * Zeichnet den aktuellen Ort auf. Gleicher Ort wie der aktuelle Eintrag: nichts. Ein neuer Ort verwirft
 * den Vorwärts-Teil (wie im Browser). Schließt der Nutzer ein Album und landet damit genau auf dem Ort davor,
 * zählt das als Schritt zurück: "Vor" öffnet das Album wieder, und der Stapel füllt sich nicht mit Doppelten.
 */
export function recordLocation(state: HistoryState, raw: NavLocation): HistoryState {
  const location = normalizeLocation(raw);
  if (state.index < 0) {
    return { entries: [location], index: 0 };
  }
  const current = state.entries[state.index];
  if (sameLocation(current, location)) {
    return state;
  }
  if (current.albumKey !== null && location.albumKey === null && sameLocation(state.entries[state.index - 1], location)) {
    return { entries: state.entries, index: state.index - 1 };
  }
  const entries = [...state.entries.slice(0, state.index + 1), location];
  const overflow = Math.max(0, entries.length - HISTORY_LIMIT);
  return { entries: overflow > 0 ? entries.slice(overflow) : entries, index: entries.length - overflow - 1 };
}

/** Geht `delta` Schritte (negativ = zurück); ohne Ziel bleibt der Stapel unverändert. */
export function stepHistory(state: HistoryState, delta: number): HistoryState {
  const index = state.index + delta;
  return index < 0 || index >= state.entries.length ? state : { entries: state.entries, index };
}

export const canGoBack = (state: HistoryState): boolean => state.index > 0;
export const canGoForward = (state: HistoryState): boolean => state.index >= 0 && state.index < state.entries.length - 1;

interface NavHistoryStore extends HistoryState {
  record: (location: NavLocation) => void;
  /** Geht einen Schritt und liefert den Zielort; `null`, wenn es kein Ziel gibt. */
  step: (delta: -1 | 1) => NavLocation | null;
  reset: () => void;
}

export const useNavHistoryStore = create<NavHistoryStore>((set, get) => ({
  ...EMPTY_HISTORY,
  record: (location) => {
    const next = recordLocation(get(), location);
    if (next !== get()) {
      set({ entries: next.entries, index: next.index });
    }
  },
  step: (delta) => {
    const state = get();
    const next = stepHistory(state, delta);
    if (next === state) {
      return null;
    }
    set({ index: next.index });
    return next.entries[next.index];
  },
  reset: () => set({ ...EMPTY_HISTORY }),
}));
