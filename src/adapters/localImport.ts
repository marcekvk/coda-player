import { useCodaStore } from '../store/useCodaStore';
import { deleteLocalFile, saveLocalFile } from './localFileStore';
import { resolveLocalIsrc, storeLocalCover } from './localMetadata';
import { infoFromFileName, readLocalTags } from './localTags';
import type { LocalTrackInfo, TagReader } from './localTags';

export { parseFileName } from './localFileName';

export const AUDIO_ACCEPT = 'audio/*,.mp3,.flac,.m4a,.aac,.wav,.ogg,.opus';

const AUDIO_EXTENSIONS = /\.(mp3|flac|m4a|aac|wav|ogg|opus)$/i;
const METADATA_TIMEOUT_MS = 8000;

export interface ImportSummary {
  added: number;
  failed: string[];
  /** IDs der importierten (bzw. mit einem vorhandenen Titel zusammengeführten) Titel. */
  trackIds: string[];
}

/**
 * Angaben einer Platte der Plattensammlung für den Import ("Audiodateien hinzufügen"): Fehlt in den Tags einer Datei
 * das Album bzw. der Künstler, gelten diese Werte. Tags gewinnen immer (siehe `utils/recordAlbums.ts`).
 */
export interface ImportFallback {
  artist: string;
  album: string;
}

function isAudioFile(file: File): boolean {
  return file.type.startsWith('audio/') || AUDIO_EXTENSIONS.test(file.name);
}

/** Liest die Dauer über ein Audio-Element. Schlägt fehl, wenn der Browser die Datei nicht dekodiert. */
export function readDurationSec(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const finish = (fn: () => void) => {
      clearTimeout(timer);
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      fn();
    };
    const timer = setTimeout(() => finish(() => reject(new Error('Zeitüberschreitung'))), METADATA_TIMEOUT_MS);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const { duration } = audio; // vor dem Aufräumen lesen: load() setzt die Dauer zurück
      finish(() =>
        Number.isFinite(duration) && duration > 0
          ? resolve(Math.ceil(duration))
          : reject(new Error('Dauer unbekannt')),
      );
    };
    audio.onerror = () => finish(() => reject(new Error('Nicht lesbar')));
    audio.src = url;
  });
}

export interface ImportDeps {
  readTags: TagReader;
  readDurationSec: (file: File) => Promise<number>;
}

const defaultDeps: ImportDeps = { readTags: readLocalTags, readDurationSec };

/**
 * Importiert Audiodateien: Blob in IndexedDB, Tags (Titel, Künstler, Album, Nummer, Jahr, ISRC,
 * Cover) in den Store. Fehlende Tags fallen auf den Dateinamen zurück; unlesbare Tags verhindern
 * den Import nicht.
 */
export async function importLocalFiles(
  files: File[],
  deps: ImportDeps = defaultDeps,
  fallback?: ImportFallback,
): Promise<ImportSummary> {
  const summary: ImportSummary = { added: 0, failed: [], trackIds: [] };

  for (const file of files) {
    if (!isAudioFile(file)) {
      summary.failed.push(file.name);
      continue;
    }
    try {
      summary.trackIds.push(await importOne(file, deps, fallback));
      summary.added += 1;
    } catch {
      summary.failed.push(file.name);
    }
  }
  return summary;
}

async function importOne(file: File, deps: ImportDeps, fallback?: ImportFallback): Promise<string> {
  const info: LocalTrackInfo = await deps.readTags(file, file.name).catch(() => infoFromFileName(file.name));
  if (fallback) {
    // Platte als Rückfall: nur was die Tags nicht nennen (Album, Künstler); Tags gewinnen.
    if (!info.fromTags.album) {
      info.album = fallback.album;
    }
    if (!info.fromTags.artist) {
      info.artist = fallback.artist;
    }
  }
  // Die Dauer aus dem Audio-Element ist am genauesten; Tags/Container sind der Rückfall.
  const durationSec = await deps.readDurationSec(file).catch(() => info.durationSec);
  if (durationSec === undefined) {
    throw new Error('Dauer unbekannt');
  }

  const store = useCodaStore.getState();
  const resolution = resolveLocalIsrc(info.isrc, store.tracks);
  const input = {
    // Eine ISRC gilt nur, wenn sie unbelegt ist oder einem Titel ohne lokale Datei gehört
    // (Zusammenführung mit z. B. Spotify); sonst bleibt der Titel ohne ISRC eigenständig.
    isrc: resolution.kind === 'free' || resolution.kind === 'merge' ? resolution.isrc : '',
    title: info.title,
    artist: info.artist,
    album: info.album,
    albumArtist: info.albumArtist,
    trackNumber: info.trackNumber,
    discNumber: info.discNumber,
    year: info.year,
    durationSec,
    coverUrl: '',
    source: 'local' as const,
  };

  if (resolution.kind === 'merge') {
    // Der Zieltitel existiert schon (Spotify o. Ä.): Datei zuerst sichern, dann zusammenführen.
    // Ein Rückbau per removeTrack würde sonst den fremden Titel löschen.
    await saveLocalFile(resolution.target.id, file);
    const { trackId } = store.addTrackToCoda(input);
    await storeLocalCover(trackId, info.cover);
    return trackId;
  }

  const { trackId } = store.addTrackToCoda(input);
  try {
    await saveLocalFile(trackId, file);
  } catch (error) {
    useCodaStore.getState().removeTrack(trackId);
    await deleteLocalFile(trackId).catch(() => undefined);
    throw error;
  }
  await storeLocalCover(trackId, info.cover);
  return trackId;
}
