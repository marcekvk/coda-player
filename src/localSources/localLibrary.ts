/**
 * Änderungen an Ordner-Quellen und ihren Titeln im Store. Jede Funktion schreibt mit genau einem
 * `setState`: ein Scan-Batch (500 Titel) ist ein Store-Schreibvorgang, nicht 500. Der Store selbst
 * bleibt unverändert; die Persistenz (gedrosselt, IndexedDB) übernimmt `persistStorage`.
 *
 * Regeln:
 * - Dedupe nur über `localPath`: derselbe Pfad wird nie doppelt angelegt. Gleiche Tags an
 *   verschiedenen Pfaden sind eigene Titel; zusammengeführt wird nur über die ISRC, und nur mit
 *   einem Titel ohne lokale Quelle (z. B. Spotify), wie beim Dateiimport (`resolveLocalIsrc`).
 * - Fehlende Dateien bleiben als Titel erhalten (`missing`); nichts wird still gelöscht.
 * - Vom Nutzer bearbeitete Felder (`editedFields`) überstehen jeden Scan.
 */
import { isLocalCoverRef, isLocalFileCoverRef, makeLocalFileCoverRef } from '../adapters/localCovers';
import { parseFileName } from '../adapters/localFileName';
import { createId, missingAlbumFields, useCodaStore } from '../store/useCodaStore';
import type { CodaTrack, LocalSource } from '../types/music';
import type { KnownFile, ScannedTrack } from './tauriLocal';

// ---------------------------------------------------------------------------
// Pfade
// ---------------------------------------------------------------------------

/** Ohne abschließende Schrägstriche (außer der Wurzel "/"). */
export function normalizeFolderPath(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  return trimmed === '' ? path.slice(0, 1) : trimmed;
}

/** Liegt `child` im Ordner `parent` (oder ist gleich)? Vergleich pro Pfadteil, "Musik2" liegt nicht in "Musik". */
export function isInsidePath(child: string, parent: string): boolean {
  const c = normalizeFolderPath(child);
  const p = normalizeFolderPath(parent);
  return c === p || c.startsWith(p.endsWith('/') ? p : `${p}/`);
}

const baseName = (path: string): string => path.split(/[\\/]/).pop() ?? path;

// ---------------------------------------------------------------------------
// Quellen
// ---------------------------------------------------------------------------

export type AddSourceResult =
  | { status: 'added'; source: LocalSource }
  /** Derselbe Ordner ist schon eine Quelle (z. B. erneute Freigabe nach Neuinstallation). */
  | { status: 'exists'; source: LocalSource }
  /** Der Ordner liegt in einer bestehenden Quelle. */
  | { status: 'inside'; other: LocalSource }
  /** Der Ordner enthält eine bestehende Quelle. */
  | { status: 'contains'; other: LocalSource };

/**
 * Legt eine Ordner-Quelle an. Verschachtelte Quellen werden abgelehnt: dieselbe Datei gehörte sonst
 * zwei Quellen, und das Entfernen der einen risse Titel der anderen mit.
 */
export function addLocalSource(input: { path: string; name?: string }, now: Date = new Date()): AddSourceResult {
  const path = normalizeFolderPath(input.path);
  const { localSources } = useCodaStore.getState();
  const same = localSources.find((s) => s.path === path);
  if (same) {
    return { status: 'exists', source: same };
  }
  const outer = localSources.find((s) => isInsidePath(path, s.path));
  if (outer) {
    return { status: 'inside', other: outer };
  }
  const inner = localSources.find((s) => isInsidePath(s.path, path));
  if (inner) {
    return { status: 'contains', other: inner };
  }
  const source: LocalSource = {
    id: createId('src'),
    path,
    name: input.name?.trim() || baseName(path) || path,
    addedAt: now.toISOString(),
    lastScanAt: null,
  };
  useCodaStore.setState((state) => ({ localSources: [...state.localSources, source] }));
  return { status: 'added', source };
}

export function touchLocalSourceScan(sourceId: string, at: Date = new Date()): void {
  useCodaStore.setState((state) => ({
    localSources: state.localSources.map((s) => (s.id === sourceId ? { ...s, lastScanAt: at.toISOString() } : s)),
  }));
}

export interface LocalSourceStats {
  total: number;
  missing: number;
}

export function localSourceStats(tracks: readonly CodaTrack[], sourceId: string): LocalSourceStats {
  let total = 0;
  let missing = 0;
  for (const track of tracks) {
    if (track.localSourceId === sourceId) {
      total += 1;
      if (track.missing) {
        missing += 1;
      }
    }
  }
  return { total, missing };
}

/** Bekannte Dateien einer Quelle für die Änderungserkennung des Scans. */
export function buildKnownFiles(sourceId: string, tracks: readonly CodaTrack[] = useCodaStore.getState().tracks): KnownFile[] {
  const known: KnownFile[] = [];
  for (const track of tracks) {
    if (track.localSourceId === sourceId && track.localPath) {
      known.push({
        path: track.localPath,
        size: track.fileSize ?? -1,
        mtimeMs: track.fileMtimeMs ?? -1,
        missing: track.missing === true,
      });
    }
  }
  return known;
}

function withoutLocalFile(track: CodaTrack): CodaTrack {
  const {
    localPath: _path,
    localSourceId: _source,
    fileSize: _size,
    fileMtimeMs: _mtime,
    missing: _missing,
    ...rest
  } = track;
  const sources = rest.sources.filter((s) => s !== 'local');
  return {
    ...rest,
    sources,
    activeSource: rest.activeSource === 'local' ? (sources[0] ?? rest.activeSource) : rest.activeSource,
    coverUrl: isLocalFileCoverRef(rest.coverUrl) ? '' : rest.coverUrl,
  };
}

export interface RemoveSourceResult {
  /** Titel, die aus der Kollektion verschwunden sind (nur lokale Titel dieser Quelle). */
  removed: number;
  /** Titel mit weiterer Quelle (z. B. Spotify), die nur ihre lokale Datei verloren haben. */
  detached: number;
}

/**
 * Entfernt die Quelle und ihre Titel aus der Kollektion (samt Verweisen in Playlists, Warteschlange und
 * Verlauf). Dateien auf der Festplatte bleiben unangetastet. Titel, die zusätzlich einer anderen Quelle
 * gehören, bleiben bestehen und verlieren nur den Dateiverweis. `null`: unbekannte Quelle.
 */
export function removeLocalSource(sourceId: string): RemoveSourceResult | null {
  let result: RemoveSourceResult | null = null;
  useCodaStore.setState((state) => {
    if (!state.localSources.some((s) => s.id === sourceId)) {
      return state; // unveränderter Zustand: kein Schreibvorgang, keine Benachrichtigung
    }
    const doomed = new Set<string>();
    const detached = new Map<string, CodaTrack>();
    for (const track of state.tracks) {
      if (track.localSourceId !== sourceId) {
        continue;
      }
      if (track.sources.every((s) => s === 'local')) {
        doomed.add(track.id);
      } else {
        detached.set(track.id, withoutLocalFile(track));
      }
    }
    result = { removed: doomed.size, detached: detached.size };
    const keep = (id: string) => !doomed.has(id);
    const current = state.currentTrack;
    const currentGone = current !== null && doomed.has(current.id);
    return {
      localSources: state.localSources.filter((s) => s.id !== sourceId),
      tracks: state.tracks.filter((t) => keep(t.id)).map((t) => detached.get(t.id) ?? t),
      queue: state.queue.filter(keep),
      contextIds: state.contextIds.filter(keep),
      history: state.history.filter(keep),
      anchorId: state.anchorId !== null && doomed.has(state.anchorId) ? null : state.anchorId,
      playlists: state.playlists.map((p) =>
        p.trackIds.some((id) => doomed.has(id)) ? { ...p, trackIds: p.trackIds.filter(keep) } : p,
      ),
      currentTrack: currentGone ? null : current ? (detached.get(current.id) ?? current) : current,
      ...(currentGone ? { isPlaying: false, progressSec: 0 } : {}),
    };
  });
  return result;
}

// ---------------------------------------------------------------------------
// Scan-Ergebnisse
// ---------------------------------------------------------------------------

export interface BatchResult {
  added: number;
  updated: number;
  /** Neue Dateien, die in einen bestehenden Titel ohne lokale Quelle (gleiche ISRC) übergingen. */
  merged: number;
}

const positive = (n: number | undefined): number | undefined =>
  typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : undefined;

function coverRef(scanned: ScannedTrack): string {
  return scanned.cover ? makeLocalFileCoverRef(scanned.cover) : '';
}

function fileFields(scanned: ScannedTrack, sourceId: string | undefined) {
  return {
    localPath: scanned.path,
    localSourceId: sourceId,
    fileSize: scanned.size,
    fileMtimeMs: scanned.mtimeMs,
  };
}

function newTrack(scanned: ScannedTrack, sourceId: string | undefined, isrc: string, now: string): CodaTrack {
  const fallback = parseFileName(baseName(scanned.path));
  const albumArtist = scanned.albumArtist?.trim();
  const trackNumber = positive(scanned.trackNumber);
  const discNumber = positive(scanned.discNumber);
  const year = positive(scanned.year);
  return {
    id: createId('trk'),
    isrc,
    title: scanned.title?.trim() || fallback.title,
    artist: scanned.artist?.trim() || albumArtist || fallback.artist,
    album: scanned.album?.trim() ?? '',
    ...(albumArtist ? { albumArtist } : {}),
    ...(trackNumber !== undefined ? { trackNumber } : {}),
    ...(discNumber !== undefined ? { discNumber } : {}),
    ...(year !== undefined ? { year } : {}),
    durationSec: Math.max(0, scanned.durationSec),
    coverUrl: coverRef(scanned),
    sources: ['local'],
    activeSource: 'local',
    addedAt: now,
    ...fileFields(scanned, sourceId),
  };
}

/** Aktualisiert einen bekannten Titel nach einer Dateiänderung; bearbeitete Felder bleiben unangetastet. */
function updatedTrack(existing: CodaTrack, scanned: ScannedTrack, sourceId: string | undefined): CodaTrack {
  const edited = new Set<string>(existing.editedFields ?? []);
  const next: CodaTrack = { ...existing, ...fileFields(scanned, existing.localSourceId ?? sourceId) };
  delete next.missing;

  const localOnly = existing.sources.every((s) => s === 'local');
  if (localOnly) {
    // Wie "Metadaten neu lesen": vorhandene Tag-Werte überschreiben, fehlende Tags lassen den Wert stehen.
    const set = <K extends 'title' | 'artist' | 'album' | 'albumArtist'>(key: K, value: string | undefined) => {
      const text = value?.trim();
      if (text && !edited.has(key)) {
        next[key] = text;
      }
    };
    set('title', scanned.title);
    set('artist', scanned.artist ?? scanned.albumArtist);
    set('album', scanned.album);
    set('albumArtist', scanned.albumArtist);
    const numeric = <K extends 'trackNumber' | 'discNumber' | 'year'>(key: K, value: number | undefined) => {
      const n = positive(value);
      if (n !== undefined && !edited.has(key)) {
        next[key] = n;
      }
    };
    numeric('trackNumber', scanned.trackNumber);
    numeric('discNumber', scanned.discNumber);
    numeric('year', scanned.year);
    if (scanned.durationSec > 0) {
      next.durationSec = scanned.durationSec;
    }
  } else {
    // Mit weiterer Quelle (z. B. Spotify) gelten deren Daten; die Datei ergänzt nur Leeres.
    Object.assign(next, missingAlbumFields(existing, { ...scanned, album: scanned.album ?? '' }));
    if (next.durationSec === 0 && scanned.durationSec > 0) {
      next.durationSec = scanned.durationSec;
    }
  }

  const cover = coverRef(scanned);
  const replaceable = existing.coverUrl === '' || isLocalFileCoverRef(existing.coverUrl) || isLocalCoverRef(existing.coverUrl);
  if (cover && !edited.has('coverUrl') && (existing.coverUrl === '' || (localOnly && replaceable))) {
    next.coverUrl = cover;
  }
  return next;
}

/** Reine Variante von `applyScanBatch`: gibt die neue Titelliste zurück, ohne den Store anzufassen. */
export function applyBatchToTracks(
  tracks: readonly CodaTrack[],
  sourceId: string | undefined,
  batch: readonly ScannedTrack[],
  now: string,
): { tracks: CodaTrack[]; changed: Map<string, CodaTrack> } & BatchResult {
  const next = tracks.slice();
  const changed = new Map<string, CodaTrack>();
  const result: BatchResult = { added: 0, updated: 0, merged: 0 };

  const byPath = new Map<string, number>();
  const isrcOwner = new Map<string, number>();
  const needsIsrc = batch.some((s) => s.isrc);
  for (let i = 0; i < next.length; i += 1) {
    const track = next[i];
    if (track.localPath) {
      byPath.set(track.localPath, i);
    }
    if (needsIsrc && track.isrc) {
      isrcOwner.set(track.isrc, i);
    }
  }

  const put = (index: number, track: CodaTrack) => {
    next[index] = track;
    changed.set(track.id, track);
  };

  for (const scanned of batch) {
    const existingIndex = byPath.get(scanned.path);
    if (existingIndex !== undefined) {
      const existing = next[existingIndex];
      const updated = updatedTrack(existing, scanned, sourceId);
      if (existing.isrc === '' && scanned.isrc && !isrcOwner.has(scanned.isrc)) {
        updated.isrc = scanned.isrc;
        isrcOwner.set(scanned.isrc, existingIndex);
      }
      put(existingIndex, updated);
      result.updated += 1;
      continue;
    }

    let isrc = '';
    if (scanned.isrc) {
      const ownerIndex = isrcOwner.get(scanned.isrc);
      if (ownerIndex === undefined) {
        isrc = scanned.isrc;
      } else if (!next[ownerIndex].sources.includes('local')) {
        // Gleiche ISRC wie ein Titel ohne lokale Quelle (z. B. Spotify): Datei dort anhängen.
        const owner = next[ownerIndex];
        const input = { ...scanned, album: scanned.album ?? '' };
        const merged: CodaTrack = {
          ...owner,
          ...missingAlbumFields(owner, input),
          sources: [...owner.sources, 'local'],
          coverUrl: owner.coverUrl || coverRef(scanned),
          ...fileFields(scanned, sourceId),
        };
        put(ownerIndex, merged);
        byPath.set(scanned.path, ownerIndex);
        result.merged += 1;
        continue;
      }
      // Sonst gehört die ISRC schon einem anderen lokalen Titel: der neue bleibt ohne ISRC eigenständig.
    }
    const track = newTrack(scanned, sourceId, isrc, now);
    next.push(track);
    changed.set(track.id, track);
    const index = next.length - 1;
    byPath.set(scanned.path, index);
    if (isrc) {
      isrcOwner.set(isrc, index);
    }
    result.added += 1;
  }
  return { tracks: next, changed, ...result };
}

/** Übernimmt einen Batch des Scans in den Store (ein `setState`). */
export function applyScanBatch(
  sourceId: string | undefined,
  batch: readonly ScannedTrack[],
  now: string = new Date().toISOString(),
): BatchResult {
  let result: BatchResult = { added: 0, updated: 0, merged: 0 };
  if (batch.length === 0) {
    return result;
  }
  useCodaStore.setState((state) => {
    const applied = applyBatchToTracks(state.tracks, sourceId, batch, now);
    result = { added: applied.added, updated: applied.updated, merged: applied.merged };
    const current = state.currentTrack ? applied.changed.get(state.currentTrack.id) : undefined;
    return { tracks: applied.tracks, ...(current ? { currentTrack: current } : {}) };
  });
  return result;
}

function patchByPath(paths: readonly string[], patch: (track: CodaTrack) => CodaTrack | null): number {
  if (paths.length === 0) {
    return 0;
  }
  const wanted = new Set(paths);
  let count = 0;
  useCodaStore.setState((state) => {
    const changed = new Map<string, CodaTrack>();
    const tracks = state.tracks.map((track) => {
      if (!track.localPath || !wanted.has(track.localPath)) {
        return track;
      }
      const next = patch(track);
      if (!next) {
        return track;
      }
      changed.set(track.id, next);
      return next;
    });
    count = changed.size;
    if (count === 0) {
      return state; // nichts geändert: kein Schreibvorgang
    }
    const current = state.currentTrack ? changed.get(state.currentTrack.id) : undefined;
    return { tracks, ...(current ? { currentTrack: current } : {}) };
  });
  return count;
}

/** Markiert Titel als "Datei fehlt" (der Eintrag bleibt). Gibt die Zahl der neu markierten Titel zurück. */
export function markFilesMissing(paths: readonly string[]): number {
  return patchByPath(paths, (track) => (track.missing ? null : { ...track, missing: true }));
}

/** Nimmt die Markierung zurück, wenn die Datei wieder da ist. */
export function markFilesRestored(paths: readonly string[]): number {
  return patchByPath(paths, (track) => {
    if (!track.missing) {
      return null;
    }
    const { missing: _missing, ...rest } = track;
    return rest;
  });
}
