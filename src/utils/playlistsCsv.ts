import { t } from '../i18n';
import type { CodaPlaylist, CodaTrack } from '../types/music';
import { playlistDisplayName } from './playlistFavorites';
import { goneTrackIdSet } from './playlistGone';
import { sourceLabel } from './formatters';
import { toCsv } from './recordsCsv';

/**
 * Playlists als CSV (Semikolon, UTF-8 mit BOM), eine Zeile je Titel. Die ISRC und die IDs der Dienste stehen dabei, damit
 * sich die Titel auch ohne Coda wiederfinden lassen.
 */
export function playlistsToCsv(
  playlists: readonly CodaPlaylist[],
  tracks: readonly CodaTrack[],
  favoritesId: string | null = null,
): string {
  const byId = new Map(tracks.map((track) => [track.id, track] as const));
  const header = [
    t('playlistsCsv.playlist'),
    t('playlistsCsv.source'),
    t('playlistsCsv.position'),
    t('tracks.col.title'),
    t('recordsCsv.col.artist'),
    t('playlistsCsv.album'),
    t('playlistsCsv.year'),
    t('playlistsCsv.seconds'),
    'ISRC',
    'Spotify-ID',
    'Tidal-ID',
    t('playlists.onlyInCoda'),
  ];
  const rows = playlists.flatMap((playlist) => {
    const gone = goneTrackIdSet(playlist);
    return playlist.trackIds
      .flatMap((id) => byId.get(id) ?? [])
      .map((track, index) => [
        playlistDisplayName(playlist, favoritesId),
        playlist.origin ? sourceLabel(playlist.origin.source) : 'Coda',
        String(index + 1),
        track.title,
        track.artist,
        track.album,
        track.year ? String(track.year) : '',
        String(Math.round(track.durationSec)),
        track.isrc,
        track.sourceIds?.spotify ?? '',
        track.sourceIds?.tidal ?? '',
        gone.has(track.id) || playlist.origin?.missingSince ? 'x' : '',
      ]);
  });
  return toCsv([header, ...rows]);
}

export function playlistCsvFileName(name: string): string {
  return `coda-playlist-${name.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 80)}.csv`;
}

export const ALL_PLAYLISTS_CSV_FILE = 'coda-playlists.csv';
