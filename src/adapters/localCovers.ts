import { isTauri } from '../platform/isTauri';
import { coverFileUrl } from '../localSources/tauriLocal';
import { loadLocalCover, saveLocalCover } from './localFileStore';

/**
 * Lokale Cover liegen als Blob in IndexedDB (siehe `localFileStore`). Im Store steht nur ein kurzer
 * Verweis `coda-cover:<trackId>#<version>` in `CodaTrack.coverUrl`: Object-URLs überleben keinen
 * Neustart, und ein Data-URL würde jeden Persist-Schreibvorgang des Stores aufblähen. Die Version
 * ändert sich bei jedem neuen Cover und räumt so den Cache der Object-URLs.
 */
export const LOCAL_COVER_PREFIX = 'coda-cover:';

export function makeLocalCoverRef(trackId: string, version: string = Date.now().toString(36)): string {
  return `${LOCAL_COVER_PREFIX}${trackId}#${version}`;
}

/** Speichert ein vom Nutzer gewähltes Cover in IndexedDB und gibt den neuen Verweis für `coverUrl` zurück. */
export async function saveCoverForTrack(trackId: string, cover: Blob): Promise<string> {
  await saveLocalCover(trackId, cover);
  return makeLocalCoverRef(trackId);
}

export function isLocalCoverRef(value: string): boolean {
  return value.startsWith(LOCAL_COVER_PREFIX);
}

/** Track-ID aus einem Cover-Verweis; `null`, wenn `value` keiner ist. */
export function parseLocalCoverRef(value: string): string | null {
  if (!isLocalCoverRef(value)) {
    return null;
  }
  const id = value.slice(LOCAL_COVER_PREFIX.length).split('#')[0];
  return id || null;
}

const objectUrls = new Map<string, string>();
/** Laufende Auflösungen je Verweis: viele Zeilen mit demselben Cover lesen IndexedDB nur einmal. */
const inflight = new Map<string, Promise<string | null>>();

/** Bereits aufgelöste Object-URL, ohne IndexedDB und synchron (z. B. für den ersten Render). */
export function getCachedLocalCoverUrl(ref: string): string | null {
  return objectUrls.get(ref) ?? null;
}

/**
 * Object-URL für einen Cover-Verweis (pro Verweis einmal erzeugt und für die Sitzung gehalten;
 * Cover sind klein). `null`, wenn kein Blob gespeichert ist.
 */
export function resolveLocalCoverUrl(ref: string): Promise<string | null> {
  const cached = objectUrls.get(ref);
  if (cached) {
    return Promise.resolve(cached);
  }
  const pending = inflight.get(ref);
  if (pending) {
    return pending;
  }
  const trackId = parseLocalCoverRef(ref);
  if (!trackId) {
    return Promise.resolve(null);
  }
  const request = loadLocalCover(trackId)
    .catch(() => null)
    .then((blob) => {
      if (!blob) {
        return null;
      }
      const url = URL.createObjectURL(blob);
      objectUrls.set(ref, url);
      return url;
    })
    .finally(() => {
      inflight.delete(ref);
    });
  inflight.set(ref, request);
  return request;
}

/**
 * Cover von Titeln aus Ordner-Quellen: `coda-file-cover:<dateiname>` verweist auf eine Datei im
 * Cover-Cache der App (kein IndexedDB-Eintrag; ein Cover pro Inhalt, siehe src-tauri/src/local/covers.rs).
 */
export const LOCAL_FILE_COVER_PREFIX = 'coda-file-cover:';

export function makeLocalFileCoverRef(fileName: string): string {
  return `${LOCAL_FILE_COVER_PREFIX}${fileName}`;
}

export function isLocalFileCoverRef(value: string): boolean {
  return value.startsWith(LOCAL_FILE_COVER_PREFIX);
}

/** Anzeige-URL eines Cache-Covers; leer im Browser (dort gibt es keinen Cache) bzw. bei ungültigem Verweis. */
export function resolveLocalFileCoverUrl(ref: string): string {
  const name = ref.slice(LOCAL_FILE_COVER_PREFIX.length);
  if (!isTauri() || name === '' || /[\\/]/.test(name)) {
    return '';
  }
  return coverFileUrl(name);
}
