import { LOCALES, t, translate } from '../i18n';
import type { CodaPlaylist } from '../types/music';
import { sampleItems } from './sample';

/**
 * Reihenfolge der Playlists in Anzeigen: die Lieblingslieder-Playlist (`favoritesPlaylistId`) steht immer ganz oben,
 * alle übrigen behalten ihre Reihenfolge. Rein und stabil: ohne Favoriten-Playlist in der Liste kommt dieselbe
 * Reihenfolge heraus (auch dieselbe Referenz).
 */
export function favoritesFirst<T extends Pick<CodaPlaylist, 'id'>>(
  playlists: readonly T[],
  favoritesPlaylistId: string | null | undefined,
): readonly T[] {
  if (!favoritesPlaylistId) {
    return playlists;
  }
  const index = playlists.findIndex((playlist) => playlist.id === favoritesPlaylistId);
  if (index <= 0) {
    return playlists;
  }
  return [playlists[index], ...playlists.slice(0, index), ...playlists.slice(index + 1)];
}

/**
 * Auswahl für die Playlists-Reihe auf Home: ohne Seed (`null`) die ersten `count` in gespeicherter Reihenfolge, mit Seed
 * eine Zufallsauswahl. Die Lieblingslieder-Playlist ist immer dabei und steht vorn (bei der Zufallsauswahl nimmt sie
 * einen der Plätze ein).
 */
export function homePlaylists(
  playlists: readonly CodaPlaylist[],
  favoritesPlaylistId: string | null | undefined,
  count: number,
  seed: number | null,
): CodaPlaylist[] {
  const ordered = favoritesFirst(playlists, favoritesPlaylistId);
  if (seed === null) {
    return ordered.slice(0, count);
  }
  const favorite = ordered.find((playlist) => playlist.id === favoritesPlaylistId);
  if (!favorite) {
    return sampleItems([...ordered], count, seed);
  }
  const others = ordered.filter((playlist) => playlist.id !== favorite.id);
  return [favorite, ...sampleItems(others, Math.max(0, count - 1), seed)];
}

/** Ist das die Lieblingslieder-Playlist? */
export function isFavoritesPlaylist(
  playlist: Pick<CodaPlaylist, 'id'>,
  favoritesPlaylistId: string | null | undefined,
): boolean {
  return Boolean(favoritesPlaylistId) && playlist.id === favoritesPlaylistId;
}

/**
 * Anzeigename: Die Lieblingslieder-Playlist trägt den Namen der aktiven Sprache, solange der Nutzer sie nicht selbst
 * umbenannt hat (der gespeicherte Name stammt aus der Sprache zum Zeitpunkt der Anlage). Alle anderen Namen bleiben.
 */
export function playlistDisplayName(
  playlist: Pick<CodaPlaylist, 'id' | 'name'>,
  favoritesPlaylistId: string | null | undefined,
): string {
  if (!isFavoritesPlaylist(playlist, favoritesPlaylistId)) {
    return playlist.name;
  }
  const isDefaultName = LOCALES.some((locale) => translate(locale, 'likes.playlistName') === playlist.name);
  return isDefaultName ? t('likes.playlistName') : playlist.name;
}
