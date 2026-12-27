import type { CodaSource, CodaTrack } from '../types/music';

export interface MergedTrackIds {
  trackIds: string[];
  /** Titel von `source`, die in der Playlist des Dienstes nicht (mehr) stehen. */
  goneTrackIds: string[];
}

/**
 * Neue Titelliste einer gespiegelten Playlist: die Titel der Quellplaylist in deren Reihenfolge (ohne Doppelte). Der Sync
 * entfernt nichts: Titel von `source`, die dort fehlen, bleiben hinter ihrem bisherigen Vorgänger stehen und werden als
 * `goneTrackIds` gemeldet. Titel anderer Quellen (z. B. selbst hinzugefügte lokale Dateien) stehen wie bisher am Ende.
 */
export function mergeMirroredTrackIds(
  existingIds: readonly string[],
  sourceIds: readonly string[],
  tracks: readonly CodaTrack[],
  source: CodaSource,
): MergedTrackIds {
  const fromSource = [...new Set(sourceIds)];
  const inSource = new Set(fromSource);
  const byId = new Map(tracks.map((track) => [track.id, track] as const));
  const goneTrackIds: string[] = [];
  const others: string[] = [];
  /** Fehlende Titel je Vorgänger aus der Quelle; `null` = vor dem ersten. */
  const goneAfter = new Map<string | null, string[]>();
  let anchor: string | null = null;
  for (const id of new Set(existingIds)) {
    if (inSource.has(id)) {
      anchor = id;
      continue;
    }
    const track = byId.get(id);
    if (!track) {
      continue;
    }
    if (track.sources.includes(source)) {
      goneTrackIds.push(id);
      goneAfter.set(anchor, [...(goneAfter.get(anchor) ?? []), id]);
    } else {
      others.push(id);
    }
  }
  const trackIds = [
    ...(goneAfter.get(null) ?? []),
    ...fromSource.flatMap((id) => [id, ...(goneAfter.get(id) ?? [])]),
    ...others,
  ];
  return { trackIds, goneTrackIds };
}
