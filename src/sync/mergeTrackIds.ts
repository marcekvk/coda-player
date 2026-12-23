import type { CodaSource, CodaTrack } from '../types/music';

/**
 * Neue Titelliste einer gespiegelten Playlist: erst die Titel der Quellplaylist in deren
 * Reihenfolge (ohne Doppelte), danach Titel, die schon in der Playlist lagen, aber nicht von
 * `source` stammen (z. B. lokale Dateien, die der Nutzer selbst hinzugefügt hat). Alles andere
 * aus der alten Liste wurde in der Quelle entfernt und fällt weg.
 */
export function mergeMirroredTrackIds(
  existingIds: readonly string[],
  sourceIds: readonly string[],
  tracks: readonly CodaTrack[],
  source: CodaSource,
): string[] {
  const merged = [...new Set(sourceIds)];
  const inSource = new Set(merged);
  const byId = new Map(tracks.map((track) => [track.id, track] as const));
  for (const id of existingIds) {
    const track = byId.get(id);
    if (track && !inSource.has(id) && !track.sources.includes(source)) {
      merged.push(id);
      inSource.add(id);
    }
  }
  return merged;
}
