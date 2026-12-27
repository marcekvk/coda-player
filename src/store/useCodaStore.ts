import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import { t } from '../i18n';
import { mergeMirroredTrackIds } from '../sync/mergeTrackIds';
import type {
  CodaPlaylist,
  CodaPlaylistFolder,
  CodaSource,
  CodaTrack,
  CollectionRecord,
  EditableTrackField,
  LocalSource,
  PlayHistoryEntry,
  PlaylistOrigin,
  SourceFilter,
  WishlistEntry,
} from '../types/music';
import { applyArtistOverridePatch, migrateArtistEditBios, sanitizeArtistInfoMap } from '../utils/artistInfo';
import type { ArtistInfoMap, ArtistOverridePatch } from '../utils/artistInfo';
import { moveHomeAlbumId, mergeLegacyHomeSelection, sanitizeHomeAlbumIds } from '../utils/homeSelection';
import { findFavoritesPlaylist, sanitizeFavoriteAlbumKeys, toggleFavoriteAlbumKey } from '../utils/likes';
import { recordPlay, removeFromPlayHistory, replaceInPlayHistory, sanitizePlayHistory } from '../utils/playHistory';
import { normalizeRecordInput, sanitizeRecords } from '../utils/records';
import { normalizeWish, sanitizeWishlist, wishIndex, wishKey } from '../utils/wishlist';
import type { WishlistInput } from '../utils/wishlist';
import type { NormalizedRecord, RecordInput, RecordInputError } from '../utils/records';
import { applySyncedCover, sanitizePlaylistCover, sanitizePlaylistCovers, withoutCustomCover } from '../utils/playlistCover';
import { matchesSourceFilter } from '../utils/sourceFilters';
import { goneTrackIdSet } from '../utils/playlistGone';
import { moveId, moveIds } from '../utils/playlistOrder';
import { planSourceForget } from '../utils/forgetSource';
import { openInTidalWithNotice, tidalTrackTarget } from '../tidal/openInTidal';
import { playsInCoda } from '../tidal/playable';
import { createIdbBackend } from './idbBackend';
import { patchPersistStatus } from './persistStatus';
import { createThrottledStorage } from './persistStorage';
import {
  REPEAT_CYCLE,
  RESTART_THRESHOLD_SEC,
  moveIndex,
  pickNext,
  pickPrevious,
  pushHistory,
} from '../utils/queue';
import type { RepeatMode } from '../utils/queue';

/**
 * Eigene Angaben zu einem Künstler (Bearbeiten auf der Künstlerseite); fehlendes Feld = Quelle gilt.
 * Der eigene Text liegt seit der Zusammenführung in `artistInfo` (`source: 'custom'`); `bio` ist nur noch der
 * Lesepfad für Stände der Basis und wird beim Laden dorthin übernommen (`reconcilePersisted`).
 */
export interface ArtistEdit {
  /** @deprecated Nur zum Einlesen alter Stände; die Oberfläche schreibt es nicht mehr. */
  bio?: string;
  imageUrl?: string;
}

export interface AddTrackInput {
  isrc: string;
  title: string;
  artist: string;
  album: string;
  albumArtist?: string;
  trackNumber?: number;
  discNumber?: number;
  year?: number;
  durationSec: number;
  coverUrl: string;
  source: CodaSource;
  /** ID des Tracks bei der Quelle (z. B. Spotify-Track-ID); dient auch zum Wiedererkennen ohne ISRC. */
  sourceId?: string;
  /** Album-ID bei Tidal (nur Quelle Tidal). */
  tidalAlbumId?: string;
}

/** Optionale Felder, die per `null` entfernt werden können. */
type ClearableMetadataKey = 'albumArtist' | 'trackNumber' | 'discNumber' | 'year';

/**
 * Felder, die `updateTrackMetadata` überschreiben darf; nicht gesetzte Felder bleiben unverändert,
 * `null` entfernt ein optionales Feld (Album-Künstler, Titelnummer, Disc, Jahr).
 */
export type TrackMetadataPatch = Partial<
  Pick<CodaTrack, 'title' | 'artist' | 'album' | 'durationSec' | 'coverUrl' | 'isrc'>
> & { [K in ClearableMetadataKey]?: CodaTrack[K] | null };

export interface UpdateMetadataOptions {
  /** Änderung durch den Nutzer: geänderte Felder werden in `editedFields` vermerkt und von Quellen nicht überschrieben. */
  userEdit?: boolean;
}

export interface AddTrackResult {
  status: 'created' | 'merged';
  trackId: string;
}

export interface MirrorPlaylistInput {
  source: CodaSource;
  externalId: string;
  name: string;
  description?: string;
  /** Coda-Titel-IDs in der Reihenfolge der Quellplaylist. */
  trackIds: string[];
  /** Zeitpunkt des Syncs (ISO-8601); Standard: jetzt. */
  syncedAt?: string;
  /** Cover der Playlist beim Dienst (http(s)); gilt nur, solange der Nutzer kein eigenes Cover gewählt hat. */
  coverUrl?: string;
}

export interface MirrorPlaylistResult {
  status: 'created' | 'updated';
  playlistId: string;
  /** Titel, die seit diesem Sync beim Dienst nicht mehr in der Playlist stehen (in Coda bleiben sie). */
  newlyGone: number;
}

export interface CodaStoreState {
  currentTrack: CodaTrack | null;
  isPlaying: boolean;
  progressSec: number;
  volume: number;
  tracks: CodaTrack[];
  playlists: CodaPlaylist[];
  /** Lokale Playlist-Ordner (flache Liste; `parentId` erlaubt später Verschachtelung). */
  folders: CodaPlaylistFolder[];
  /** Ordner-Quellen (nur App); die Titel stehen wie alle anderen in `tracks` und verweisen per `localSourceId`. */
  localSources: LocalSource[];
  searchQuery: string;
  sourceFilter: SourceFilter;
  /**
   * Eigene Künstlerinfo: Quelle und eigener Text je Künstler (Schlüssel = `normalizeArtistName`). Optionales
   * Feld im persistierten Stand (Standard {}), daher ohne Versionssprung; Sicherung und Import enthalten es.
   */
  artistInfo: ArtistInfoMap;
  /** Letzte Fehlermeldung der Wiedergabe (flüchtig, wird nicht persistiert). */
  playbackError: string | null;
  /** Manuell eingereihte Titel (IDs); werden vor dem Kontext abgespielt. */
  queue: string[];
  /** Liste, aus der der aktuelle Titel gestartet wurde (IDs in Anzeigereihenfolge). */
  contextIds: string[];
  /** Zuletzt gespielter Titel aus dem Kontext; Fortsetzungspunkt nach Titeln aus der Warteschlange. */
  anchorId: string | null;
  shuffle: boolean;
  repeat: RepeatMode;
  /** Bereits gespielte Titel (neueste zuletzt) für "Zurück"; flüchtig. */
  history: string[];
  /**
   * Im Regal auf Home abgelegte Alben (Album-Schlüssel, siehe `albumKey`), in der Reihenfolge, die der
   * Nutzer gewählt hat (Ablegen hängt hinten an, Verschieben per Menü, Tastatur oder Ziehen). Der frühere Name
   * "Meine Auswahl" (`homeAlbumIds`) ist hier aufgegangen, siehe `reconcilePersisted`.
   */
  shelfAlbumKeys: string[];
  /** Eigene Künstlerangaben je Künstler-Schlüssel (`artistKey`): nur das Bild; der eigene Text steckt in `artistInfo`. */
  artistEdits: Record<string, ArtistEdit>;
  /**
   * ID der lokalen Playlist "Lieblingslieder" (Likes). Optionales Feld im persistierten Stand (Standard `null`), daher
   * ohne Versionssprung; die Sicherung enthält es. Die ID statt des Namens, weil die Playlist wie jede andere
   * umbenannt werden darf. Gibt es zur ID keine Playlist mehr (gelöscht), legt der nächste Like sie neu an.
   */
  favoritesPlaylistId: string | null;
  /**
   * Plattensammlung (physische Tonträger, `CollectionRecord`). Optionales Feld im persistierten Stand (Standard `[]`),
   * daher ohne Versionssprung; die Sicherung enthält es. Die Sammlung ist unabhängig von den Titeln der Kollektion.
   */
  records: CollectionRecord[];
  /** Wunschliste: Alben, die der Nutzer kaufen möchte, neueste zuerst. Optionales Feld im persistierten Stand (Standard `[]`). */
  wishlist: WishlistEntry[];
  /**
   * IDs der Titel, die beim letzten Import in der Mediathek des Dienstes standen. Grundlage für den Hinweis, was dort
   * inzwischen fehlt. Optionales Feld im persistierten Stand (Standard `{}`).
   */
  librarySnapshots: LibrarySnapshots;
  /**
   * Lieblingsalben: Album-Schlüssel (siehe `albumKey`) in der Reihenfolge, in der sie gemerkt wurden. Eine eigene
   * Liste, keine Playlist. Optionales Feld im persistierten Stand (Standard `[]`), daher ohne Versionssprung.
   */
  favoriteAlbumKeys: string[];
  /**
   * Wiedergabeverlauf mit Zeitpunkt, neueste zuerst, höchstens 500 Einträge (`PLAY_HISTORY_LIMIT`). Nicht zu
   * verwechseln mit `history` (flüchtig, Titel-IDs für "Zurück"). Optionales Feld im persistierten Stand (Standard `[]`).
   */
  playHistory: PlayHistoryEntry[];
}

export type RecordSaveResult = { ok: true; id: string } | { ok: false; error: RecordInputError };

export interface CodaStoreActions {
  /** Spielt `track`; `context` ist die Liste (IDs), aus der "Weiter" und "Zurück" navigieren. */
  play: (track: CodaTrack, context?: string[]) => void;
  /** Nächster Titel. `auto` = Titel ist zu Ende gelaufen (Wiederholen-Titel greift nur dann). */
  next: (auto?: boolean) => boolean;
  previous: () => void;
  addToQueue: (trackId: string) => void;
  playNextInQueue: (trackId: string) => void;
  removeFromQueue: (index: number) => void;
  /**
   * Verschiebt den Titel an Position `fromIndex` der Warteschlange an Position `toIndex` (beide bezogen auf die Liste
   * vor dem Verschieben). Ungültige Indizes oder dieselbe Position ändern nichts. Der laufende Titel ist nicht Teil
   * der Warteschlange und bleibt, wie `contextIds` und `anchorId`, unberührt.
   */
  moveInQueue: (fromIndex: number, toIndex: number) => void;
  /**
   * Like: legt den Titel in die Playlist "Lieblingslieder" oder nimmt ihn wieder heraus. Die Playlist wird beim
   * ersten Like (und nach dem Löschen durch den Nutzer erneut) angelegt, mit dem Namen der aktiven Sprache und
   * ohne Herkunft. Es wird nichts an Quellen (Spotify) übertragen. Gibt zurück, ob der Titel danach gefällt.
   */
  toggleLike: (trackId: string) => boolean;
  /**
   * Album-Like: legt das Album (Schlüssel) in die Liste "Lieblingsalben" oder nimmt es wieder heraus. Die Titel des Albums
   * und die Playlist "Lieblingslieder" bleiben unberührt. Gibt zurück, ob das Album danach gefällt.
   */
  toggleFavoriteAlbum: (albumKey: string) => boolean;
  /** Setzt ein Album oder einen Titel auf die Wunschliste. `exists`: steht schon dort, `invalid`: Angaben fehlen. */
  addWish: (input: WishlistInput) => 'added' | 'exists' | 'invalid';
  /** Setzt mehrere auf einmal darauf, in dieser Reihenfolge und ohne Dubletten; gibt die Zahl der neuen zurück. */
  addWishes: (inputs: readonly WishlistInput[]) => number;
  removeWish: (id: string) => void;
  removeWishes: (ids: readonly string[]) => void;
  setLibrarySnapshot: (source: CodaSource, trackIds: readonly string[]) => void;
  /** Hängt Titel hinten an die Warteschlange an: ohne Dubletten (auch gegenüber der Warteschlange) und nur bekannte Titel; gibt die Zahl der angehängten Titel zurück. */
  appendToQueue: (trackIds: readonly string[]) => number;
  clearQueue: () => void;
  /** Legt einen Eintrag der Plattensammlung an (Eingabe wird geprüft und bereinigt). */
  addRecord: (input: RecordInput) => RecordSaveResult;
  /** Ändert einen Eintrag (nicht genannte Felder bleiben, `id` und `addedAt` ebenso). */
  updateRecord: (id: string, input: RecordInput) => RecordSaveResult;
  removeRecord: (id: string) => void;
  /** Fügt bereits geprüfte Einträge hinzu (CSV-Import); gibt die Zahl der hinzugefügten zurück. */
  addRecords: (records: readonly NormalizedRecord[]) => number;
  /** Legt eine Playlist mit den bekannten, eindeutigen Titeln an und gibt ihre ID zurück. */
  createPlaylistWithTracks: (name: string, trackIds: readonly string[]) => string;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  togglePlay: () => void;
  pause: () => void;
  seek: (sec: number) => void;
  setVolume: (v: number) => void;
  setProgress: (sec: number) => void;
  setSearchQuery: (q: string) => void;
  setSourceFilter: (f: SourceFilter) => void;
  /**
   * Ändert die Überschreibung eines Künstlers (`undefined` = Feld bleibt, `null` = Feld entfernen) und
   * bereinigt sie (eigener Text begrenzt auf 2000 Zeichen). Bleibt nichts übrig, entfällt der Eintrag.
   */
  setArtistInfo: (artistKey: string, patch: ArtistOverridePatch) => void;
  /** "Standard wiederherstellen": entfernt die Überschreibung des Künstlers (Quelle und eigener Text). */
  resetArtistInfo: (artistKey: string) => void;
  setActiveSource: (trackId: string, source: CodaSource) => void;
  createPlaylist: (name: string, description?: string) => string;
  addTrackToPlaylist: (playlistId: string, trackId: string) => void;
  removePlaylist: (playlistId: string) => void;
  /** Legt ein Album ins Regal (ohne Duplikate). */
  addToShelf: (albumKey: string) => void;
  removeFromShelf: (albumKey: string) => void;
  /** Verschiebt ein Album des Regals an Position `toIndex` (Index nach dem Verschieben, wird begrenzt). */
  moveShelfAlbum: (albumKey: string, toIndex: number) => void;
  /** Setzt die eigenen Künstlerangaben; `null` entfernt sie wieder. */
  setArtistEdit: (artistKey: string, edit: ArtistEdit | null) => void;
  /** Legt einen Ordner an (Name getrimmt) und gibt seine ID zurück; ein leerer Name legt nichts an (''). */
  createFolder: (name: string, parentId?: string | null) => string;
  /** Benennt den Ordner um; ein leerer Name wird ignoriert. */
  renameFolder: (folderId: string, name: string) => void;
  /**
   * Löscht den Ordner. Seine Playlists werden nicht gelöscht, sondern wandern in die Wurzel;
   * Unterordner (samt deren Playlists) rücken in die Ebene des gelöschten Ordners.
   */
  deleteFolder: (folderId: string) => void;
  /** Verschiebt die Playlist in den Ordner; `null` = Wurzel. Unbekannte Ordner-IDs werden ignoriert. */
  movePlaylistToFolder: (playlistId: string, folderId: string | null) => void;
  renamePlaylist: (playlistId: string, name: string, description?: string) => void;
  /**
   * Setzt ein eigenes Cover (Verweis `coda-cover:<Playlist-ID>#<Version>` auf das Bild in IndexedDB oder eine http(s)-Adresse);
   * der Sync überschreibt es danach nicht. Ungültige Verweise werden ignoriert.
   */
  setPlaylistCover: (playlistId: string, coverUrl: string) => void;
  /**
   * Entfernt das eigene Cover: bei gespiegelten Playlists gilt wieder das Cover des Dienstes ("Sync-Cover wiederherstellen"),
   * sonst das Mosaik der Titel.
   */
  clearPlaylistCover: (playlistId: string) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  removeTrack: (trackId: string) => void;
  /**
   * "Quelle vergessen": entfernt alle Titel und gespiegelten Playlists, die nur von dieser Quelle stammen, und
   * die Quelle an Titeln mit weiteren Quellen. Eigene Playlists und lokale Titel bleiben (siehe `planSourceForget`).
   */
  forgetSource: (source: CodaSource) => void;
  setPlaybackError: (message: string | null) => void;
  addTrackToCoda: (input: AddTrackInput) => AddTrackResult;
  /**
   * Überschreibt Metadaten eines Titels (ID, Quellen und Playlist-Zugehörigkeit bleiben). Gibt
   * `true` zurück, wenn sich mindestens ein Wert geändert hat.
   */
  updateTrackMetadata: (
    trackId: string,
    patch: TrackMetadataPatch,
    options?: UpdateMetadataOptions,
  ) => boolean;
  /** Wendet `patch` auf mehrere Titel in einem Schritt an; gibt die Zahl der geänderten Titel zurück. */
  updateTracksMetadata: (
    trackIds: readonly string[],
    patch: TrackMetadataPatch,
    options?: UpdateMetadataOptions,
  ) => number;
  /** Fügt mehrere Titel an die Playlist an (ohne Dubletten); gibt die Zahl der neu hinzugefügten Titel zurück. */
  addTracksToPlaylist: (playlistId: string, trackIds: readonly string[]) => number;
  removeTracksFromPlaylist: (playlistId: string, trackIds: readonly string[]) => void;
  /** Verschiebt einen Titel an die Position `toIndex` (Index nach dem Verschieben, wird begrenzt). */
  moveTrackInPlaylist: (playlistId: string, trackId: string, toIndex: number) => void;
  /** Verschiebt Titel an die Einfügemarke `insertIndex` (0..Länge, bezogen auf die Liste vor dem Verschieben). */
  moveTracksInPlaylist: (playlistId: string, trackIds: readonly string[], insertIndex: number) => void;
  /**
   * Führt `fromId` in `intoId` zusammen: Verweise in Playlists, Warteschlange, Kontext und Verlauf
   * zeigen danach auf `intoId` (ohne Dubletten in Playlists); `fromId` wird entfernt.
   */
  mergeTrackInto: (fromId: string, intoId: string) => void;
  /**
   * Legt die Spiegelung einer Quellplaylist an oder aktualisiert sie (Zuordnung über
   * `origin.source` + `origin.externalId`). Name, Beschreibung und Titelreihenfolge folgen der
   * Quelle; Titel, die dort fehlen, bleiben in der Playlist und stehen in `goneTrackIds`.
   */
  upsertMirroredPlaylist: (input: MirrorPlaylistInput) => MirrorPlaylistResult;
  /**
   * Kennzeichnet gespiegelte Playlists von `source`, die der Dienst nicht mehr auflistet (`origin.missingSince`), und lässt
   * sie sonst unverändert. Gibt zurück, wie viele neu dazugekommen sind.
   */
  markMissingPlaylists: (source: CodaSource, presentExternalIds: readonly string[], at: string) => number;
}

export type CodaStore = CodaStoreState & CodaStoreActions;

/** Teil des Zustands, der persistiert wird (IndexedDB, Schlüssel `STORE_KEY`). */
export type PersistedCodaState = Pick<
  CodaStoreState,
  | 'currentTrack'
  | 'progressSec'
  | 'volume'
  | 'tracks'
  | 'playlists'
  | 'folders'
  | 'localSources'
  | 'sourceFilter'
  | 'queue'
  | 'contextIds'
  | 'anchorId'
  | 'shuffle'
  | 'repeat'
  | 'shelfAlbumKeys'
  | 'artistEdits'
> &
  // Optional: Sicherungen und Stände aus der Zeit vor der Künstlerinfo-Quelle haben das Feld nicht (Standard {}).
  Partial<Pick<CodaStoreState, 'artistInfo' | 'favoritesPlaylistId' | 'records' | 'wishlist' | 'librarySnapshots' | 'favoriteAlbumKeys' | 'playHistory'>>;

export const STORE_KEY = 'coda-music-store';
export const DEFAULT_VOLUME = 0.8;
/**
 * Version des persistierten Inhalts. Die Umstellung des Speicherorts (localStorage -> IndexedDB) ändert
 * das Format nicht (derselbe JSON-Text `{ state, version }`), daher kein Versionssprung: Die Verlagerung
 * übernimmt `idbBackend.ts`, `migratePersistedState` betrifft nur den Inhalt.
 * Ebenso ohne Versionssprung: `records` (Plattensammlung), `favoriteAlbumKeys` und `playHistory`. Alle drei sind
 * optionale Felder; fehlen sie (Stand oder Sicherung davor), gelten die Startwerte `[]`, und `reconcilePersisted`
 * bereinigt sie beim Laden. Eine Migration brauchte es nur, wenn bestehende Daten umgeschrieben werden müssten, und
 * ein Sprung würde Sicherungen dieses Stands für ältere Programmstände als "zu neu" sperren.
 */
export const STORE_VERSION = 6;

/**
 * Persist-Speicher des Stores: IndexedDB mit gedrosseltem Fortschritt und Schreibsperre bis zur
 * Hydration. Exportiert für `flush()` (Tests, Export).
 */
export const persistStorage = createThrottledStorage<PersistedCodaState>({
  throttledKey: 'progressSec',
  backend: createIdbBackend(),
  onWriteResult: (error) => patchPersistStatus({ writeFailed: error !== null }),
});

const initialState: CodaStoreState = {
  currentTrack: null,
  isPlaying: false,
  progressSec: 0,
  volume: DEFAULT_VOLUME,
  tracks: [],
  playlists: [],
  folders: [],
  localSources: [],
  searchQuery: '',
  sourceFilter: 'all',
  artistInfo: {},
  playbackError: null,
  queue: [],
  contextIds: [],
  anchorId: null,
  shuffle: false,
  repeat: 'off',
  history: [],
  shelfAlbumKeys: [],
  artistEdits: {},
  favoritesPlaylistId: null,
  records: [],
  wishlist: [],
  librarySnapshots: {},
  favoriteAlbumKeys: [],
  playHistory: [],
};

// ---------------------------------------------------------------------------
// Hilfsfunktionen (rein, ohne Plattformabhängigkeit)
// ---------------------------------------------------------------------------

/** ISRC normalisieren: trimmen, Großbuchstaben, Bindestriche und Leerzeichen entfernen. */
export function normalizeIsrc(isrc: string): string {
  return isrc.trim().toUpperCase().replace(/[-\s]/g, '');
}

/** Vergleichsschlüssel für die Suche: Kleinschreibung, ohne Diakritika ("é" -> "e"). */
export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/** Optionale Album-Felder, die bei positiver Ganzzahl bzw. nicht leerem Text übernommen werden. */
function pickAlbumFields(input: {
  albumArtist?: string;
  trackNumber?: number;
  discNumber?: number;
  year?: number;
}): Pick<CodaTrack, 'albumArtist' | 'trackNumber' | 'discNumber' | 'year'> {
  const albumArtist = input.albumArtist?.trim();
  const positive = (n: number | undefined) =>
    typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : undefined;
  const fields: Pick<CodaTrack, 'albumArtist' | 'trackNumber' | 'discNumber' | 'year'> = {};
  if (albumArtist) {
    fields.albumArtist = albumArtist;
  }
  const trackNumber = positive(input.trackNumber);
  if (trackNumber !== undefined) {
    fields.trackNumber = trackNumber;
  }
  const discNumber = positive(input.discNumber);
  if (discNumber !== undefined) {
    fields.discNumber = discNumber;
  }
  const year = positive(input.year);
  if (year !== undefined) {
    fields.year = year;
  }
  return fields;
}

/**
 * Felder, die ein bestehender Titel beim Zusammenführen zusätzlich bekommt: ein leeres Album und
 * fehlende Album-Details. Details gelten nur, wenn das Album zum bestehenden passt, damit z. B. die
 * Titelnummer einer Compilation nicht an ein Spotify-Album geheftet wird.
 */
export function missingAlbumFields(
  existing: CodaTrack,
  input: Pick<AddTrackInput, 'album' | 'albumArtist' | 'trackNumber' | 'discNumber' | 'year'>,
): Partial<CodaTrack> {
  const inputAlbum = input.album.trim();
  const filled: Partial<CodaTrack> = {};
  const edited = existing.editedFields ?? [];
  const sameAlbum =
    inputAlbum !== '' &&
    (existing.album === '' || normalizeSearchText(existing.album) === normalizeSearchText(inputAlbum));
  if (!sameAlbum || edited.includes('album')) {
    return filled;
  }
  if (existing.album === '' && !edited.includes('album')) {
    filled.album = inputAlbum;
  }
  const fields = pickAlbumFields(input);
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    if (existing[key] === undefined && !edited.includes(key)) {
      Object.assign(filled, { [key]: fields[key] });
    }
  }
  return filled;
}

const EDITABLE_FIELDS: readonly EditableTrackField[] = [
  'title',
  'artist',
  'album',
  'albumArtist',
  'trackNumber',
  'discNumber',
  'year',
  'coverUrl',
];

/**
 * Wendet `patch` auf eine Kopie von `track` an. Gibt `null` zurück, wenn sich nichts ändert.
 * Strings werden getrimmt, ISRCs normalisiert, `null` entfernt optionale Felder.
 */
export function applyMetadataPatch(
  track: CodaTrack,
  patch: TrackMetadataPatch,
  { userEdit = false }: UpdateMetadataOptions = {},
): CodaTrack | null {
  const next: CodaTrack = { ...track };
  const changedKeys: string[] = [];
  for (const key of Object.keys(patch) as (keyof TrackMetadataPatch)[]) {
    const value = patch[key];
    if (value === undefined) {
      continue;
    }
    if (value === null) {
      if (next[key as ClearableMetadataKey] !== undefined) {
        delete next[key as ClearableMetadataKey];
        changedKeys.push(key);
      }
      continue;
    }
    const normalized =
      key === 'isrc' ? normalizeIsrc(value as string) : typeof value === 'string' ? value.trim() : value;
    if (next[key] !== normalized) {
      Object.assign(next, { [key]: normalized });
      changedKeys.push(key);
    }
  }
  if (changedKeys.length === 0) {
    return null;
  }
  if (userEdit) {
    const edited = new Set(next.editedFields ?? []);
    for (const key of changedKeys) {
      if ((EDITABLE_FIELDS as readonly string[]).includes(key)) {
        edited.add(key as EditableTrackField);
      }
    }
    if (edited.size > 0) {
      next.editedFields = EDITABLE_FIELDS.filter((field) => edited.has(field));
    }
  }
  return next;
}

function withoutFolder(playlist: CodaPlaylist): CodaPlaylist {
  const { folderId: _folderId, ...rest } = playlist;
  return rest;
}

function withoutParent(folder: CodaPlaylistFolder): CodaPlaylistFolder {
  const { parentId: _parentId, ...rest } = folder;
  return rest;
}

export function createId(prefix: string): string {
  const random =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${random}`;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const clampProgress = (sec: number, track: CodaTrack | null): number =>
  clamp(sec, 0, track?.durationSec ?? 0);

export type LibrarySnapshots = Partial<Record<CodaSource, string[]>>;

function sanitizeLibrarySnapshots(value: unknown): LibrarySnapshots {
  return typeof value !== 'object' || value === null
    ? {}
    : Object.fromEntries(
        Object.entries(value).flatMap(([source, ids]) =>
          Array.isArray(ids) ? [[source, ids.filter((id) => typeof id === 'string')]] : [],
        ),
      );
}

function sanitizePlaylistOrigin(playlist: CodaPlaylist): CodaPlaylist {
  const origin = playlist.origin as Partial<PlaylistOrigin> | undefined;
  if (origin === undefined) {
    return playlist;
  }
  if (typeof origin?.source === 'string' && typeof origin.externalId === 'string') {
    return playlist;
  }
  const { origin: _invalid, ...rest } = playlist;
  return rest;
}

/** IDs der früheren Demo-Bibliothek (`trk-…`, `pl-…`); echte IDs nutzen `_`. */
const isDemoTrackId = (id: string): boolean => id.startsWith('trk-');
const isDemoPlaylistId = (id: string): boolean => id.startsWith('pl-');

/** Entfernt Demo-Titel und -Playlists samt Verweisen aus Warteschlange und Kontext. */
function removeDemoEntries(state: Partial<PersistedCodaState>): Partial<PersistedCodaState> {
  const { demoLibraryLoaded: _flag, ...rest } = state as Partial<PersistedCodaState> & {
    demoLibraryLoaded?: unknown;
  };
  const keepTrackId = (id: string) => !isDemoTrackId(id);
  return {
    ...rest,
    tracks: rest.tracks?.filter((t) => keepTrackId(t.id)),
    playlists: rest.playlists
      ?.filter((p) => !isDemoPlaylistId(p.id))
      .map((p) => ({ ...p, trackIds: p.trackIds.filter(keepTrackId) })),
    queue: rest.queue?.filter(keepTrackId),
    contextIds: rest.contextIds?.filter(keepTrackId),
    anchorId: rest.anchorId && keepTrackId(rest.anchorId) ? rest.anchorId : null,
    currentTrack: rest.currentTrack && keepTrackId(rest.currentTrack.id) ? rest.currentTrack : null,
  };
}

/**
 * Migration des persistierten Zustands. Version 2 kannte keine Warteschlange/Shuffle/Wiederholen;
 * vorhandene Daten bleiben unverändert, fehlende Felder werden mit Standardwerten ergänzt.
 * Version 4 führt `CodaPlaylist.origin` ein; das Feld ist optional, bestehende Playlists gelten
 * als eigene und bleiben unverändert. Version 5 entfernt die frühere Demo-Bibliothek.
 * Ordner-Quellen (`localSources`, `CodaTrack.localPath` & Co.) kamen ohne Versionssprung hinzu: alle neuen
 * Felder sind optional, und ein Stand ohne `localSources` behält beim Laden den Standardwert `[]`.
 */
export function migratePersistedState(persistedState: unknown, version: number): PersistedCodaState {
  let state = { ...((persistedState ?? {}) as Partial<PersistedCodaState>) };
  if (version < 3) {
    state = { ...state, queue: [], contextIds: [], anchorId: null, shuffle: false, repeat: 'off' };
  }
  if (version < 4 && Array.isArray(state.playlists)) {
    // Ohne `origin` bleiben Playlists eigene Coda-Playlists; nur beschädigte Herkunft wird entfernt.
    state = { ...state, playlists: state.playlists.map(sanitizePlaylistOrigin) };
  }
  if (version < 5) {
    state = removeDemoEntries(state);
  }
  if (version < 6 && !Array.isArray(state.folders)) {
    state = { ...state, folders: [] };
  }
  // Regal und Künstlerangaben kamen ohne Versionssprung hinzu; fehlen sie, bleiben die Startwerte des Stores.
  return state as PersistedCodaState;
}

/**
 * Führt die Felder zweier Entwicklungslinien zusammen, ohne etwas zu verlieren (beim Laden und beim Import
 * einer Sicherung):
 *  - `homeAlbumIds` ("Meine Auswahl", lokaler Rechner) -> `shelfAlbumKeys` ("Im Regal"): vorhandene Regal-Alben
 *    bleiben vorn, Alben der Auswahl kommen in ihrer Reihenfolge dahinter (ohne Dubletten). Das alte Feld entfällt.
 *  - `artistEdits[…].bio` (eigener Text der Basis) -> `artistInfo[…]` als eigener Text; `artistEdits` behält nur
 *    das Bild. Eine bereits vorhandene Wahl für den Künstler hat Vorrang.
 *  - `artistInfo` wird bereinigt (unbekannte Quelle, zu langer Text).
 *  - Plattensammlung, Lieblingsalben und Wiedergabeverlauf werden bereinigt (fehlende Felder = leer, kaputte Einträge fallen weg).
 *  - Die Cover-Felder der Playlists (`coverUrl`, `customCover`, `syncCoverUrl`) werden bereinigt.
 * Gibt nur die geänderten Felder zurück.
 */
export function reconcilePersisted(
  persisted: Record<string, unknown>,
): {
  shelfAlbumKeys: string[];
  artistEdits: Record<string, ArtistEdit>;
  artistInfo: ArtistInfoMap;
  favoritesPlaylistId: string | null;
  records: CollectionRecord[];
  wishlist: WishlistEntry[];
  librarySnapshots: LibrarySnapshots;
  favoriteAlbumKeys: string[];
  playHistory: PlayHistoryEntry[];
  playlists?: CodaPlaylist[];
} {
  const shelf = mergeLegacyHomeSelection(sanitizeHomeAlbumIds(persisted.shelfAlbumKeys), persisted.homeAlbumIds);
  const migrated = migrateArtistEditBios(persisted.artistEdits, sanitizeArtistInfoMap(persisted.artistInfo));
  const favoritesId = persisted.favoritesPlaylistId;
  return {
    shelfAlbumKeys: shelf,
    artistEdits: migrated.artistEdits,
    artistInfo: migrated.artistInfo,
    // Nur eine nicht leere Zeichenkette ist eine ID; ob es die Playlist noch gibt, prüft der Like beim Benutzen.
    favoritesPlaylistId: typeof favoritesId === 'string' && favoritesId !== '' ? favoritesId : null,
    records: sanitizeRecords(persisted.records),
    wishlist: sanitizeWishlist(persisted.wishlist),
    librarySnapshots: sanitizeLibrarySnapshots(persisted.librarySnapshots),
    favoriteAlbumKeys: sanitizeFavoriteAlbumKeys(persisted.favoriteAlbumKeys),
    playHistory: sanitizePlayHistory(persisted.playHistory),
    // Cover-Felder der Playlists (optional, ohne Versionssprung) werden bereinigt; fehlende Playlists bleiben fehlend.
    ...(Array.isArray(persisted.playlists) ? { playlists: sanitizePlaylistCovers(persisted.playlists as CodaPlaylist[]) } : {}),
  };
}

/** Der persistierte Ausschnitt eines Zustands (flüchtiger UI-Zustand wie Suche oder Wiedergabe läuft entfällt). */
export function toPersistedState(state: CodaStoreState): PersistedCodaState {
  return {
    currentTrack: state.currentTrack,
    progressSec: state.progressSec,
    volume: state.volume,
    tracks: state.tracks,
    playlists: state.playlists,
    folders: state.folders,
    localSources: state.localSources,
    sourceFilter: state.sourceFilter,
    artistInfo: state.artistInfo,
    queue: state.queue,
    contextIds: state.contextIds,
    anchorId: state.anchorId,
    shuffle: state.shuffle,
    repeat: state.repeat,
    shelfAlbumKeys: state.shelfAlbumKeys,
    artistEdits: state.artistEdits,
    favoritesPlaylistId: state.favoritesPlaylistId,
    records: state.records,
    wishlist: state.wishlist,
    librarySnapshots: state.librarySnapshots,
    favoriteAlbumKeys: state.favoriteAlbumKeys,
    playHistory: state.playHistory,
  };
}

/** Standardwerte der persistierten Felder (für Importe, denen Felder fehlen). */
export function defaultPersistedState(): PersistedCodaState {
  return toPersistedState(initialState);
}

/**
 * ID der Lieblingslieder-Playlist; legt sie an, wenn es sie nicht gibt (nie angelegt oder gelöscht). Name in der
 * aktiven Sprache, keine Herkunft, Wurzelordner: eine ganz normale eigene Playlist.
 */
function ensureFavorites(
  get: () => CodaStore,
  set: (partial: Partial<CodaStore>) => void,
): string {
  const state = get();
  const existing = findFavoritesPlaylist(state.playlists, state.favoritesPlaylistId);
  if (existing) {
    return existing.id;
  }
  const playlist: CodaPlaylist = {
    id: createId('pl'),
    name: t('likes.playlistName'),
    trackIds: [],
    createdAt: new Date().toISOString(),
  };
  set({ playlists: [...state.playlists, playlist], favoritesPlaylistId: playlist.id });
  return playlist.id;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useCodaStore = create<CodaStore>()(
  persist(
    (set, get) => ({
      ...initialState,

      play: (track, context) => {
        if (!playsInCoda(track)) {
          // Läuft nur in Tidal: dort öffnen. Was in Coda gerade spielt, bleibt unverändert.
          const target = tidalTrackTarget(track);
          if (target) {
            openInTidalWithNotice(target);
          } else {
            set({ playbackError: t('tidal.msg.noId') });
          }
          return;
        }
        set((state) => {
          const contextIds =
            context ?? (state.contextIds.includes(track.id) ? state.contextIds : [track.id]);
          const changed = state.currentTrack !== null && state.currentTrack.id !== track.id;
          return {
            currentTrack: track,
            isPlaying: true,
            progressSec: state.currentTrack?.id === track.id ? state.progressSec : 0,
            playbackError: null,
            contextIds,
            anchorId: contextIds.includes(track.id) ? track.id : state.anchorId,
            history:
              changed && state.currentTrack
                ? pushHistory(state.history, state.currentTrack.id)
                : state.history,
            playHistory: recordPlay(state.playHistory, track.id, new Date().toISOString()),
          };
        });
      },

      next: (auto = false) => {
        const state = get();
        if (auto && state.repeat === 'one' && state.currentTrack) {
          set({ progressSec: 0, isPlaying: true });
          return true;
        }
        // Titel, die nur in Tidal laufen, werden übersprungen. Der Fortsetzungspunkt bleibt im Kontext, auch wenn er inzwischen
        // auf Tidal umgestellt wurde; sonst finge die Liste wieder von vorn an.
        const known = new Set(state.tracks.filter(playsInCoda).map((t) => t.id));
        const queue = state.queue.filter((id) => known.has(id));
        const contextIds = state.contextIds.filter((id) => known.has(id) || id === state.anchorId);
        const current = state.currentTrack;
        // Der Fortsetzungspunkt ist der zuletzt aus dem Kontext gespielte Titel. Ein
        // eingereihter Titel, der zufällig auch im Kontext liegt, verschiebt ihn nicht.
        const cursorId =
          state.anchorId ?? (current && contextIds.includes(current.id) ? current.id : null);
        const pick = pickNext({
          contextIds,
          cursorId,
          queue,
          shuffle: state.shuffle,
          repeat: state.repeat,
        });
        const track = pick ? state.tracks.find((t) => t.id === pick.trackId && playsInCoda(t)) : undefined;
        if (!pick || !track) {
          if (auto) {
            set({ isPlaying: false });
          }
          return false;
        }
        set({
          currentTrack: track,
          isPlaying: true,
          progressSec: 0,
          playbackError: null,
          queue: pick.fromQueue ? queue.slice(1) : queue,
          anchorId: pick.fromQueue ? state.anchorId : track.id,
          history: current ? pushHistory(state.history, current.id) : state.history,
          playHistory: recordPlay(state.playHistory, track.id, new Date().toISOString()),
        });
        return true;
      },

      previous: () => {
        const state = get();
        const current = state.currentTrack;
        if (!current) {
          return;
        }
        if (state.progressSec > RESTART_THRESHOLD_SEC) {
          set({ progressSec: 0 });
          return;
        }
        const known = new Set(state.tracks.filter(playsInCoda).map((t) => t.id));
        let previousId: string | null = null;
        let history = state.history;
        while (history.length > 0 && previousId === null) {
          const candidate = history[history.length - 1];
          history = history.slice(0, -1);
          if (known.has(candidate)) {
            previousId = candidate;
          }
        }
        if (previousId === null && !state.shuffle) {
          const contextIds = state.contextIds.filter((id) => known.has(id) || id === state.anchorId);
          const cursorId =
            state.anchorId ?? (contextIds.includes(current.id) ? current.id : null);
          previousId = pickPrevious(contextIds, cursorId, state.repeat);
        }
        const track = previousId ? state.tracks.find((t) => t.id === previousId && playsInCoda(t)) : undefined;
        if (!track) {
          set({ progressSec: 0 });
          return;
        }
        set({
          currentTrack: track,
          isPlaying: true,
          progressSec: 0,
          playbackError: null,
          history,
          anchorId: state.contextIds.includes(track.id) ? track.id : state.anchorId,
          playHistory: recordPlay(state.playHistory, track.id, new Date().toISOString()),
        });
      },

      addToQueue: (trackId) =>
        set((state) =>
          state.tracks.some((t) => t.id === trackId && playsInCoda(t)) ? { queue: [...state.queue, trackId] } : {},
        ),

      playNextInQueue: (trackId) =>
        set((state) =>
          state.tracks.some((t) => t.id === trackId && playsInCoda(t)) ? { queue: [trackId, ...state.queue] } : {},
        ),

      removeFromQueue: (index) =>
        set((state) => ({ queue: state.queue.filter((_, i) => i !== index) })),

      moveInQueue: (fromIndex, toIndex) =>
        set((state) => {
          const queue = moveIndex(state.queue, fromIndex, toIndex);
          return queue === state.queue ? {} : { queue: [...queue] };
        }),

      clearQueue: () => set({ queue: [] }),

      toggleShuffle: () => set((state) => ({ shuffle: !state.shuffle })),

      cycleRepeat: () => set((state) => ({ repeat: REPEAT_CYCLE[state.repeat] })),

      togglePlay: () =>
        set((state) => (state.currentTrack ? { isPlaying: !state.isPlaying } : {})),

      pause: () => set({ isPlaying: false }),

      seek: (sec) => set((state) => ({ progressSec: clampProgress(sec, state.currentTrack) })),

      setVolume: (v) => set({ volume: clamp(v, 0, 1) }),

      setProgress: (sec) =>
        set((state) => ({ progressSec: clampProgress(sec, state.currentTrack) })),

      setSearchQuery: (q) => set({ searchQuery: q }),

      setSourceFilter: (f) => set({ sourceFilter: f }),

      setArtistInfo: (artistKey, patch) =>
        set((state) => {
          if (!artistKey) {
            return {};
          }
          const next = applyArtistOverridePatch(state.artistInfo[artistKey], patch, new Date().toISOString());
          const { [artistKey]: _old, ...rest } = state.artistInfo;
          if (!next) {
            return artistKey in state.artistInfo ? { artistInfo: rest } : {};
          }
          return { artistInfo: { ...rest, [artistKey]: next } };
        }),

      resetArtistInfo: (artistKey) =>
        set((state) => {
          if (!(artistKey in state.artistInfo)) {
            return {};
          }
          const { [artistKey]: _old, ...rest } = state.artistInfo;
          return { artistInfo: rest };
        }),

      setActiveSource: (trackId, source) =>
        set((state) => {
          const track = state.tracks.find((t) => t.id === trackId);
          if (!track || !track.sources.includes(source) || track.activeSource === source) {
            return {};
          }
          const updated: CodaTrack = { ...track, activeSource: source };
          return {
            tracks: state.tracks.map((t) => (t.id === trackId ? updated : t)),
            currentTrack: state.currentTrack?.id === trackId ? updated : state.currentTrack,
            // Umstellen auf Tidal hält an, statt ungefragt Tidal zu öffnen.
            ...(state.currentTrack?.id === trackId && !playsInCoda(updated) ? { isPlaying: false } : {}),
          };
        }),

      createPlaylist: (name, description) => {
        const trimmedDescription = description?.trim();
        const playlist: CodaPlaylist = {
          id: createId('pl'),
          name: name.trim(),
          ...(trimmedDescription ? { description: trimmedDescription } : {}),
          trackIds: [],
          createdAt: new Date().toISOString(),
        };
        set((state) => ({ playlists: [...state.playlists, playlist] }));
        return playlist.id;
      },

      addTrackToPlaylist: (playlistId, trackId) =>
        set((state) => {
          const trackExists = state.tracks.some((t) => t.id === trackId);
          const playlist = state.playlists.find((p) => p.id === playlistId);
          if (!trackExists || !playlist || playlist.trackIds.includes(trackId)) {
            return {};
          }
          return {
            playlists: state.playlists.map((p) =>
              p.id === playlistId ? { ...p, trackIds: [...p.trackIds, trackId] } : p,
            ),
          };
        }),

      removePlaylist: (playlistId) =>
        set((state) => ({
          playlists: state.playlists.filter((p) => p.id !== playlistId),
          // Gelöschte "Lieblingslieder": die ID entfällt, der nächste Like legt die Playlist neu an.
          favoritesPlaylistId: state.favoritesPlaylistId === playlistId ? null : state.favoritesPlaylistId,
        })),

      toggleLike: (trackId) => {
        const state = get();
        if (!state.tracks.some((track) => track.id === trackId)) {
          return false;
        }
        const favorites = findFavoritesPlaylist(state.playlists, state.favoritesPlaylistId);
        if (favorites?.trackIds.includes(trackId)) {
          get().removeTracksFromPlaylist(favorites.id, [trackId]);
          return false;
        }
        get().addTracksToPlaylist(ensureFavorites(get, set), [trackId]);
        return true;
      },

      toggleFavoriteAlbum: (albumKey) => {
        const { keys, liked } = toggleFavoriteAlbumKey(get().favoriteAlbumKeys, albumKey);
        set({ favoriteAlbumKeys: keys });
        return liked;
      },

      addWish: (input) => {
        const wish = normalizeWish(input);
        if (!wish) {
          return 'invalid';
        }
        return get().addWishes([wish]) > 0 ? 'added' : 'exists';
      },

      addWishes: (inputs) => {
        const known = new Set(wishIndex(get().wishlist).keys());
        const addedAt = new Date().toISOString();
        const entries: WishlistEntry[] = [];
        for (const input of inputs) {
          const wish = normalizeWish(input);
          if (wish && !known.has(wishKey(wish))) {
            known.add(wishKey(wish));
            entries.push({ ...wish, id: createId('wish'), addedAt });
          }
        }
        if (entries.length > 0) {
          set((state) => ({ wishlist: [...entries, ...state.wishlist] }));
        }
        return entries.length;
      },

      setLibrarySnapshot: (source, trackIds) =>
        set((state) => ({ librarySnapshots: { ...state.librarySnapshots, [source]: [...trackIds] } })),

      removeWish: (id) => get().removeWishes([id]),

      removeWishes: (ids) => {
        const gone = new Set(ids);
        set((state) => ({ wishlist: state.wishlist.filter((entry) => !gone.has(entry.id)) }));
      },

      appendToQueue: (trackIds) => {
        const state = get();
        const known = new Set(state.tracks.filter(playsInCoda).map((track) => track.id));
        const queued = new Set(state.queue);
        const added = [...new Set(trackIds)].filter((id) => known.has(id) && !queued.has(id));
        if (added.length > 0) {
          set({ queue: [...state.queue, ...added] });
        }
        return added.length;
      },

      addRecord: (input) => {
        const result = normalizeRecordInput(input);
        if (!result.ok) {
          return result;
        }
        const record: CollectionRecord = { ...result.value, id: createId('rec'), addedAt: new Date().toISOString() };
        set((state) => ({ records: [...state.records, record] }));
        return { ok: true, id: record.id };
      },

      updateRecord: (id, input) => {
        const existing = get().records.find((record) => record.id === id);
        if (!existing) {
          return { ok: false, error: { code: 'not-found' } };
        }
        // Nicht genannte Felder (`undefined`) bleiben wie sie sind; ein leerer Wert ('' , null, []) löscht das Feld.
        const base: RecordInput = {
          artist: existing.artist,
          album: existing.album,
          year: existing.year,
          label: existing.label,
          format: existing.format,
          notes: existing.notes,
          coverUrl: existing.coverUrl,
          linkedAlbumKey: existing.linkedAlbumKey,
          lpNumber: existing.lpNumber,
          formatSize: existing.formatSize,
          rpm: existing.rpm,
          discCount: existing.discCount,
          genres: existing.genres,
          styles: existing.styles,
          mbReleaseId: existing.mbReleaseId,
        };
        const merged: Record<string, unknown> = { ...base };
        for (const [key, value] of Object.entries(input)) {
          if (value !== undefined) {
            merged[key] = value;
          }
        }
        const result = normalizeRecordInput(merged as RecordInput, id);
        if (!result.ok) {
          return result;
        }
        const updated: CollectionRecord = { ...result.value, id: existing.id, addedAt: existing.addedAt };
        set((state) => ({ records: state.records.map((record) => (record.id === id ? updated : record)) }));
        return { ok: true, id };
      },

      removeRecord: (id) => set((state) => ({ records: state.records.filter((record) => record.id !== id) })),

      addRecords: (inputs) => {
        if (inputs.length === 0) {
          return 0;
        }
        const now = new Date().toISOString();
        const created = inputs.map((value): CollectionRecord => ({ ...value, id: createId('rec'), addedAt: now }));
        set((state) => ({ records: [...state.records, ...created] }));
        return created.length;
      },

      createPlaylistWithTracks: (name, trackIds) => {
        const id = get().createPlaylist(name);
        get().addTracksToPlaylist(id, trackIds);
        return id;
      },

      addToShelf: (albumKey) =>
        set((state) =>
          state.shelfAlbumKeys.includes(albumKey) ? {} : { shelfAlbumKeys: [...state.shelfAlbumKeys, albumKey] },
        ),

      removeFromShelf: (albumKey) =>
        set((state) => ({ shelfAlbumKeys: state.shelfAlbumKeys.filter((key) => key !== albumKey) })),

      moveShelfAlbum: (albumKey, toIndex) =>
        set((state) => {
          const next = moveHomeAlbumId(state.shelfAlbumKeys, albumKey, toIndex);
          return next === state.shelfAlbumKeys ? {} : { shelfAlbumKeys: [...next] };
        }),

      setArtistEdit: (artistKey, edit) =>
        set((state) => {
          const next = { ...state.artistEdits };
          if (edit === null) {
            delete next[artistKey];
          } else {
            next[artistKey] = edit;
          }
          return { artistEdits: next };
        }),

      createFolder: (name, parentId = null) => {
        const trimmed = name.trim();
        if (!trimmed) {
          return '';
        }
        const folder: CodaPlaylistFolder = {
          id: createId('fld'),
          name: trimmed,
          createdAt: new Date().toISOString(),
          ...(parentId && get().folders.some((f) => f.id === parentId) ? { parentId } : {}),
        };
        set((state) => ({ folders: [...state.folders, folder] }));
        return folder.id;
      },

      renameFolder: (folderId, name) =>
        set((state) => {
          const trimmed = name.trim();
          if (!trimmed) {
            return {};
          }
          return { folders: state.folders.map((f) => (f.id === folderId ? { ...f, name: trimmed } : f)) };
        }),

      deleteFolder: (folderId) =>
        set((state) => {
          const doomed = state.folders.find((f) => f.id === folderId);
          if (!doomed) {
            return {};
          }
          const newParent = doomed.parentId ?? null;
          return {
            folders: state.folders
              .filter((f) => f.id !== folderId)
              .map((f) =>
                f.parentId === folderId
                  ? newParent === null
                    ? withoutParent(f)
                    : { ...f, parentId: newParent }
                  : f,
              ),
            // Playlists des gelöschten Ordners wandern in die Wurzel (nicht in den Elternordner),
            // damit "Löschen" für den Nutzer einheitlich "zurück in die Wurzel" bedeutet.
            playlists: state.playlists.map((p) => (p.folderId === folderId ? withoutFolder(p) : p)),
          };
        }),

      movePlaylistToFolder: (playlistId, folderId) =>
        set((state) => {
          if (folderId !== null && !state.folders.some((f) => f.id === folderId)) {
            return {};
          }
          return {
            playlists: state.playlists.map((p) => {
              if (p.id !== playlistId) {
                return p;
              }
              return folderId === null ? withoutFolder(p) : { ...p, folderId };
            }),
          };
        }),

      renamePlaylist: (playlistId, name, description) =>
        set((state) => {
          const trimmedName = name.trim();
          if (!trimmedName) {
            return {};
          }
          const trimmedDescription = description?.trim();
          return {
            playlists: state.playlists.map((p) => {
              if (p.id !== playlistId) {
                return p;
              }
              const { description: _old, ...rest } = p;
              return {
                ...rest,
                name: trimmedName,
                ...(trimmedDescription ? { description: trimmedDescription } : {}),
              };
            }),
          };
        }),

      setPlaylistCover: (playlistId, coverUrl) =>
        set((state) => ({
          playlists: state.playlists.map((p) => {
            if (p.id !== playlistId) {
              return p;
            }
            const { coverUrl: _cover, customCover: _custom, syncCoverUrl: _sync, ...rest } = p;
            // Das Cover des Dienstes bleibt als Rückfallebene ("Sync-Cover wiederherstellen").
            const sync = p.customCover ? p.syncCoverUrl : p.origin ? p.coverUrl : undefined;
            const next = sanitizePlaylistCover({ ...rest, coverUrl, customCover: true, ...(sync ? { syncCoverUrl: sync } : {}) });
            return next.customCover ? next : p;
          }),
        })),

      clearPlaylistCover: (playlistId) =>
        set((state) => ({
          playlists: state.playlists.map((p) => {
            if (p.id !== playlistId) {
              return p;
            }
            const { coverUrl: _cover, customCover: _custom, syncCoverUrl: _sync, ...rest } = p;
            return { ...rest, ...withoutCustomCover(p) };
          }),
        })),

      removeTrackFromPlaylist: (playlistId, trackId) =>
        set((state) => ({
          playlists: state.playlists.map((p) =>
            p.id === playlistId ? { ...p, trackIds: p.trackIds.filter((id) => id !== trackId) } : p,
          ),
        })),

      removeTrack: (trackId) =>
        set((state) => ({
          tracks: state.tracks.filter((t) => t.id !== trackId),
          queue: state.queue.filter((id) => id !== trackId),
          contextIds: state.contextIds.filter((id) => id !== trackId),
          history: state.history.filter((id) => id !== trackId),
          playHistory: removeFromPlayHistory(state.playHistory, trackId),
          anchorId: state.anchorId === trackId ? null : state.anchorId,
          playlists: state.playlists.map((p) => ({
            ...p,
            trackIds: p.trackIds.filter((id) => id !== trackId),
          })),
          ...(state.currentTrack?.id === trackId
            ? { currentTrack: null, isPlaying: false, progressSec: 0 }
            : {}),
        })),

      forgetSource: (source) => {
        const state = get();
        const plan = planSourceForget(state.tracks, state.playlists, source);
        const gone = plan.removedTrackIds;
        const favoritesGone = state.favoritesPlaylistId !== null && plan.removedPlaylistIds.has(state.favoritesPlaylistId);
        set({
          tracks: plan.tracks,
          playlists: plan.playlists,
          librarySnapshots: { ...state.librarySnapshots, [source]: undefined },
          queue: state.queue.filter((id) => !gone.has(id)),
          contextIds: state.contextIds.filter((id) => !gone.has(id)),
          history: state.history.filter((id) => !gone.has(id)),
          playHistory: [...gone].reduce((history, id) => removeFromPlayHistory(history, id), state.playHistory),
          anchorId: state.anchorId !== null && gone.has(state.anchorId) ? null : state.anchorId,
          favoritesPlaylistId: favoritesGone ? null : state.favoritesPlaylistId,
          ...(state.currentTrack && gone.has(state.currentTrack.id)
            ? { currentTrack: null, isPlaying: false, progressSec: 0 }
            : // Bleibt der laufende Titel über eine andere Quelle, muss auch er die neue aktive Quelle tragen.
              { currentTrack: plan.tracks.find((track) => track.id === state.currentTrack?.id) ?? state.currentTrack }),
        });
      },

      setPlaybackError: (message) => set({ playbackError: message }),

      addTrackToCoda: (input) => {
        const isrc = normalizeIsrc(input.isrc);
        const sourceId = input.sourceId?.trim() || undefined;
        // Ohne ISRC (z. B. lokale Datei ohne Tag) ist kein sicherer Abgleich über Quellen möglich;
        // eine bekannte Quell-ID erkennt aber denselben Titel bei erneutem Import wieder.
        const { tracks } = get();
        const existing =
          (isrc ? tracks.find((t) => t.isrc === isrc) : undefined) ??
          (sourceId ? tracks.find((t) => t.sourceIds?.[input.source] === sourceId) : undefined);

        if (existing) {
          const addsSource = !existing.sources.includes(input.source);
          const addsId = sourceId !== undefined && existing.sourceIds?.[input.source] !== sourceId;
          const addsCover =
            !existing.coverUrl && input.coverUrl !== '' && !existing.editedFields?.includes('coverUrl');
          const filled = missingAlbumFields(existing, input);
          // Nur bei gleichem Album: Ein Titel kann in Coda auf einem anderen Album liegen als bei Tidal (Compilation).
          if (
            input.tidalAlbumId &&
            existing.tidalAlbumId !== input.tidalAlbumId &&
            normalizeSearchText(filled.album ?? existing.album) === normalizeSearchText(input.album)
          ) {
            filled.tidalAlbumId = input.tidalAlbumId;
          }
          if (addsSource || addsId || addsCover || Object.keys(filled).length > 0) {
            const merged: CodaTrack = {
              ...existing,
              ...filled,
              sources: addsSource ? [...existing.sources, input.source] : existing.sources,
              // Tidal-Titel laufen außerhalb von Coda: Kommt eine Quelle dazu, die Coda selbst abspielt, gilt diese.
              activeSource: addsSource && existing.activeSource === 'tidal' ? input.source : existing.activeSource,
              coverUrl: addsCover ? input.coverUrl : existing.coverUrl,
              ...(sourceId !== undefined
                ? { sourceIds: { ...existing.sourceIds, [input.source]: sourceId } }
                : {}),
            };
            set((state) => ({
              tracks: state.tracks.map((t) => (t.id === existing.id ? merged : t)),
              currentTrack:
                state.currentTrack?.id === existing.id ? merged : state.currentTrack,
            }));
          }
          return { status: 'merged', trackId: existing.id };
        }

        const track: CodaTrack = {
          id: createId('trk'),
          isrc,
          title: input.title.trim(),
          artist: input.artist.trim(),
          album: input.album.trim(),
          ...pickAlbumFields(input),
          durationSec: Math.max(0, input.durationSec),
          coverUrl: input.coverUrl,
          sources: [input.source],
          activeSource: input.source,
          ...(sourceId !== undefined ? { sourceIds: { [input.source]: sourceId } } : {}),
          ...(input.tidalAlbumId ? { tidalAlbumId: input.tidalAlbumId } : {}),
          addedAt: new Date().toISOString(),
        };
        set((state) => ({ tracks: [...state.tracks, track] }));
        return { status: 'created', trackId: track.id };
      },

      updateTrackMetadata: (trackId, patch, options) => {
        const track = get().tracks.find((t) => t.id === trackId);
        const next = track ? applyMetadataPatch(track, patch, options) : null;
        if (!next) {
          return false;
        }
        set((state) => ({
          tracks: state.tracks.map((t) => (t.id === trackId ? next : t)),
          currentTrack: state.currentTrack?.id === trackId ? next : state.currentTrack,
        }));
        return true;
      },

      updateTracksMetadata: (trackIds, patch, options) => {
        const wanted = new Set(trackIds);
        const updated = new Map<string, CodaTrack>();
        for (const track of get().tracks) {
          const next = wanted.has(track.id) ? applyMetadataPatch(track, patch, options) : null;
          if (next) {
            updated.set(track.id, next);
          }
        }
        if (updated.size > 0) {
          set((state) => ({
            tracks: state.tracks.map((t) => updated.get(t.id) ?? t),
            currentTrack: state.currentTrack
              ? (updated.get(state.currentTrack.id) ?? state.currentTrack)
              : state.currentTrack,
          }));
        }
        return updated.size;
      },

      addTracksToPlaylist: (playlistId, trackIds) => {
        const state = get();
        const playlist = state.playlists.find((p) => p.id === playlistId);
        if (!playlist) {
          return 0;
        }
        const known = new Set(state.tracks.map((t) => t.id));
        const present = new Set(playlist.trackIds);
        const added = [...new Set(trackIds)].filter((id) => known.has(id) && !present.has(id));
        if (added.length > 0) {
          set((current) => ({
            playlists: current.playlists.map((p) =>
              p.id === playlistId ? { ...p, trackIds: [...p.trackIds, ...added] } : p,
            ),
          }));
        }
        return added.length;
      },

      removeTracksFromPlaylist: (playlistId, trackIds) =>
        set((state) => {
          const removed = new Set(trackIds);
          return {
            playlists: state.playlists.map((p) =>
              p.id === playlistId ? { ...p, trackIds: p.trackIds.filter((id) => !removed.has(id)) } : p,
            ),
          };
        }),

      moveTrackInPlaylist: (playlistId, trackId, toIndex) =>
        set((state) => ({
          playlists: state.playlists.map((p) =>
            p.id === playlistId ? { ...p, trackIds: moveId(p.trackIds, trackId, toIndex) } : p,
          ),
        })),

      moveTracksInPlaylist: (playlistId, trackIds, insertIndex) =>
        set((state) => ({
          playlists: state.playlists.map((p) =>
            p.id === playlistId ? { ...p, trackIds: moveIds(p.trackIds, trackIds, insertIndex) } : p,
          ),
        })),

      mergeTrackInto: (fromId, intoId) =>
        set((state) => {
          const target = state.tracks.find((t) => t.id === intoId);
          if (fromId === intoId || !target || !state.tracks.some((t) => t.id === fromId)) {
            return {};
          }
          const swap = (id: string) => (id === fromId ? intoId : id);
          const unique = (ids: string[]) => [...new Set(ids)];
          return {
            tracks: state.tracks.filter((t) => t.id !== fromId),
            playlists: state.playlists.map((p) => ({
              ...p,
              trackIds: unique(p.trackIds.map(swap)),
              // Steht der Zieltitel selbst noch in der Playlist des Dienstes, ist der zusammengeführte nicht mehr „nur in Coda“.
              ...(Array.isArray(p.goneTrackIds)
                ? {
                    goneTrackIds: p.goneTrackIds.flatMap((id) =>
                      id !== fromId ? [id] : p.trackIds.includes(intoId) ? [] : [intoId],
                    ),
                  }
                : {}),
            })),
            queue: state.queue.map(swap),
            contextIds: unique(state.contextIds.map(swap)),
            history: state.history.map(swap),
            playHistory: replaceInPlayHistory(state.playHistory, fromId, intoId),
            anchorId: state.anchorId === null ? null : swap(state.anchorId),
            currentTrack: state.currentTrack?.id === fromId ? target : state.currentTrack,
          };
        }),

      upsertMirroredPlaylist: (input) => {
        const syncedAt = input.syncedAt ?? new Date().toISOString();
        const name = input.name.trim() || t('playlists.unnamed');
        const description = input.description?.trim();
        const origin: PlaylistOrigin = {
          source: input.source,
          externalId: input.externalId,
          lastSyncedAt: syncedAt,
        };
        const existing = get().playlists.find(
          (p) => p.origin?.source === input.source && p.origin.externalId === input.externalId,
        );
        if (existing) {
          const merged = mergeMirroredTrackIds(existing.trackIds, input.trackIds, get().tracks, input.source);
          const knownGone = goneTrackIdSet(existing);
          set((state) => ({
            playlists: state.playlists.map((p) => {
              if (p.id !== existing.id) {
                return p;
              }
              const { description: _old, coverUrl: _cover, customCover: _custom, syncCoverUrl: _sync, goneTrackIds: _gone, ...rest } = p;
              return {
                ...rest,
                name,
                ...(description ? { description } : {}),
                trackIds: merged.trackIds,
                ...(merged.goneTrackIds.length > 0 ? { goneTrackIds: merged.goneTrackIds } : {}),
                origin,
                // Ein eigenes Cover bleibt; sonst gilt das Cover des Dienstes.
                ...applySyncedCover(p, input.coverUrl),
              };
            }),
          }));
          return {
            status: 'updated',
            playlistId: existing.id,
            newlyGone: merged.goneTrackIds.filter((id) => !knownGone.has(id)).length,
          };
        }
        const playlist: CodaPlaylist = {
          id: createId('pl'),
          name,
          ...(description ? { description } : {}),
          trackIds: [...new Set(input.trackIds)],
          createdAt: syncedAt,
          origin,
          ...applySyncedCover({}, input.coverUrl),
        };
        set((state) => ({ playlists: [...state.playlists, playlist] }));
        return { status: 'created', playlistId: playlist.id, newlyGone: 0 };
      },

      markMissingPlaylists: (source, presentExternalIds, at) => {
        const present = new Set(presentExternalIds);
        const missing = new Set(
          get()
            .playlists.filter((p) => p.origin?.source === source && !p.origin.missingSince && !present.has(p.origin.externalId))
            .map((p) => p.id),
        );
        if (missing.size > 0) {
          set((state) => ({
            playlists: state.playlists.map((p) =>
              p.origin && missing.has(p.id) ? { ...p, origin: { ...p.origin, missingSince: at } } : p,
            ),
          }));
        }
        return missing.size;
      },

    }),
    {
      name: STORE_KEY,
      version: STORE_VERSION,
      migrate: migratePersistedState,
      // Asynchron (IndexedDB): bis zur Hydration wird nichts geschrieben, siehe persistStorage.ts.
      storage: persistStorage,
      onRehydrateStorage: () => (_state, error) => {
        if (error) {
          // Der Bestand ist nicht lesbar: Schreibsperre bleibt zu, damit nichts überschrieben wird.
          persistStorage.lock();
          patchPersistStatus({ loadError: error instanceof Error ? error.message : String(error) });
        }
      },
      // Beim Laden: Stände vom lokalen Rechner (`homeAlbumIds`) und der Basis (`artistEdits.bio`) werden
      // zusammengeführt und beschädigte Einträge der Künstlerinfo bereinigt, siehe `reconcilePersisted`.
      merge: (persisted, current) => {
        if (!persisted) {
          return current;
        }
        // Das alte Feld `homeAlbumIds` wird gelesen, aber nicht in den Zustand übernommen.
        const { homeAlbumIds: _legacySelection, ...rest } = persisted as Partial<CodaStore> & { homeAlbumIds?: unknown };
        return { ...current, ...rest, ...reconcilePersisted(persisted as Record<string, unknown>) };
      },
      // Flüchtiger UI-Zustand (Suche, Wiedergabe läuft) wird nicht persistiert.
      partialize: (state): PersistedCodaState => toPersistedState(state),
    },
  ),
);

// ---------------------------------------------------------------------------
// Selektoren (reine Funktionen)
// ---------------------------------------------------------------------------

export function filterTracks(
  tracks: CodaTrack[],
  searchQuery: string,
  sourceFilter: SourceFilter,
): CodaTrack[] {
  const query = normalizeSearchText(searchQuery);
  if (!query && sourceFilter === 'all') {
    // Nichts zu filtern: dasselbe Array zurückgeben, damit Ableitungen (Album-Gruppierung) gecacht bleiben.
    return tracks;
  }
  return tracks.filter((track) => {
    if (!matchesSourceFilter(track.sources, sourceFilter)) {
      return false;
    }
    if (!query) {
      return true;
    }
    return [track.title, track.artist, track.album].some((field) =>
      normalizeSearchText(field).includes(query),
    );
  });
}

/**
 * Liefert bei aktivem Filter bei jedem Aufruf ein neues Array. In Komponenten daher `useFilteredTracks()`
 * verwenden (oder `useShallow`), sonst rendert Zustand v5 in einer Endlosschleife.
 */
export const selectFilteredTracks = (state: CodaStoreState): CodaTrack[] =>
  filterTracks(state.tracks, state.searchQuery, state.sourceFilter);

export const selectTrackById = (state: CodaStoreState, trackId: string): CodaTrack | undefined =>
  state.tracks.find((t) => t.id === trackId);

export const selectPlaylistById = (
  state: CodaStoreState,
  playlistId: string,
): CodaPlaylist | undefined => state.playlists.find((p) => p.id === playlistId);

/** Tracks einer Playlist in Playlist-Reihenfolge; unbekannte IDs werden übersprungen. Neues Array, siehe Hinweis oben. */
export const selectPlaylistTracks = (state: CodaStoreState, playlistId: string): CodaTrack[] => {
  const playlist = selectPlaylistById(state, playlistId);
  if (!playlist) {
    return [];
  }
  const byId = new Map(state.tracks.map((t) => [t.id, t] as const));
  return playlist.trackIds.flatMap((id) => {
    const track = byId.get(id);
    return track ? [track] : [];
  });
};

export const useFilteredTracks = (): CodaTrack[] =>
  useCodaStore(useShallow(selectFilteredTracks));

export const usePlaylistTracks = (playlistId: string): CodaTrack[] =>
  useCodaStore(useShallow((state) => selectPlaylistTracks(state, playlistId)));
