import { t } from '../i18n';
import { normalizeSearchText } from '../store/useCodaStore';
import type { CodaPlaylist, CodaSource } from '../types/music';

/**
 * "own": in Coda angelegt (ohne Herkunft). "local": enthält mindestens einen lokalen Titel.
 * Quellen-Filter ("spotify", …): gespiegelt aus dieser Quelle.
 */
export type PlaylistFilter = 'all' | 'own' | 'local' | CodaSource;

export const PLAYLIST_FILTER_STORAGE_KEY = 'coda-playlist-filter';

/** Beschriftung eines Filter-Chips in der aktiven Sprache. */
export function playlistFilterLabel(filter: PlaylistFilter): string {
  switch (filter) {
    case 'all':
      return t('playlistFilter.all');
    case 'own':
      return t('playlistFilter.own');
    default:
      return t(`source.${filter}`);
  }
}

const FILTER_ORDER: PlaylistFilter[] = ['all', 'own', 'local', 'spotify', 'tidal', 'apple'];

export function parsePlaylistFilter(raw: string | null): PlaylistFilter {
  return FILTER_ORDER.includes(raw as PlaylistFilter) ? (raw as PlaylistFilter) : 'all';
}

/** Playlist-Titel-IDs, die als lokale Datei vorliegen. */
export function localTrackIdSet(tracks: { id: string; sources: CodaSource[] }[]): Set<string> {
  return new Set(tracks.filter((t) => t.sources.includes('local')).map((t) => t.id));
}

export function matchesPlaylistFilter(
  playlist: CodaPlaylist,
  filter: PlaylistFilter,
  localTrackIds: ReadonlySet<string>,
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'own':
      return playlist.origin === undefined;
    case 'local':
      return playlist.trackIds.some((id) => localTrackIds.has(id));
    default:
      return playlist.origin?.source === filter;
  }
}

export function filterPlaylists(
  playlists: CodaPlaylist[],
  filter: PlaylistFilter,
  localTrackIds: ReadonlySet<string>,
): CodaPlaylist[] {
  return playlists.filter((playlist) => matchesPlaylistFilter(playlist, filter, localTrackIds));
}

/** Suche nach Name und Beschreibung, unabhängig von Groß-/Kleinschreibung und Akzenten. */
export function searchPlaylists(playlists: CodaPlaylist[], query: string): CodaPlaylist[] {
  const needle = normalizeSearchText(query);
  if (!needle) {
    return playlists;
  }
  return playlists.filter((playlist) =>
    [playlist.name, playlist.description ?? ''].some((field) =>
      normalizeSearchText(field).includes(needle),
    ),
  );
}

/**
 * Filter, die einen Chip bekommen: "Alle" immer, die übrigen nur bei mindestens einem Treffer.
 * Der Anzeigewert ist die Anzahl.
 */
export function playlistFilterOptions(
  playlists: CodaPlaylist[],
  localTrackIds: ReadonlySet<string>,
): { filter: PlaylistFilter; label: string; count: number }[] {
  return FILTER_ORDER.map((filter) => ({
    filter,
    label: playlistFilterLabel(filter),
    count: filterPlaylists(playlists, filter, localTrackIds).length,
  })).filter((option) => option.filter === 'all' || option.count > 0);
}
