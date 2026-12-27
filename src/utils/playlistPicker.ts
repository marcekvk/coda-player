import type { CodaPlaylist, CodaSource } from '../types/music';
import { searchPlaylists } from './playlistFilter';

/** Gruppe im Auswahl-Menü "Zu Playlist hinzufügen": eigene Playlists oder die Playlists einer Quelle. */
export type PickerGroupKey = 'own' | `source:${CodaSource}`;

export interface PickerGroup {
  key: PickerGroupKey;
  playlists: CodaPlaylist[];
}

/** Reihenfolge der Quellen-Gruppen (eigene Playlists stehen immer zuerst). */
const SOURCE_ORDER: readonly CodaSource[] = ['spotify', 'tidal', 'apple', 'local'];
const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

/**
 * Gruppiert die Playlists für die Auswahl: zuerst "Eigene" (Lieblingslieder oben, dann alphabetisch), danach je Quelle
 * eine Gruppe (alphabetisch). Die Suche filtert vorher (Groß-/Kleinschreibung und Akzente egal). Leere Gruppen fallen weg.
 */
export function groupPlaylistsForPicker(
  playlists: readonly CodaPlaylist[],
  favoritesPlaylistId: string | null,
  query: string,
): PickerGroup[] {
  const matching = searchPlaylists([...playlists], query);
  const byName = (a: CodaPlaylist, b: CodaPlaylist) => collator.compare(a.name, b.name);
  const favoritesFirst = (a: CodaPlaylist, b: CodaPlaylist) =>
    Number(b.id === favoritesPlaylistId) - Number(a.id === favoritesPlaylistId) || byName(a, b);

  const own = matching.filter((p) => !p.origin).sort(favoritesFirst);
  const sources = [...new Set(matching.flatMap((p) => (p.origin ? [p.origin.source] : [])))].sort(
    (a, b) => SOURCE_ORDER.indexOf(a) - SOURCE_ORDER.indexOf(b),
  );
  const groups: PickerGroup[] = [{ key: 'own', playlists: own }];
  for (const source of sources) {
    groups.push({
      key: `source:${source}`,
      playlists: matching.filter((p) => p.origin?.source === source).sort(byName),
    });
  }
  return groups.filter((group) => group.playlists.length > 0);
}
