import type { CodaPlaylist } from '../types/music';

/**
 * Die Playlist, aus der gerade gespielt wird: die, deren Titel genau dem Wiedergabe-Kontext entsprechen (gleiche Titel,
 * Reihenfolge egal, damit auch Zufallswiedergabe zählt). Leer, wenn der Kontext zu keiner Playlist passt, etwa nach dem
 * Abspielen eines einzelnen Titels von woanders. Bei mehreren Treffern gewinnt die zuerst gelistete.
 */
export function playlistForContext(playlists: readonly CodaPlaylist[], contextIds: readonly string[]): CodaPlaylist | null {
  if (contextIds.length === 0) {
    return null;
  }
  const wanted = new Set(contextIds);
  return (
    playlists.find(
      (playlist) =>
        playlist.trackIds.length === wanted.size && playlist.trackIds.every((id) => wanted.has(id)),
    ) ?? null
  );
}
