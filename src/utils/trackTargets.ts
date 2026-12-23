import type { CodaTrack } from '../types/music';
import { NO_ALBUM_KEY, albumKey } from './albums';
import { UNKNOWN_ARTIST_KEY, artistKey } from './artists';

/** Sprungziele eines Titels: Schlüssel des Albums und des Künstlers; `null` = es gibt kein Ziel. */
export interface TrackTargets {
  /** Schlüssel für die Album-Detailansicht (`AlbumGroup.key`); `null` bei Titeln ohne Album. */
  albumKey: string | null;
  /** Schlüssel der Künstlerseite (`ArtistGroup.key`); `null` bei Titeln ohne Künstler. */
  artistKey: string | null;
}

export interface TrackTargetOptions {
  /** Im Album selbst ist "Zum Album" überflüssig und entfällt. */
  hideAlbum?: boolean;
}

/**
 * Wohin ein Titel verweist. Die Schlüssel sind dieselben wie in der Album- und Künstlerliste
 * (`albumKey`, `artistKey`), damit der Sprung genau die Ansicht trifft, in der der Titel gruppiert ist.
 * Entscheidung: "Ohne Album" und "Unbekannter Künstler" sind Sammelgruppen, keine Ziele; dafür gibt es
 * keinen Menüpunkt.
 */
export function trackNavigationTargets(
  track: Pick<CodaTrack, 'album' | 'albumArtist' | 'artist'>,
  options: TrackTargetOptions = {},
): TrackTargets {
  const album = albumKey(track);
  const artist = artistKey(track);
  return {
    albumKey: options.hideAlbum || album === NO_ALBUM_KEY ? null : album,
    artistKey: artist === UNKNOWN_ARTIST_KEY ? null : artist,
  };
}
