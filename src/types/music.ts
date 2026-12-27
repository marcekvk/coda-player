export type CodaSource = 'local' | 'spotify' | 'tidal' | 'apple';
/** `only:x`: Titel, die es ausschließlich bei dieser Quelle gibt. */
export type SourceFilter = 'all' | CodaSource | `only:${CodaSource}`;

/** Felder, die der Nutzer in Coda bearbeiten kann; bearbeitete Felder überstehen Sync und Tag-Neueinlesen. */
export type EditableTrackField =
  | 'title'
  | 'artist'
  | 'album'
  | 'albumArtist'
  | 'trackNumber'
  | 'discNumber'
  | 'year'
  | 'coverUrl';

export interface CodaTrack {
  id: string;
  isrc: string;
  title: string;
  artist: string;
  album: string;
  /** Album-Künstler aus den Tags (z. B. bei Compilations); fehlt, wenn nicht bekannt. */
  albumArtist?: string;
  /** Position im Album (1-basiert) und Disc-Nummer; nur aus lokalen Tags oder Quellen bekannt. */
  trackNumber?: number;
  discNumber?: number;
  year?: number;
  durationSec: number;
  /** http(s)-URL, oder `coda-cover:<id>#<version>` für ein in IndexedDB gespeichertes lokales Cover. */
  coverUrl: string;
  sources: CodaSource[];
  activeSource: CodaSource;
  /** Quellspezifische Track-IDs, z. B. die Spotify-Track-ID für die Wiedergabe. */
  sourceIds?: Partial<Record<CodaSource, string>>;
  /** Album-ID bei Tidal, damit sich das ganze Album dort öffnen lässt; fällt mit der Quelle Tidal weg. */
  tidalAlbumId?: string;
  /** Vom Nutzer in Coda geänderte Felder; Quellen (Spotify-Sync, Tags) überschreiben sie nicht. */
  editedFields?: EditableTrackField[];
  addedAt: string; // ISO-8601
  /**
   * Nur Titel aus einer Ordner-Quelle (App): absoluter Pfad der Datei, die an Ort und Stelle bleibt.
   * Importierte Dateien aus dem Browser (IndexedDB-Blob) haben keinen Pfad.
   */
  localPath?: string;
  /** Ordner-Quelle (`LocalSource.id`), zu der `localPath` gehört. Nicht zu verwechseln mit `sourceIds` (IDs bei Spotify o. Ä.). */
  localSourceId?: string;
  /** Größe in Byte und Änderungsdatum (ms seit 1970) beim letzten Scan; Grundlage der Änderungserkennung. */
  fileSize?: number;
  fileMtimeMs?: number;
  /** Die Datei wurde beim letzten Scan nicht mehr gefunden; der Eintrag bleibt bestehen. */
  missing?: boolean;
}

/** Ein Ordner auf diesem Rechner, der rekursiv indexiert wird (nur in der App). Dateien werden nie kopiert. */
export interface LocalSource {
  id: string; // 'src_…'
  /** Kanonischer absoluter Pfad (vom Ordnerdialog). */
  path: string;
  /** Anzeigename, standardmäßig der Ordnername. */
  name: string;
  addedAt: string; // ISO-8601
  /** Ende des letzten vollständigen Scans; `null` = noch nie gescannt. */
  lastScanAt: string | null;
}

/** Herkunft einer aus einer externen Quelle gespiegelten Playlist. */
export interface PlaylistOrigin {
  source: CodaSource;
  /** Playlist-ID bei der Quelle. */
  externalId: string;
  lastSyncedAt: string; // ISO-8601
  /** Beim Dienst nicht mehr gefunden, seit (ISO-8601). Die Playlist bleibt in Coda; taucht sie wieder auf, entfällt das Feld. */
  missingSince?: string;
}

/**
 * Lokaler Ordner für Playlists (nur in Coda; Quell-Ordner von Spotify o. Ä. werden nicht gelesen).
 * `parentId` erlaubt später Verschachtelung; die Oberfläche zeigt vorerst nur eine Ebene.
 */
export interface CodaPlaylistFolder {
  id: string; // 'fld_…'
  name: string;
  createdAt: string; // ISO-8601
  /** Übergeordneter Ordner; `null`/fehlend = oberste Ebene. */
  parentId?: string | null;
}

export interface CodaPlaylist {
  id: string;
  name: string;
  description?: string;
  trackIds: string[];
  /** Titel aus `trackIds`, die beim letzten Sync nicht (mehr) in der Playlist des Dienstes standen; Coda behält sie. */
  goneTrackIds?: string[];
  createdAt: string; // ISO-8601
  /** Nur bei gespiegelten Playlists gesetzt; eigene Coda-Playlists haben keine Herkunft. */
  origin?: PlaylistOrigin;
  /** Ordner der Playlist; `null`/fehlend = Wurzel. Der Spotify-Sync ändert die Zuordnung nicht. */
  folderId?: string | null;
  /**
   * Cover der Playlist: http(s)-Adresse des Streamingdienstes (vom Sync) oder, bei `customCover`,
   * `coda-cover:<Playlist-ID>#<Version>` (eigenes Bild in IndexedDB). Fehlt es, zeigt die Ansicht ein Mosaik der Titel-Cover.
   */
  coverUrl?: string;
  /** Das Cover hat der Nutzer gesetzt: der Sync überschreibt `coverUrl` dann nicht (fehlt = `false`). */
  customCover?: boolean;
  /** Nur bei `customCover` und gespiegelten Playlists: das zuletzt gesyncte Cover des Dienstes, für "Sync-Cover wiederherstellen". */
  syncCoverUrl?: string;
}

/** Format (Art des Tonträgers) eines Eintrags der Plattensammlung. */
export type RecordFormat = 'vinyl' | 'single' | 'ep' | 'cassette' | 'cd' | 'other';

/** Umdrehungen pro Minute einer Schallplatte. */
export type RecordRpm = 33 | 45 | 78;

/**
 * Ein Eintrag der Plattensammlung (physische Tonträger; Haupt-Store, Feld `records`).
 *
 * `format` ist die Art (Vinyl, Single, EP, Kassette, CD, Sonstiges) und steuert die Vinyl-Kennzeichnung;
 * `formatSize` ist die Größe (`12"`, `10"`, `7"` oder Freitext). Beides sind getrennte Angaben.
 * Alle Felder nach `format` sind optional (der Store bleibt bei Version 6; `reconcilePersisted` bereinigt).
 *
 * Verknüpfte Musikdateien werden NICHT hier gespeichert: Titel gehören über den Album-Schlüssel zur Platte
 * (Künstler + Album, siehe `utils/recordAlbums.ts`); `linkedAlbumKey` überschreibt diesen Schlüssel, wenn die
 * Tags der Dateien ein anderes Album nennen als die Platte.
 */
export interface CollectionRecord {
  id: string; // 'rec_…'
  artist: string;
  album: string;
  /** Veröffentlichungsjahr. */
  year?: number;
  label?: string;
  format: RecordFormat;
  notes?: string;
  /**
   * http(s)-Adresse oder `coda-cover:<id>#<version>` (der Verweis auf das in IndexedDB gespeicherte Cover; die
   * `<id>` ist die Platten-ID).
   */
  coverUrl?: string;
  /** Album-Schlüssel eines Albums der Kollektion, das zu dieser Platte gehört (sonst gilt Künstler + Album). */
  linkedAlbumKey?: string;
  /** LP-Nummer in der eigenen Sammlung ("12", "A-07"), frei, bis 20 Zeichen. */
  lpNumber?: string;
  /** Größe: `12"`, `10"`, `7"` oder Freitext (bis 20 Zeichen). */
  formatSize?: string;
  rpm?: RecordRpm;
  /** Anzahl LPs (Notion-Spalte "LP's"), positive ganze Zahl; fehlt = 1. */
  discCount?: number;
  genres?: string[];
  styles?: string[];
  /** MusicBrainz-Release-ID, wenn zugeordnet (Cover, Genre-Vorschläge). */
  mbReleaseId?: string;
  addedAt: string; // ISO-8601
}

/** Ein Album oder ein einzelner Titel (`title`), das bzw. den der Nutzer kaufen möchte (Haupt-Store, Feld `wishlist`, neueste zuerst). Unabhängig von den Titeln der Kollektion. */
export interface WishlistEntry {
  id: string; // 'wish_…'
  artist: string;
  /** Bei einem einzelnen Titel darf das Album leer sein. */
  album: string;
  /** Gesetzt = einzelner Titel, sonst das ganze Album. */
  title?: string;
  year?: number;
  /** Nur http(s)-Adressen. */
  coverUrl?: string;
  addedAt: string; // ISO-8601
}

/** Ein Eintrag im Wiedergabeverlauf (Haupt-Store, Feld `playHistory`, neueste zuerst). */
export interface PlayHistoryEntry {
  trackId: string;
  playedAt: string; // ISO-8601
}
