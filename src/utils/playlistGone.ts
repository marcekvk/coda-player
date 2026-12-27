import type { CodaPlaylist } from '../types/music';

/** Titel einer gespiegelten Playlist, die beim letzten Sync nicht (mehr) in der Playlist des Dienstes standen. */
export function goneTrackIdSet(playlist: Pick<CodaPlaylist, 'trackIds' | 'goneTrackIds'>): ReadonlySet<string> {
  const present = new Set(playlist.trackIds);
  return new Set(Array.isArray(playlist.goneTrackIds) ? playlist.goneTrackIds.filter((id) => present.has(id)) : []);
}
