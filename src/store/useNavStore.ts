import { create } from 'zustand';

/**
 * Globale Navigation zu Album- und Künstlerseiten. Jede Stelle der App (Playerleiste, Titelzeilen,
 * Warteschlange, Albumdetail) ruft hier auf; die Ansicht selbst hängt in App bzw. im Albumdetail-Host.
 */
/**
 * Schlüssel der Platten-Detailansicht in `AlbumRequest.key` (und im Verlauf): Präfix mit Nullzeichen + Platten-ID. Ein Album-Schlüssel
 * ("Künstler\0Album") beginnt nie so, die Ansicht lässt sich also über denselben Weg öffnen, merken und wiederherstellen.
 */
export const RECORD_DETAIL_PREFIX = '\u0000record\u0000';

/** Wie `RECORD_DETAIL_PREFIX` für die Detailansicht einer Playlist (Präfix + Playlist-ID). */
export const PLAYLIST_DETAIL_PREFIX = '\u0000playlist\u0000';

export interface AlbumRequest {
  key: string;
  /** Gesetzt = Detailansicht einer Platte der Plattensammlung (Platten-ID), sonst eines Albums. */
  recordId?: string;
  /** Gesetzt = Detailansicht einer Playlist (Playlist-ID). */
  playlistId?: string;
  /** Element, das die Ansicht geöffnet hat; bekommt beim Schließen den Fokus zurück. */
  trigger: HTMLElement | null;
}

export interface ArtistRequest {
  key: string;
  /** Erhöht sich bei jeder Anfrage, damit auch dieselbe Künstlerin erneut geöffnet werden kann. */
  seq: number;
}

export interface RecordRequest {
  /** ID des Eintrags der Plattensammlung; leer = die Ansicht ohne Hervorhebung öffnen. */
  id: string;
  /** Erhöht sich bei jeder Anfrage, damit auch derselbe Eintrag erneut angezeigt werden kann. */
  seq: number;
}

interface NavState {
  album: AlbumRequest | null;
  artistRequest: ArtistRequest | null;
  recordRequest: RecordRequest | null;
  openAlbum: (key: string, trigger?: HTMLElement | null) => void;
  /** Öffnet die Detailansicht einer Platte (Dialog wie beim Album, mit Platten-Angaben); `trigger` bekommt beim Schließen den Fokus zurück. */
  openRecordDetail: (id: string, trigger?: HTMLElement | null) => void;
  /** Öffnet die Detailansicht einer Playlist (derselbe Dialog wie beim Album); `trigger` bekommt beim Schließen den Fokus zurück. */
  openPlaylist: (id: string, trigger?: HTMLElement | null) => void;
  closeAlbum: () => void;
  /** Öffnet die Künstlerseite; eine offene Albumansicht schließt sich dabei. */
  openArtist: (key: string) => void;
  /** Öffnet die Plattensammlung beim Eintrag (z. B. vom Hinweis "Auf Platte" im Album aus); eine offene Albumansicht schließt sich dabei. */
  openRecord: (id: string) => void;
  /** Öffnet die Plattensammlung (z. B. "Platten verwalten" in Quellen & Sync), ohne einen Eintrag hervorzuheben. */
  showRecords: () => void;
}

export const useNavStore = create<NavState>((set) => ({
  album: null,
  artistRequest: null,
  recordRequest: null,
  openAlbum: (key, trigger = null) =>
    set({
      album: key.startsWith(RECORD_DETAIL_PREFIX)
        ? { key, trigger, recordId: key.slice(RECORD_DETAIL_PREFIX.length) }
        : key.startsWith(PLAYLIST_DETAIL_PREFIX)
          ? { key, trigger, playlistId: key.slice(PLAYLIST_DETAIL_PREFIX.length) }
          : { key, trigger },
    }),
  openRecordDetail: (id, trigger = null) =>
    set({ album: { key: `${RECORD_DETAIL_PREFIX}${id}`, trigger, recordId: id } }),
  openPlaylist: (id, trigger = null) =>
    set({ album: { key: `${PLAYLIST_DETAIL_PREFIX}${id}`, trigger, playlistId: id } }),
  closeAlbum: () => set({ album: null }),
  openArtist: (key) =>
    set((state) => ({
      album: null,
      artistRequest: { key, seq: (state.artistRequest?.seq ?? 0) + 1 },
    })),
  openRecord: (id) =>
    set((state) => ({
      album: null,
      recordRequest: { id, seq: (state.recordRequest?.seq ?? 0) + 1 },
    })),
  showRecords: () =>
    set((state) => ({
      album: null,
      recordRequest: { id: '', seq: (state.recordRequest?.seq ?? 0) + 1 },
    })),
}));
