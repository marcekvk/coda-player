import { normalizeSearchText } from '../store/useCodaStore';
import type { CodaPlaylist, CodaTrack, CollectionRecord } from '../types/music';
import { groupTracksByAlbumCached } from './albums';
import type { AlbumGroup } from './albums';
import { groupTracksByArtistCached } from './artists';
import type { ArtistGroup } from './artists';
import { searchPlaylists } from './playlistFilter';
import { recordOnlyAlbums } from './recordAlbums';

/** Anzahl Treffer je Gruppe im Ergebnis-Popup. */
export const GLOBAL_RESULT_LIMITS = { tracks: 5, albums: 4, artists: 4, playlists: 4 } as const;

export interface GlobalSearchResults {
  tracks: CodaTrack[];
  albums: AlbumGroup[];
  artists: ArtistGroup[];
  playlists: CodaPlaylist[];
}

export const EMPTY_GLOBAL_RESULTS: GlobalSearchResults = { tracks: [], albums: [], artists: [], playlists: [] };

export const hasGlobalResults = (results: GlobalSearchResults): boolean =>
  results.tracks.length + results.albums.length + results.artists.length + results.playlists.length > 0;

/**
 * Globale Suche (Home): Titel (Titel, Künstler, Album), Alben (Album, Künstler), Künstler (Name) und
 * Playlists (Name, Beschreibung). Normalisiert (Kleinschreibung, Akzente); leere Suche = keine Treffer.
 * Die Quellenfilter der Kollektion gelten hier nicht. Mit `records` zählen auch Platten ohne Titel ("Nur Platte") als Alben
 * (Treffer über Album und Künstler); Platten mit Dateien sind schon über ihr Album gefunden.
 */
export function searchEverything(
  query: string,
  data: { tracks: CodaTrack[]; playlists: CodaPlaylist[]; records?: readonly CollectionRecord[] },
  limits: { [K in keyof GlobalSearchResults]: number } = GLOBAL_RESULT_LIMITS,
): GlobalSearchResults {
  const needle = normalizeSearchText(query);
  if (!needle) {
    return EMPTY_GLOBAL_RESULTS;
  }
  const has = (...fields: string[]) => fields.some((field) => normalizeSearchText(field).includes(needle));
  const tracks = data.tracks
    .filter((track) => has(track.title, track.artist, track.album))
    .slice(0, limits.tracks);
  const recordAlbums = data.records && data.records.length > 0 ? recordOnlyAlbums(data.records, data.tracks) : [];
  const albums = [...groupTracksByAlbumCached(data.tracks).filter((album) => !album.isNoAlbum), ...recordAlbums]
    .filter((album) => has(album.title, album.artist))
    .slice(0, limits.albums);
  const artists = groupTracksByArtistCached(data.tracks)
    .filter((artist) => has(artist.name))
    .slice(0, limits.artists);
  const playlists = searchPlaylists(data.playlists, query).slice(0, limits.playlists);
  return { tracks, albums, artists, playlists };
}
