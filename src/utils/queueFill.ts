import type { CodaTrack, SourceFilter } from '../types/music';
import { playsInCoda } from '../tidal/playable';
import { sampleItems } from './sample';
import { filterTracksBySource } from './sourceFilters';

/** Auswahl für "Zufällig füllen": Anzahl der Titel. */
export const QUEUE_FILL_SIZES = [10, 25, 50] as const;
export type QueueFillSize = (typeof QUEUE_FILL_SIZES)[number];
export const DEFAULT_QUEUE_FILL_SIZE: QueueFillSize = 25;

export interface QueueFillInput {
  tracks: readonly CodaTrack[];
  count: number;
  /** Titel-IDs, die nicht noch einmal vorkommen sollen (bereits in der Warteschlange, laufender Titel). */
  exclude?: ReadonlySet<string>;
  /** Quellenfilter der Kollektion; `undefined` oder `all` = keine Einschränkung. */
  sourceFilter?: SourceFilter;
  /** Startwert des Zufallsgenerators (siehe `sampleItems`): gleicher Wert, gleiche Auswahl. */
  seed: number;
}

/**
 * Wählt bis zu `count` zufällige, abspielbare Titel: ohne Dubletten (auch nicht gegenüber `exclude`), ohne Titel,
 * deren Datei fehlt (`missing`) oder die nur in Tidal laufen, und nur aus der gewählten Quelle (gleiche Logik wie der globale Quellenfilter).
 * Gibt die Titel-IDs in der gewürfelten Reihenfolge zurück; weniger als `count`, wenn nicht genug Titel passen.
 */
export function pickFillTrackIds({ tracks, count, exclude, sourceFilter = 'all', seed }: QueueFillInput): string[] {
  const seen = new Set<string>(exclude ?? []);
  const candidates: CodaTrack[] = [];
  for (const track of filterTracksBySource([...tracks], sourceFilter)) {
    if (track.missing === true || !playsInCoda(track) || seen.has(track.id)) {
      continue;
    }
    seen.add(track.id);
    candidates.push(track);
  }
  return sampleItems(candidates, count, seed).map((track) => track.id);
}
