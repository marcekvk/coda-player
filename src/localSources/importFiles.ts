import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import type { ImportFallback } from '../adapters/localImport';
import { addLocalSource, applyScanBatch } from './localLibrary';
import { addFolderSource, getLocalBridge } from './scanService';
import type { PickFolderOutcome } from './scanService';
import type { ImportMode } from './tauriLocal';

export interface ImportReport {
  /** Neu hinzugefügte Titel (inklusive zusammengeführter). */
  added: number;
  /** Schon bekannte Titel, deren Angaben aktualisiert wurden. */
  updated: number;
  /** Dateinamen, die nicht importiert werden konnten. */
  failed: string[];
  /** Kopieren/Verschieben ohne festgelegten Musikordner. */
  noLibrary?: boolean;
  /** Pfade der Dateien, die als Titel in der Bibliothek stehen (Grundlage der Verknüpfung mit einer Platte). */
  paths?: string[];
}

const baseName = (path: string): string => path.split(/[\\/]/).pop() || path;

/** Dateidialog für Audiodateien (nur App); `null`, wenn abgebrochen. */
export function pickAudioFiles(title: string): Promise<string[] | null> {
  return getLocalBridge().pickAudioFiles(title);
}

/**
 * Importiert Audiodateien aus dem Dateidialog. `link` merkt sich nur den Ort der Datei; `copy` und
 * `move` legen sie im Musikordner ab (`<Künstler>/<Album>/`), der als Ordner-Quelle geführt wird, damit
 * Scans und das Prüfen beim Start sie erfassen.
 */
export async function importAudioFiles(
  paths: string[],
  mode: ImportMode,
  fallback?: ImportFallback,
): Promise<ImportReport> {
  const libraryPath = useProfileStore.getState().libraryPath;
  if (mode !== 'link' && libraryPath === '') {
    return { added: 0, updated: 0, failed: paths.map(baseName), noLibrary: true };
  }

  let sourceId: string | undefined;
  if (mode !== 'link') {
    const source = addLocalSource({ path: libraryPath });
    if (source.status !== 'added' && source.status !== 'exists') {
      return { added: 0, updated: 0, failed: paths.map(baseName) };
    }
    sourceId = source.source.id;
  }

  let items;
  try {
    items = await getLocalBridge().importFiles(paths, mode, mode === 'link' ? null : libraryPath);
  } catch {
    return { added: 0, updated: 0, failed: paths.map(baseName) };
  }
  // Platte als Rückfall: fehlt in den Tags das Album bzw. der Künstler, gelten die Angaben der Platte; Tags gewinnen.
  const batch = items.flatMap((item) =>
    item.track
      ? [
          fallback
            ? {
                ...item.track,
                ...(item.track.album ? {} : { album: fallback.album }),
                ...(item.track.artist || item.track.albumArtist ? {} : { artist: fallback.artist }),
              }
            : item.track,
        ]
      : [],
  );
  const result = applyScanBatch(sourceId, batch);
  return {
    added: result.added + result.merged,
    updated: result.updated,
    failed: items.filter((item) => item.error).map((item) => baseName(item.sourcePath)),
    paths: batch.map((track) => track.path),
  };
}

/** Musikordner wählen: der Ordner wird als Ordner-Quelle angelegt und als Musikordner gemerkt. */
export async function chooseLibraryFolder(dialogTitle: string): Promise<PickFolderOutcome> {
  const outcome = await addFolderSource(dialogTitle);
  if (outcome.status === 'added' || outcome.status === 'exists') {
    const source = useCodaStore.getState().localSources.find((s) => s.id === outcome.sourceId);
    if (source) {
      useProfileStore.getState().setLibraryPath(source.path);
    }
  }
  return outcome;
}
