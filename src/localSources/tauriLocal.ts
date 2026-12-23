/**
 * Brücke zu den Rust-Befehlen der Ordner-Quellen (src-tauri/src/local). Nur in der Tauri-App
 * verfügbar; `@tauri-apps/api` wird erst beim ersten Aufruf nachgeladen (Browser-Build und Tests
 * bleiben unberührt, siehe `platform/isTauri.ts`).
 */

/** Muss mit `MEDIA_SCHEME` in src-tauri/src/local/mod.rs übereinstimmen. */
export const MEDIA_PROTOCOL = 'coda-media';

/** Titel-Daten, wie sie der Scan liefert (Rust: `ScannedTrack`, camelCase). */
export interface ScannedTrack {
  path: string;
  size: number;
  mtimeMs: number;
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  trackNumber?: number;
  discNumber?: number;
  year?: number;
  isrc?: string;
  durationSec: number;
  /** Dateiname im Cover-Cache der App. */
  cover?: string;
}

export interface KnownFile {
  path: string;
  size: number;
  mtimeMs: number;
  missing: boolean;
}

export interface ScanCounts {
  scanned: number;
  found: number;
  unchanged: number;
  ignored: number;
  errors: number;
}

export type ScanEvent =
  | ({ type: 'progress' } & ScanCounts)
  | { type: 'batch'; tracks: ScannedTrack[] };

export interface ScanSummary extends ScanCounts {
  cancelled: boolean;
  missing: string[];
  restored: string[];
  errorPaths: string[];
  durationMs: number;
}

export type FileStatus = 'ok' | 'missing' | 'denied';

export interface PickedFolder {
  path: string;
  name: string;
}

/** Schnittstelle zu Rust; in Tests durch eine Attrappe ersetzbar. */
/** Ergebnis je Datei beim Import (Rust: `ImportItem`). */
export interface ImportItem {
  sourcePath: string;
  /** Pfad nach dem Verbinden/Kopieren/Verschieben. */
  path?: string;
  track?: ScannedTrack;
  error?: string;
}

export type ImportMode = 'link' | 'copy' | 'move';

export interface LocalBridge {
  /** Dateidialog für Audiodateien; `null`, wenn der Nutzer abbricht. */
  pickAudioFiles: (title: string) => Promise<string[] | null>;
  importFiles: (paths: string[], mode: ImportMode, library: string | null) => Promise<ImportItem[]>;
  /** Ordnerdialog; `null`, wenn der Nutzer abbricht. */
  pickFolder: (title: string) => Promise<PickedFolder | null>;
  forgetRoot: (path: string) => Promise<void>;
  listRoots: () => Promise<string[]>;
  fileStatus: (path: string) => Promise<FileStatus>;
  scan: (args: {
    scanId: string;
    root: string;
    known: KnownFile[];
    force: boolean;
    onEvent: (event: ScanEvent) => void;
  }) => Promise<ScanSummary>;
  cancelScan: (scanId: string) => Promise<void>;
}

/** Fehler eines Rust-Befehls: Rust liefert einen kurzen Code (`scan_busy`, `root_unavailable`, …). */
export class LocalBridgeError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = 'LocalBridgeError';
    this.code = code;
  }
}

function toBridgeError(error: unknown): LocalBridgeError {
  return new LocalBridgeError(typeof error === 'string' ? error : error instanceof Error ? error.message : 'internal');
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw toBridgeError(error);
  }
}

export const tauriLocalBridge: LocalBridge = {
  pickAudioFiles: (title) => call<string[] | null>('local_pick_audio_files', { title }),
  importFiles: (paths, mode, library) => call<ImportItem[]>('local_import_files', { paths, mode, library }),
  pickFolder: (title) => call<PickedFolder | null>('local_pick_folder', { title }),
  forgetRoot: (path) => call<void>('local_forget_root', { path }),
  listRoots: () => call<string[]>('local_list_roots'),
  fileStatus: (path) => call<FileStatus>('local_file_status', { path }),
  scan: async ({ scanId, root, known, force, onEvent }) => {
    const { Channel } = await import('@tauri-apps/api/core');
    const channel = new Channel<ScanEvent>();
    channel.onmessage = onEvent;
    return call<ScanSummary>('local_scan', { scanId, root, known, force, onEvent: channel });
  },
  cancelScan: (scanId) => call<void>('local_scan_cancel', { scanId }),
};

/**
 * URL für eine Datei über das Protokoll `coda-media` (Audio per Pfad, Cover als `c/<name>`).
 * Entspricht `convertFileSrc(path, 'coda-media')` aus `@tauri-apps/api/core`, ist aber synchron
 * und ohne Import nutzbar (Cover-Anzeige beim Rendern).
 */
export function mediaUrl(path: string): string {
  const internals = (window as unknown as { __TAURI_INTERNALS__?: { convertFileSrc?: (p: string, protocol: string) => string } })
    .__TAURI_INTERNALS__;
  if (typeof internals?.convertFileSrc === 'function') {
    return internals.convertFileSrc(path, MEDIA_PROTOCOL);
  }
  return `${MEDIA_PROTOCOL}://localhost/${encodeURIComponent(path)}`;
}

/** Audio-URL einer Datei in einer Ordner-Quelle. */
export function audioUrl(localPath: string): string {
  return mediaUrl(localPath);
}

/** Cover-URL zu einem Dateinamen aus dem Cover-Cache. */
export function coverFileUrl(name: string): string {
  return mediaUrl(`c/${name}`);
}
