export type RepeatMode = 'off' | 'all' | 'one';

export const REPEAT_CYCLE: Record<RepeatMode, RepeatMode> = {
  off: 'all',
  all: 'one',
  one: 'off',
};

export interface PickNextInput {
  /** Reihenfolge der Liste, aus der abgespielt wird (Bibliothek, Playlist …). Nur bekannte Track-IDs. */
  contextIds: string[];
  /** Position in `contextIds`, von der aus weitergespielt wird (aktueller Titel bzw. zuletzt gespielter Kontext-Titel). */
  cursorId: string | null;
  /** Manuell eingereihte Titel; haben Vorrang vor dem Kontext. Nur bekannte Track-IDs. */
  queue: string[];
  shuffle: boolean;
  repeat: RepeatMode;
  /** Liefert Werte in [0, 1); austauschbar für Tests. */
  random?: () => number;
}

export interface PickResult {
  trackId: string;
  fromQueue: boolean;
}

/** Wählt den nächsten Titel oder `null`, wenn die Wiedergabe enden soll. */
export function pickNext({
  contextIds,
  cursorId,
  queue,
  shuffle,
  repeat,
  random = Math.random,
}: PickNextInput): PickResult | null {
  if (queue.length > 0) {
    return { trackId: queue[0], fromQueue: true };
  }
  if (contextIds.length === 0) {
    return null;
  }

  if (shuffle) {
    const candidates = contextIds.filter((id) => id !== cursorId);
    if (candidates.length > 0) {
      const index = Math.min(candidates.length - 1, Math.floor(random() * candidates.length));
      return { trackId: candidates[index], fromQueue: false };
    }
    // Nur ein Titel im Kontext: nur bei "alle wiederholen" noch einmal.
    return repeat === 'all' ? { trackId: contextIds[0], fromQueue: false } : null;
  }

  const index = cursorId === null ? -1 : contextIds.indexOf(cursorId);
  if (index === -1) {
    return { trackId: contextIds[0], fromQueue: false };
  }
  if (index + 1 < contextIds.length) {
    return { trackId: contextIds[index + 1], fromQueue: false };
  }
  return repeat === 'all' ? { trackId: contextIds[0], fromQueue: false } : null;
}

/** Vorheriger Titel im Kontext (ohne Shuffle); `null` am Anfang, außer bei "alle wiederholen". */
export function pickPrevious(
  contextIds: string[],
  cursorId: string | null,
  repeat: RepeatMode,
): string | null {
  const index = cursorId === null ? -1 : contextIds.indexOf(cursorId);
  if (index > 0) {
    return contextIds[index - 1];
  }
  if (index === 0 && repeat === 'all' && contextIds.length > 1) {
    return contextIds[contextIds.length - 1];
  }
  return null;
}

export const HISTORY_LIMIT = 50;

export function pushHistory(history: string[], trackId: string): string[] {
  const next = history[history.length - 1] === trackId ? history : [...history, trackId];
  return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next;
}

/** Ab dieser Wiedergabeposition springt "Zurück" an den Titelanfang statt zum vorherigen Titel. */
export const RESTART_THRESHOLD_SEC = 3;

/**
 * Verschiebt den Eintrag an Position `from` so, dass er danach an Position `to` steht (beides Indizes der Liste vor
 * dem Verschieben; Einträge dazwischen rücken um eins). Arbeitet über Indizes, weil dieselbe Titel-ID mehrfach in der
 * Warteschlange stehen kann. Ungültige oder nicht ganzzahlige Indizes und `from === to` ändern nichts: dann kommt
 * dieselbe Liste (gleiche Referenz) zurück, sonst eine neue mit unveränderter Länge.
 */
export function moveIndex<T>(list: readonly T[], from: number, to: number): readonly T[] {
  const valid = (index: number) => Number.isInteger(index) && index >= 0 && index < list.length;
  if (!valid(from) || !valid(to) || from === to) {
    return list;
  }
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
