import type { PlayHistoryEntry } from '../types/music';

/**
 * Wiedergabeverlauf (Haupt-Store, Feld `playHistory`): die zuletzt gespielten Titel mit Zeitpunkt, neueste zuerst,
 * höchstens `PLAY_HISTORY_LIMIT` Einträge. Reine Funktionen; das flüchtige "Zurück"-Gedächtnis des Players
 * (`history` in `queue.ts`) ist etwas anderes.
 */

export const PLAY_HISTORY_LIMIT = 500;

/** Begrenzt auf die neuesten `limit` Einträge (der Verlauf ist neueste zuerst sortiert). */
export function limitPlayHistory(
  history: PlayHistoryEntry[],
  limit: number = PLAY_HISTORY_LIMIT,
): PlayHistoryEntry[] {
  return history.length > limit ? history.slice(0, limit) : history;
}

/**
 * Zeichnet das Abspielen von `trackId` auf (vorn eingefügt, auf das Limit begrenzt). Ist der Titel schon der
 * neueste Eintrag (Weiter/Zurück auf denselben Titel, erneutes Abspielen des laufenden Titels), bleibt der Verlauf
 * unverändert (selbe Array-Instanz): keine Doppelung hintereinander.
 */
export function recordPlay(
  history: PlayHistoryEntry[],
  trackId: string,
  playedAt: string,
  limit: number = PLAY_HISTORY_LIMIT,
): PlayHistoryEntry[] {
  if (history[0]?.trackId === trackId) {
    return history;
  }
  return limitPlayHistory([{ trackId, playedAt }, ...history], limit);
}

/** Bereinigt den gespeicherten Verlauf: nur Einträge mit ID und gültigem Zeitpunkt, begrenzt auf das Limit. */
export function sanitizePlayHistory(value: unknown): PlayHistoryEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: PlayHistoryEntry[] = [];
  for (const entry of value) {
    if (result.length >= PLAY_HISTORY_LIMIT) {
      break;
    }
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const { trackId, playedAt } = entry as Record<string, unknown>;
    if (typeof trackId === 'string' && trackId !== '' && typeof playedAt === 'string' && !Number.isNaN(new Date(playedAt).getTime())) {
      result.push({ trackId, playedAt });
    }
  }
  return result;
}

/** Entfernt alle Einträge des Titels. */
export function removeFromPlayHistory(history: PlayHistoryEntry[], trackId: string): PlayHistoryEntry[] {
  return history.some((entry) => entry.trackId === trackId) ? history.filter((entry) => entry.trackId !== trackId) : history;
}

/** Ersetzt `fromId` durch `intoId` (Titel zusammengeführt); danach direkt aufeinanderfolgende Dubletten zusammenziehen. */
export function replaceInPlayHistory(
  history: PlayHistoryEntry[],
  fromId: string,
  intoId: string,
): PlayHistoryEntry[] {
  if (!history.some((entry) => entry.trackId === fromId)) {
    return history;
  }
  const result: PlayHistoryEntry[] = [];
  for (const entry of history) {
    const next = entry.trackId === fromId ? { ...entry, trackId: intoId } : entry;
    if (result[result.length - 1]?.trackId !== next.trackId) {
      result.push(next);
    }
  }
  return result;
}

/** Titel-IDs des Verlaufs, eindeutig, in der Reihenfolge des Verlaufs (neueste zuerst). */
export function uniqueHistoryTrackIds(entries: readonly PlayHistoryEntry[]): string[] {
  return [...new Set(entries.map((entry) => entry.trackId))];
}
