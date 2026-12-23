import type { CodaPlaylist } from '../types/music';
import type { AlbumGroup } from './albums';
import { homeSelectionAlbums, sanitizeHomeAlbumIds } from './homeSelection';

/**
 * Like ("Herz") = der Titel liegt in der lokalen Playlist "Lieblingslieder" (Store-Feld `favoritesPlaylistId`).
 * Alles hier ist rein: der Store ruft diese Funktionen auf, die Oberfläche liest den Zustand über `likedSet`.
 */

const EMPTY: readonly string[] = [];

/** Die Playlist mit der gemerkten ID; `null`, wenn es keine gibt oder der Nutzer sie gelöscht hat. */
export function findFavoritesPlaylist(
  playlists: readonly CodaPlaylist[],
  favoritesPlaylistId: string | null | undefined,
): CodaPlaylist | null {
  if (!favoritesPlaylistId) {
    return null;
  }
  return playlists.find((playlist) => playlist.id === favoritesPlaylistId) ?? null;
}

/** Titel-IDs der Lieblingslieder (stabile Referenz des Store-Arrays; ohne Playlist ein festes leeres Array). */
export function favoriteTrackIds(
  playlists: readonly CodaPlaylist[],
  favoritesPlaylistId: string | null | undefined,
): readonly string[] {
  return findFavoritesPlaylist(playlists, favoritesPlaylistId)?.trackIds ?? EMPTY;
}

const setCache = new WeakMap<readonly string[], ReadonlySet<string>>();

/** Menge der IDs, je Array gemerkt: viele Herz-Knöpfe teilen sich eine Menge statt je Zeile zu suchen. */
export function likedSet(ids: readonly string[]): ReadonlySet<string> {
  let set = setCache.get(ids);
  if (!set) {
    set = new Set(ids);
    setCache.set(ids, set);
  }
  return set;
}

// ---------------------------------------------------------------------------
// Lieblingsalben
// ---------------------------------------------------------------------------

/**
 * Schlüssel der Sammelgruppe "Ohne Album" (`NO_ALBUM_KEY` in `albums.ts`; hier nachgebaut, weil `albums.ts` den Store lädt, der
 * wiederum diese Datei lädt: ein Importzyklus; `likes.test.ts` prüft die Gleichheit).
 */
export const NO_ALBUM = 'no-album';

/**
 * Das Herz am Album legt das Album in die eigene Liste "Lieblingsalben" (Store-Feld `favoriteAlbumKeys`, Album-Schlüssel
 * wie in `albums.ts`). Das ist keine Playlist und ändert die Lieblingslieder nicht: Titel-Likes bleiben beim Titel.
 */

/** Übernimmt beim Laden nur Zeichenketten ohne Dubletten und leere Einträge; "Ohne Album" ist kein Album. */
export function sanitizeFavoriteAlbumKeys(value: unknown): string[] {
  return sanitizeHomeAlbumIds(value).filter((key) => key !== NO_ALBUM);
}

/** Schaltet das Album in der Liste um (hinten anhängen bzw. entfernen); `liked` ist der Zustand danach. */
export function toggleFavoriteAlbumKey(
  keys: readonly string[],
  albumKey: string,
): { keys: string[]; liked: boolean } {
  if (albumKey === '' || albumKey === NO_ALBUM) {
    return { keys: [...keys], liked: false };
  }
  return keys.includes(albumKey)
    ? { keys: keys.filter((key) => key !== albumKey), liked: false }
    : { keys: [...keys, albumKey], liked: true };
}

/** Die Lieblingsalben, die es in der Kollektion gibt, in der Reihenfolge der Liste (fehlende Schlüssel werden übersprungen). */
export function favoriteAlbums(albums: readonly AlbumGroup[], keys: readonly string[]): AlbumGroup[] {
  return homeSelectionAlbums(albums, keys);
}

/** Menge der Schlüssel, je Array gemerkt (viele Herz-Knöpfe teilen sich eine Menge). */
export const favoriteAlbumSet = likedSet;
