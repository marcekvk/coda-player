import type { CodaPlaylist, CodaSource, CodaTrack } from '../types/music';

/**
 * Plan für "Quelle vergessen": welche Titel und Playlists eine Quelle hinterlässt. Rein (ohne Store), damit die Regeln
 * getestet sind und Store, Anzeige und Tests dieselbe Entscheidung nutzen.
 *
 * - Titel, die nur aus dieser Quelle stammen, fallen weg.
 * - Titel mit weiteren Quellen (z. B. lokale Datei) bleiben; nur die Quelle wird entfernt (inkl. ihrer Track-ID).
 * - Playlists, die von dieser Quelle gespiegelt wurden, fallen weg. Eigene Playlists bleiben, ohne die entfernten Titel.
 */
export interface SourceForgetPlan {
  removedTrackIds: Set<string>;
  removedPlaylistIds: Set<string>;
  tracks: CodaTrack[];
  playlists: CodaPlaylist[];
}

/** Der Titel ohne Angaben zur Datei auf diesem Rechner (Pfad, Ordner-Quelle, Dateistand, „Datei fehlt“). */
function withoutLocalFile(track: CodaTrack): CodaTrack {
  const { localPath: _path, localSourceId: _root, fileSize: _size, fileMtimeMs: _mtime, missing: _missing, ...rest } = track;
  return rest;
}

/** Angaben, die zu genau einer Quelle gehören, entfernen. */
function withoutSourceDetails(track: CodaTrack, source: CodaSource): CodaTrack {
  if (source === 'local') {
    return withoutLocalFile(track);
  }
  if (source === 'tidal') {
    const { tidalAlbumId: _album, ...rest } = track;
    return rest;
  }
  return track;
}

export function planSourceForget(
  tracks: readonly CodaTrack[],
  playlists: readonly CodaPlaylist[],
  source: CodaSource,
): SourceForgetPlan {
  const removedTrackIds = new Set<string>();
  const keptTracks: CodaTrack[] = [];
  for (const track of tracks) {
    if (!track.sources.includes(source)) {
      keptTracks.push(track);
      continue;
    }
    const remaining = track.sources.filter((s) => s !== source);
    if (remaining.length === 0) {
      removedTrackIds.add(track.id);
      continue;
    }
    const { [source]: _dropped, ...sourceIds } = track.sourceIds ?? {};
    keptTracks.push({
      ...withoutSourceDetails(track, source),
      sources: remaining,
      sourceIds: Object.keys(sourceIds).length > 0 ? sourceIds : undefined,
      activeSource: track.activeSource === source ? remaining[0] : track.activeSource,
    });
  }

  const removedPlaylistIds = new Set<string>();
  const keptPlaylists: CodaPlaylist[] = [];
  for (const playlist of playlists) {
    if (playlist.origin?.source === source) {
      removedPlaylistIds.add(playlist.id);
      continue;
    }
    keptPlaylists.push(
      removedTrackIds.size > 0 && playlist.trackIds.some((id) => removedTrackIds.has(id))
        ? { ...playlist, trackIds: playlist.trackIds.filter((id) => !removedTrackIds.has(id)) }
        : playlist,
    );
  }

  return { removedTrackIds, removedPlaylistIds, tracks: keptTracks, playlists: keptPlaylists };
}
