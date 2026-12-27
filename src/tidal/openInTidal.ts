import { isTauri } from '../platform/isTauri';
import { announce } from '../store/useNoticeStore';
import { t } from '../i18n';
import type { CodaPlaylist, CodaTrack } from '../types/music';

export interface TidalTarget {
  kind: 'track' | 'album' | 'playlist';
  id: string;
}

/** Seite des Ziels im Webplayer (Anmeldung im Browser). */
export function tidalWebUrl({ kind, id }: TidalTarget): string {
  return `https://tidal.com/browse/${kind}/${encodeURIComponent(id)}`;
}

/**
 * Öffnet ein Ziel in Tidal. In der macOS-App über den Rust-Befehl `open_in_tidal` (Tidal-App, sonst Browser), im Browser
 * über einen neuen Tab. Tidal startet die Wiedergabe dabei nicht selbst; darauf weist die Meldung hin.
 */
export async function openInTidal(target: TidalTarget): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_in_tidal', { kind: target.kind, id: target.id });
  } else {
    window.open(tidalWebUrl(target), '_blank', 'noopener,noreferrer');
  }
  announce(t('tidal.msg.opened'));
}

/** Für Klicks: meldet einen Fehler, statt ihn zu werfen. */
export function openInTidalWithNotice(target: TidalTarget): void {
  void openInTidal(target).catch(() => announce(t('tidal.msg.openFailed')));
}

export function tidalTrackTarget(track: Pick<CodaTrack, 'sources' | 'sourceIds'>): TidalTarget | null {
  const id = track.sources.includes('tidal') ? track.sourceIds?.tidal : undefined;
  return id ? { kind: 'track', id } : null;
}

/** Das Tidal-Album zu einer Titelliste: die Album-ID des ersten Titels, der eine hat. */
export function tidalAlbumTarget(tracks: readonly CodaTrack[]): TidalTarget | null {
  const id = tracks.find((track) => track.tidalAlbumId)?.tidalAlbumId;
  return id ? { kind: 'album', id } : null;
}

export function tidalPlaylistTarget(playlist: Pick<CodaPlaylist, 'origin'> | undefined): TidalTarget | null {
  return playlist?.origin?.source === 'tidal' ? { kind: 'playlist', id: playlist.origin.externalId } : null;
}

/**
 * Ziel für „Abspielen“ eines ganzen Albums bzw. einer Playlist: nur, wenn jeder Titel über Tidal läuft. Sonst spielt Coda
 * die Liste selbst und öffnet nur die Tidal-Titel darin.
 */
export function tidalPlayAllTarget(tracks: readonly CodaTrack[], playlist?: CodaPlaylist): TidalTarget | null {
  if (tracks.length === 0 || tracks.some((track) => track.activeSource !== 'tidal')) {
    return null;
  }
  return playlist ? tidalPlaylistTarget(playlist) : tidalAlbumTarget(tracks);
}
