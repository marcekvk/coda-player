import type { CodaTrack } from '../types/music';

/**
 * Teilen-Texte (reiner Text, Zeilenumbruch, kein Link):
 *  - Titel:  "Interpret\nAlbum\nTitel"
 *  - Album:  "Interpret\nAlbum"
 *  - Künstler: "Interpret"
 *  - Playlist: "Name\nAnzahl Titel" (z. B. "Mix\n12 Titel")
 * Leere Angaben entfallen samt Zeile. Die Texte sind genau die Strings der Kollektion (nur getrimmt, interne
 * Zeilenumbrüche werden zu Leerzeichen, damit eine Angabe nie eine weitere Zeile vortäuscht).
 */

/** Höchstlänge einer Angabe (Zeichen); der Rust-Befehl kürzt den Gesamttext zusätzlich. */
export const MAX_SHARE_FIELD_CHARS = 300;

const VARIOUS_ARTISTS = /^various artists$/i;

function clean(value: string | undefined): string {
  const flat = (value ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
  return flat.length > MAX_SHARE_FIELD_CHARS ? flat.slice(0, MAX_SHARE_FIELD_CHARS).trimEnd() : flat;
}

function join(lines: readonly string[]): string {
  return lines.filter((line) => line !== '').join('\n');
}

/**
 * Interpret eines Titels: der Album-Künstler, sonst der Künstler. Ausnahme: der Sampler-Platzhalter
 * "Various Artists" (siehe localTags.ts) nennt keinen Interpreten; dann gilt der Künstler des Titels.
 */
export function shareArtistOf(track: Pick<CodaTrack, 'artist' | 'albumArtist'>): string {
  const albumArtist = clean(track.albumArtist);
  return albumArtist !== '' && !VARIOUS_ARTISTS.test(albumArtist) ? albumArtist : clean(track.artist);
}

export function shareTrackText(track: Pick<CodaTrack, 'title' | 'artist' | 'album' | 'albumArtist'>): string {
  return join([shareArtistOf(track), clean(track.album), clean(track.title)]);
}

/** `artist` ist der Album-Künstler der Gruppe (`AlbumGroup.artist`); "Ohne Album" hat keinen Albumtitel zum Teilen. */
export function shareAlbumText(album: { artist: string; title: string; isNoAlbum?: boolean }): string {
  return join([clean(album.artist), album.isNoAlbum ? '' : clean(album.title)]);
}

export function shareArtistText(name: string): string {
  return clean(name);
}

/** Playlist-Detailansicht: Name und Anzahl der Titel ("12 Titel"), zwei Zeilen, kein Link. */
export function sharePlaylistSummaryText(name: string, countLabel: string): string {
  return join([clean(name), clean(countLabel)]);
}
