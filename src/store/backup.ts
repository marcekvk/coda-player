/**
 * Export und Import des gesamten persistierten Zustands als JSON-Datei. Der Store ist die einzige
 * Kopie der Bibliothek; die Datei ist das Sicherheitsnetz (und braucht weder IndexedDB noch localStorage:
 * sie liest den Zustand im Arbeitsspeicher).
 *
 * Enthalten sind auch die eigenen Künstlerinfos (`artistInfo`: gewählte Quelle, eigener Text).
 * Nicht enthalten: importierte Audiodateien und eingebettete Cover (liegen als Blobs in der
 * IndexedDB `coda-local-files`) sowie Anmeldedaten von Quellen und das Profil.
 */
import {
  STORE_VERSION,
  defaultPersistedState,
  reconcilePersisted,
  migratePersistedState,
  toPersistedState,
  useCodaStore,
} from './useCodaStore';
import type { PersistedCodaState } from './useCodaStore';

export const BACKUP_APP = 'coda-music';
export const BACKUP_FORMAT = 1;

export interface BackupFile {
  app: typeof BACKUP_APP;
  format: typeof BACKUP_FORMAT;
  /** ISO-8601-Zeitpunkt des Exports. */
  exportedAt: string;
  /** `STORE_VERSION`, mit der `state` geschrieben wurde. */
  storeVersion: number;
  state: PersistedCodaState;
}

export type BackupErrorCode = 'invalid-json' | 'not-a-backup' | 'unsupported-format' | 'too-new' | 'invalid-state';

export type ParsedBackup =
  | {
      ok: true;
      exportedAt: string;
      /** Auf die aktuelle Version gehobener und mit Standardwerten ergänzter Zustand. */
      state: PersistedCodaState;
    }
  | { ok: false; code: BackupErrorCode };

export function buildBackup(
  state: PersistedCodaState = toPersistedState(useCodaStore.getState()),
  now: Date = new Date(),
): BackupFile {
  return {
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    exportedAt: now.toISOString(),
    storeVersion: STORE_VERSION,
    state,
  };
}

export function serializeBackup(backup: BackupFile): string {
  return JSON.stringify(backup, null, 2);
}

/** Dateiname mit lokalem Datum, z. B. `coda-backup-2026-12-04.json`. */
export function backupFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `coda-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function validState(state: Record<string, unknown>): boolean {
  const { tracks, playlists, folders } = state;
  if (!Array.isArray(tracks) || !tracks.every((t) => isRecord(t) && typeof t.id === 'string')) {
    return false;
  }
  if (
    !Array.isArray(playlists) ||
    !playlists.every((p) => isRecord(p) && typeof p.id === 'string' && Array.isArray(p.trackIds))
  ) {
    return false;
  }
  if (folders !== undefined && !(Array.isArray(folders) && folders.every((f) => isRecord(f) && typeof f.id === 'string'))) {
    return false;
  }
  return true;
}

/** Prüft eine Sicherungsdatei und hebt den Inhalt mit den Store-Migrationen auf die aktuelle Version. */
export function parseBackup(text: string): ParsedBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: 'invalid-json' };
  }
  if (!isRecord(parsed) || parsed.app !== BACKUP_APP) {
    return { ok: false, code: 'not-a-backup' };
  }
  if (parsed.format !== BACKUP_FORMAT) {
    return { ok: false, code: 'unsupported-format' };
  }
  const version = parsed.storeVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, code: 'invalid-state' };
  }
  if (version > STORE_VERSION) {
    return { ok: false, code: 'too-new' };
  }
  if (!isRecord(parsed.state) || !validState(parsed.state)) {
    return { ok: false, code: 'invalid-state' };
  }
  const migrated = migratePersistedState(parsed.state, version);
  const exportedAt = typeof parsed.exportedAt === 'string' ? parsed.exportedAt : '';
  // Fehlende oder von der Migration auf `undefined` gesetzte Felder erhalten Standardwerte.
  const defined = Object.fromEntries(Object.entries(migrated).filter(([, value]) => value !== undefined));
  // Zusammenführung der Entwicklungslinien (siehe `reconcilePersisted`): "Meine Auswahl" (`homeAlbumIds`) geht
  // ins Regal (`shelfAlbumKeys`), der eigene Text der Basis (`artistEdits.bio`) in die Künstlerinfo; kaputte
  // Einträge der Künstlerinfo (unbekannte Quelle, zu langer oder fehlender Text) werden bereinigt bzw. verworfen.
  const { homeAlbumIds: _legacySelection, ...current } = defined;
  return {
    ok: true,
    exportedAt,
    state: {
      ...defaultPersistedState(),
      ...current,
      ...reconcilePersisted(defined),
    } as PersistedCodaState,
  };
}

/**
 * Ersetzt Bibliothek, Playlists, Ordner, Warteschlange und Einstellungen durch den Inhalt der Sicherung.
 * Die Wiedergabe wird angehalten. Der Store persistiert die Änderung sofort (inhaltliche Änderung).
 */
export function applyBackup(state: PersistedCodaState): void {
  useCodaStore.setState({
    ...state,
    isPlaying: false,
    playbackError: null,
    history: [],
    searchQuery: '',
  });
}
