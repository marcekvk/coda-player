import { applyMetadataPatch, missingAlbumFields, useCodaStore } from '../store/useCodaStore';
import type { TrackMetadataPatch } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';
import { isLocalCoverRef, makeLocalCoverRef } from './localCovers';
import {
  deleteLocalFile,
  loadLocalCover,
  loadLocalFile,
  saveLocalCover,
  saveLocalFile,
} from './localFileStore';
import { readLocalTags } from './localTags';
import type { LocalCover, TagReader } from './localTags';

export type IsrcResolution =
  | { kind: 'none' }
  /** ISRC ist unbelegt und kann gesetzt werden. */
  | { kind: 'free'; isrc: string }
  /** ISRC gehört einem Titel ohne lokale Quelle (z. B. Spotify): lokale Datei dort anhängen. */
  | { kind: 'merge'; isrc: string; target: CodaTrack }
  /** ISRC gehört schon einem anderen lokalen Titel: nicht setzen, die Titel bleiben getrennt. */
  | { kind: 'conflict'; isrc: string };

/**
 * Entscheidet, was mit einer ISRC aus den Tags geschieht. Nur Titel ohne lokale Quelle werden
 * zusammengeführt; zwei lokale Dateien mit gleicher ISRC (z. B. Album und Best-of) bleiben getrennt,
 * damit keine Datei ersetzt wird.
 */
export function resolveLocalIsrc(isrc: string, tracks: CodaTrack[], selfId?: string): IsrcResolution {
  if (!isrc) {
    return { kind: 'none' };
  }
  const owner = tracks.find((t) => t.isrc === isrc && t.id !== selfId);
  if (!owner) {
    return { kind: 'free', isrc };
  }
  return owner.sources.includes('local')
    ? { kind: 'conflict', isrc }
    : { kind: 'merge', isrc, target: owner };
}

/**
 * Speichert das eingebettete Cover in IndexedDB und verweist im Titel darauf. Ein fremdes Cover
 * (z. B. Spotify-URL) bleibt unangetastet. Gibt `true` zurück, wenn der Titel ein neues Cover bekam.
 */
export async function storeLocalCover(trackId: string, cover: LocalCover | null): Promise<boolean> {
  const track = useCodaStore.getState().tracks.find((t) => t.id === trackId);
  if (!cover || !track || (track.coverUrl !== '' && !isLocalCoverRef(track.coverUrl))) {
    return false;
  }
  try {
    if (isLocalCoverRef(track.coverUrl)) {
      // Gleiches Bild (Größe und Typ) nicht erneut schreiben; spart den Verweiswechsel.
      const stored = await loadLocalCover(trackId);
      if (stored && stored.size === cover.data.byteLength && stored.type === cover.mimeType) {
        return false;
      }
    }
    await saveLocalCover(trackId, new Blob([cover.data], { type: cover.mimeType }));
    return useCodaStore
      .getState()
      .updateTrackMetadata(trackId, { coverUrl: makeLocalCoverRef(trackId) });
  } catch {
    return false; // Cover ist optional; der Titel bleibt nutzbar
  }
}

export interface RereadSummary {
  /** Anzahl der geprüften lokalen Titel. */
  total: number;
  updated: number;
  unchanged: number;
  /** Titel, deren Datei in diesem Browser nicht mehr in IndexedDB liegt. */
  missingFile: number;
  /** Lokale Titel, die in einen bestehenden Titel mit gleicher ISRC (z. B. Spotify) übergingen. */
  merged: number;
  /** Titel, deren Tags nicht gelesen werden konnten. */
  failed: string[];
}

export interface RereadOptions {
  /** Nur diese Titel prüfen; Standard: alle lokalen Titel. */
  trackIds?: string[];
  readTags?: TagReader;
  onProgress?: (done: number, total: number) => void;
}

const fileNameOf = (blob: Blob): string => (blob as Partial<File>).name ?? '';

/**
 * Liest die Tags aus den in IndexedDB gespeicherten Dateien neu und aktualisiert die Titel. Die
 * Titel-ID bleibt, damit Playlists und Warteschlange gültig bleiben.
 *
 * - Nur lokale Titel: vorhandene Tag-Werte überschreiben Titel, Künstler, Album usw.; fehlt ein Tag,
 *   bleibt der bisherige Wert.
 * - Titel mit weiterer Quelle (z. B. Spotify): nur leere Felder werden ergänzt, die Quelldaten gelten.
 * - ISRC: nur ein Titel ohne ISRC bekommt die aus den Tags (siehe `resolveLocalIsrc`). Gehört sie
 *   einem Titel ohne lokale Quelle, wird die Datei dort angehängt (`addTrackToCoda`-Zusammenführung)
 *   und der lokale Titel samt Playlist-/Warteschlangen-Verweisen darin aufgelöst. Der gerade
 *   laufende Titel wird nicht zusammengeführt, damit die Wiedergabe nicht die Quelle wechselt.
 */
export async function rereadLocalMetadata({
  trackIds,
  readTags = readLocalTags,
  onProgress,
}: RereadOptions = {}): Promise<RereadSummary> {
  const store = useCodaStore;
  const wanted = trackIds ? new Set(trackIds) : null;
  const targets = store
    .getState()
    // Titel aus Ordner-Quellen (`localPath`) liegen nicht in IndexedDB; ihre Tags liest der Ordner-Scan neu.
    .tracks.filter((t) => t.sources.includes('local') && !t.localPath && (!wanted || wanted.has(t.id)))
    .map((t) => t.id);
  const summary: RereadSummary = {
    total: targets.length,
    updated: 0,
    unchanged: 0,
    missingFile: 0,
    merged: 0,
    failed: [],
  };

  let done = 0;
  for (const id of targets) {
    const track = store.getState().tracks.find((t) => t.id === id);
    if (track) {
      const outcome = await rereadTrack(track, readTags);
      if (outcome === 'missing') {
        summary.missingFile += 1;
      } else if (outcome === 'failed') {
        summary.failed.push(track.title);
      } else {
        summary[outcome === 'unchanged' ? 'unchanged' : 'updated'] += 1;
        if (outcome === 'merged') {
          summary.merged += 1;
        }
      }
    }
    done += 1;
    onProgress?.(done, targets.length);
  }
  return summary;
}

type RereadOutcome = 'missing' | 'failed' | 'unchanged' | 'updated' | 'merged';

async function rereadTrack(track: CodaTrack, readTags: TagReader): Promise<RereadOutcome> {
  const blob = await loadLocalFile(track.id).catch(() => null);
  if (!blob) {
    return 'missing';
  }
  let info;
  try {
    info = await readTags(blob, fileNameOf(blob));
  } catch {
    return 'failed';
  }

  const store = useCodaStore;
  const localOnly = track.sources.every((s) => s === 'local');
  const patch: TrackMetadataPatch = {};
  if (localOnly) {
    if (info.fromTags.title) patch.title = info.title;
    if (info.fromTags.artist) patch.artist = info.artist;
    if (info.album) patch.album = info.album;
    if (info.albumArtist) patch.albumArtist = info.albumArtist;
    if (info.trackNumber !== undefined) patch.trackNumber = info.trackNumber;
    if (info.discNumber !== undefined) patch.discNumber = info.discNumber;
    if (info.year !== undefined) patch.year = info.year;
  } else {
    Object.assign(patch, missingAlbumFields(track, info));
  }
  if (track.durationSec === 0 && info.durationSec !== undefined) {
    patch.durationSec = info.durationSec;
  }
  // Vom Nutzer in Coda bearbeitete Felder gelten weiter; die Tags der Datei überschreiben sie nicht.
  const edited = track.editedFields ?? [];
  for (const key of edited) {
    delete patch[key as keyof TrackMetadataPatch];
  }

  let mergeTarget: CodaTrack | null = null;
  if (track.isrc === '') {
    const resolution = resolveLocalIsrc(info.isrc, store.getState().tracks, track.id);
    if (resolution.kind === 'free') {
      patch.isrc = resolution.isrc;
    } else if (
      resolution.kind === 'merge' &&
      localOnly &&
      store.getState().currentTrack?.id !== track.id
    ) {
      mergeTarget = resolution.target;
    }
  }

  if (mergeTarget) {
    return (await mergeIntoTarget(track, mergeTarget, blob, patch, info)) ? 'merged' : 'failed';
  }

  const changed = store.getState().updateTrackMetadata(track.id, patch);
  const coverChanged = edited.includes('coverUrl') ? false : await storeLocalCover(track.id, info.cover);
  return changed || coverChanged ? 'updated' : 'unchanged';
}

/** Hängt die Datei an den Zieltitel (gleiche ISRC) und löst den lokalen Titel darin auf. */
async function mergeIntoTarget(
  track: CodaTrack,
  target: CodaTrack,
  blob: Blob,
  patch: TrackMetadataPatch,
  info: Awaited<ReturnType<TagReader>>,
): Promise<boolean> {
  const store = useCodaStore.getState();
  try {
    await saveLocalFile(target.id, blob); // zuerst: schlägt es fehl, bleibt alles unverändert
  } catch {
    return false;
  }
  const merged = applyMetadataPatch(track, patch) ?? track;
  const { trackId } = store.addTrackToCoda({
    isrc: info.isrc,
    title: merged.title,
    artist: merged.artist,
    album: merged.album,
    albumArtist: merged.albumArtist,
    trackNumber: merged.trackNumber,
    discNumber: merged.discNumber,
    year: merged.year,
    durationSec: merged.durationSec,
    coverUrl: '',
    source: 'local',
  });
  store.mergeTrackInto(track.id, trackId);
  await deleteLocalFile(track.id).catch(() => undefined);
  await storeLocalCover(trackId, info.cover);
  return true;
}
