import type { CodaPlaylist, CodaPlaylistFolder } from '../types/music';

/**
 * Hilfen für Playlist-Ordner. Das Datenmodell erlaubt Verschachtelung (`parentId`), die
 * Oberfläche zeigt vorerst nur die oberste Ebene; Ordner tieferer Ebenen und Playlists darin
 * gelten für die Anzeige als Teil der Wurzel, damit nichts unsichtbar wird.
 */

/** Ordner der obersten Ebene (kein oder unbekannter Elternordner), in Reihenfolge der Anlage. */
export function topLevelFolders(folders: readonly CodaPlaylistFolder[]): CodaPlaylistFolder[] {
  const known = new Set(folders.map((f) => f.id));
  return folders.filter((f) => !f.parentId || !known.has(f.parentId));
}

/** Angezeigter Ordner einer Playlist; `null` = Wurzel (auch bei fehlendem oder unbekanntem Ordner). */
export function visibleFolderId(
  playlist: Pick<CodaPlaylist, 'folderId'>,
  folders: readonly CodaPlaylistFolder[],
): string | null {
  const id = playlist.folderId;
  return id && topLevelFolders(folders).some((f) => f.id === id) ? id : null;
}

/** Playlists, die in der Ansicht von `folderId` (`null` = Wurzel) erscheinen. */
export function playlistsInFolder(
  playlists: readonly CodaPlaylist[],
  folders: readonly CodaPlaylistFolder[],
  folderId: string | null,
): CodaPlaylist[] {
  return playlists.filter((p) => visibleFolderId(p, folders) === folderId);
}

/** Anzahl Playlists je angezeigtem Ordner (Ordner ohne Playlists fehlen nicht, sondern haben 0). */
export function playlistCountByFolder(
  playlists: readonly CodaPlaylist[],
  folders: readonly CodaPlaylistFolder[],
): Map<string, number> {
  const counts = new Map<string, number>(topLevelFolders(folders).map((f) => [f.id, 0] as const));
  for (const playlist of playlists) {
    const id = visibleFolderId(playlist, folders);
    if (id !== null) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}
