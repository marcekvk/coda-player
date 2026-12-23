import type { AddTrackInput } from '../store/useCodaStore';
import type { CodaSource } from '../types/music';

/** Playlist-Metadaten einer externen Quelle (ohne Titel). */
export interface ExternalPlaylist {
  /** Playlist-ID bei der Quelle; zusammen mit `source` der Schlüssel für die Zuordnung in Coda. */
  externalId: string;
  name: string;
  description?: string;
  /** Cover der Playlist (http(s)), falls die Quelle eines liefert. */
  coverUrl?: string;
  /** Anzahl Titel laut Quelle, falls geliefert. */
  trackCount: number | null;
  ownerName?: string;
  /** true, wenn die Playlist dem verbundenen Nutzer gehört (sonst gefolgt). */
  isOwn: boolean;
  /** Änderungsmarke der Quelle (z. B. Spotify `snapshot_id`), falls vorhanden. */
  snapshotId?: string;
}

export interface ExternalPlaylistTracks {
  /** Titel in der Reihenfolge der Quellplaylist. */
  tracks: AddTrackInput[];
  /** Einträge, die nicht übernommen werden (lokale Dateien, Episoden, nicht mehr verfügbare Titel). */
  skipped: number;
}

export interface ProviderCallOptions {
  onProgress?: (loaded: number, total: number) => void;
}

/** Eine Streaming-Quelle, aus der Coda Playlists einliest (nur lesend). */
export interface MusicProvider {
  readonly source: CodaSource;
  listPlaylists(options?: ProviderCallOptions): Promise<ExternalPlaylist[]>;
  getPlaylistTracks(externalId: string, options?: ProviderCallOptions): Promise<ExternalPlaylistTracks>;
}

/** Sitzung ungültig oder abgelaufen: der Sync bricht ab, statt jede Playlist einzeln scheitern zu lassen. */
export class ProviderAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderAuthError';
  }
}
