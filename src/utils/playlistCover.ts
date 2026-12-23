import type { CodaPlaylist, CodaTrack } from '../types/music';
import { playlistMosaic } from './albums';
import { sanitizeCoverUrl, sanitizeRecordCover } from './records';

/**
 * Cover einer Playlist (Felder `coverUrl`, `customCover`, `syncCoverUrl`; alle optional, der Store bleibt bei Version 6):
 *  - eigenes Cover (`customCover`): `coda-cover:<Playlist-ID>#<Version>` oder eine http(s)-Adresse,
 *  - Cover des Dienstes (vom Sync): http(s)-Adresse; der Sync setzt es nur, solange kein eigenes Cover gewählt ist,
 *  - ohne beides: Mosaik der Titel-Cover bzw. Platzhalter (siehe `PlaylistCover`).
 */

/** Cover einer Playlist ohne eigenes Cover aus dem Sync übernehmen: `existing` bleibt, wenn es das eigene ist. */
export function applySyncedCover(
  existing: Pick<CodaPlaylist, 'coverUrl' | 'customCover' | 'syncCoverUrl'>,
  syncedCoverUrl: string | undefined,
): Pick<CodaPlaylist, 'coverUrl' | 'customCover' | 'syncCoverUrl'> {
  if (existing.customCover) {
    // Das eigene Cover bleibt; nur die Rückfallebene wird aktualisiert.
    return {
      ...(existing.coverUrl ? { coverUrl: existing.coverUrl } : {}),
      customCover: true,
      ...(syncedCoverUrl ? { syncCoverUrl: syncedCoverUrl } : {}),
    };
  }
  return syncedCoverUrl ? { coverUrl: syncedCoverUrl } : {};
}

/** Zustand nach "Eigenes Cover entfernen" bzw. "Sync-Cover wiederherstellen": das Cover des Dienstes, falls bekannt, sonst keins. */
export function withoutCustomCover(
  playlist: Pick<CodaPlaylist, 'coverUrl' | 'customCover' | 'syncCoverUrl'>,
): Pick<CodaPlaylist, 'coverUrl' | 'customCover' | 'syncCoverUrl'> {
  return playlist.syncCoverUrl ? { coverUrl: playlist.syncCoverUrl } : {};
}

/**
 * Bereinigt die Cover-Felder beim Laden und beim Import einer Sicherung: Nur http(s) oder der eigene Verweis der
 * Playlist bleibt, `customCover` gilt nur mit Cover, `syncCoverUrl` nur als http(s)-Adresse und nur bei `customCover`.
 * Alle anderen Felder bleiben unberührt; eine unveränderte Playlist kommt als dieselbe Referenz zurück.
 */
export function sanitizePlaylistCover<T extends CodaPlaylist>(playlist: T): T {
  const { coverUrl: rawCover, customCover: rawCustom, syncCoverUrl: rawSync, ...rest } = playlist;
  // Der eigene Verweis (`coda-cover:<ID>#…`) gilt nur mit `customCover`; ohne bleibt allein eine http(s)-Adresse.
  const own = rawCustom === true ? sanitizeRecordCover(rawCover, playlist.id) : sanitizeCoverUrl(rawCover);
  const custom = rawCustom === true && own !== undefined;
  const sync = custom ? sanitizeCoverUrl(rawSync) : undefined;
  if (own === rawCover && (custom ? rawCustom === true : rawCustom === undefined) && sync === rawSync) {
    return playlist;
  }
  return {
    ...(rest as T),
    ...(own !== undefined ? { coverUrl: own } : {}),
    ...(custom ? { customCover: true } : {}),
    ...(sync !== undefined ? { syncCoverUrl: sync } : {}),
  };
}

export function sanitizePlaylistCovers<T extends CodaPlaylist>(playlists: readonly T[]): T[] {
  // Einträge, die gar keine Objekte sind, bleiben unberührt (die Bereinigung ist nicht ihre Aufgabe).
  return playlists.map((playlist) => (typeof playlist === 'object' && playlist !== null ? sanitizePlaylistCover(playlist) : playlist));
}

/** Adresse, die Cover-Fläche und Hintergrund der Detailansicht zeigen: eigenes oder Dienst-Cover, sonst das erste Titel-Cover. */
export function playlistBackdropCover(playlist: Pick<CodaPlaylist, 'coverUrl'>, tracks: readonly CodaTrack[]): string {
  if (playlist.coverUrl) {
    return playlist.coverUrl;
  }
  const mosaic = playlistMosaic(tracks);
  return mosaic.kind === 'mosaic' ? mosaic.covers[0] : mosaic.kind === 'single' ? mosaic.cover : '';
}
