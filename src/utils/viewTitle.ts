import type { ViewId } from '../components/Sidebar';

/** Beschriftungen der Hauptansichten (aus `t()`), damit die Ableitung rein und ohne Sprachzustand bleibt. */
export interface ViewTitleLabels {
  discover: string;
  library: string;
  artists: string;
  playlists: string;
  records: string;
  wishlist: string;
  queue: string;
}

export interface ViewTitleInput {
  view: ViewId;
  labels: ViewTitleLabels;
  /** Name der geöffneten Playlist (Ansicht "Playlists"). */
  playlistName?: string | null;
  /** Name des geöffneten Ordners (Ansicht "Playlists", ohne geöffnete Playlist). */
  folderName?: string | null;
  /** Name des geöffneten Künstlers (Ansicht "Künstler"). */
  artistName?: string | null;
}

const present = (value: string | null | undefined): value is string => typeof value === 'string' && value.trim() !== '';

/**
 * Titel für den Kopf, der beim Scrollen stehen bleibt: der Name des Inhalts, wenn einer geöffnet ist
 * (Playlist, sonst Ordner, bzw. Künstler), sonst die Beschriftung der Ansicht.
 */
export function viewTitle({ view, labels, playlistName, folderName, artistName }: ViewTitleInput): string {
  switch (view) {
    case 'playlists':
      if (present(playlistName)) {
        return playlistName;
      }
      return present(folderName) ? folderName : labels.playlists;
    case 'artists':
      return present(artistName) ? artistName : labels.artists;
    case 'library':
      return labels.library;
    case 'records':
      return labels.records;
    case 'wishlist':
      return labels.wishlist;
    case 'queue':
      return labels.queue;
    case 'discover':
      return labels.discover;
  }
}
