/**
 * Cache der Künstlerinfos in einer EIGENEN IndexedDB (`coda-enrich`, Store `artists`), bewusst nicht im
 * Haupt-Store: kein Versionssprung der persistierten Daten und kein Einfluss auf Sicherung/Import.
 * Schlüssel = `<Quelle>:<normalisierter Künstlername>` (`wikipedia:`, `wikidata:`, `musicbrainz:`, `spotify:`),
 * damit ein Quellenwechsel nie das Ergebnis einer anderen Quelle zeigt (siehe `artistCacheKey`).
 * Treffer gelten 30 Tage, "nicht gefunden" 7 Tage.
 * Netzfehler werden NICHT zwischengespeichert. Ist IndexedDB nicht verfügbar, arbeitet die
 * Anreicherung ohne Cache weiter.
 */
import type { WikiLang } from './artistLookup';

export const ENRICH_DB_NAME = 'coda-enrich';
export const ENRICH_DB_VERSION = 1;
export const ENRICH_STORE_NAME = 'artists';

export const FOUND_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MISSING_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Künstler-Daten von Spotify (Künstler-Objekt der Web-API): Bild und Genres, keine Biografie. */
export interface SpotifyArtistInfo {
  id: string;
  name: string;
  /** Bild-URL (https); fehlt ohne Bild. */
  imageUrl?: string;
  genres: string[];
}

export interface ArtistInfo {
  /** MusicBrainz-ID; fehlt, wenn die Infos nur von einem Dienst (Spotify) stammen. */
  mbid?: string;
  /** Name laut MusicBrainz (bzw. Dienst). */
  name: string;
  /** MusicBrainz-Notiz zur Unterscheidung (`disambiguation`); fehlt, wenn es keine gibt. */
  disambiguation?: string;
  /** Wikidata-ID (`Q123`), wenn die Kette Wikidata erreicht hat. */
  wikidataId?: string;
  /** Wikidata-Kurzbeschreibung je Sprache (Feld `description`); fehlt ohne Beschreibung. */
  descriptions?: Partial<Record<WikiLang, string>>;
  /** Kurzbiografie; fehlt, wenn es keinen Wikipedia-Artikel gab. */
  summary?: { lang: WikiLang; title: string; extract: string; pageUrl: string };
  /** Commons-Dateiname des Bildes; fehlt ohne Bild. */
  imageFile?: string;
  /**
   * Nur im zusammengeführten Ergebnis (nie im Wikipedia-Cache-Eintrag): Spotify-Bild und -Genres, wenn
   * der Künstler von Spotify stammt und die Sitzung verbunden ist.
   */
  spotify?: SpotifyArtistInfo;
}

export type CachedArtist =
  | { status: 'found'; fetchedAt: number; info: ArtistInfo }
  | { status: 'missing'; fetchedAt: number };

export const ttlFor = (entry: Pick<CachedArtist, 'status'>): number =>
  entry.status === 'found' ? FOUND_TTL_MS : MISSING_TTL_MS;

/** Ist der Eintrag noch gültig? Ein Zeitstempel in der Zukunft (Uhr verstellt) gilt als ungültig. */
export function isFresh(entry: Pick<CachedArtist, 'status' | 'fetchedAt'>, now: number = Date.now()): boolean {
  const age = now - entry.fetchedAt;
  return Number.isFinite(age) && age >= 0 && age < ttlFor(entry);
}

/** Prüft die Form eines gelesenen Eintrags (Daten aus IndexedDB sind nicht vertrauenswürdig). */
export function parseCachedArtist(value: unknown): CachedArtist | null {
  const entry = value as Partial<CachedArtist> | null;
  if (!entry || typeof entry !== 'object' || typeof entry.fetchedAt !== 'number') {
    return null;
  }
  if (entry.status === 'missing') {
    return { status: 'missing', fetchedAt: entry.fetchedAt };
  }
  if (entry.status === 'found') {
    const info = (entry as { info?: Partial<ArtistInfo> }).info;
    if (info && typeof info.mbid === 'string' && typeof info.name === 'string') {
      return { status: 'found', fetchedAt: entry.fetchedAt, info: info as ArtistInfo };
    }
  }
  return null;
}

/** Cache-Eintrag der Spotify-Zuordnung (Künstler-ID, Bild, Genres) unter dem Schlüssel `spotify:<Name>`. */
export type CachedSpotifyArtist =
  | { status: 'found'; fetchedAt: number; artist: SpotifyArtistInfo }
  | { status: 'missing'; fetchedAt: number };

export function parseCachedSpotifyArtist(value: unknown): CachedSpotifyArtist | null {
  const entry = value as Partial<CachedSpotifyArtist> | null;
  if (!entry || typeof entry !== 'object' || typeof entry.fetchedAt !== 'number') {
    return null;
  }
  if (entry.status === 'missing') {
    return { status: 'missing', fetchedAt: entry.fetchedAt };
  }
  if (entry.status === 'found') {
    const artist = (entry as { artist?: Partial<SpotifyArtistInfo> }).artist;
    if (artist && typeof artist.id === 'string' && typeof artist.name === 'string' && Array.isArray(artist.genres)) {
      return {
        status: 'found',
        fetchedAt: entry.fetchedAt,
        artist: {
          id: artist.id,
          name: artist.name,
          genres: artist.genres.filter((genre): genre is string => typeof genre === 'string'),
          ...(typeof artist.imageUrl === 'string' && artist.imageUrl ? { imageUrl: artist.imageUrl } : {}),
        },
      };
    }
  }
  return null;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      try {
        const request = indexedDB.open(ENRICH_DB_NAME, ENRICH_DB_VERSION);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(ENRICH_STORE_NAME)) {
            request.result.createObjectStore(ENRICH_STORE_NAME);
          }
        };
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };
          resolve(db);
        };
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    }).then((db) => {
      if (db === null) {
        dbPromise = null; // nächster Zugriff versucht es erneut
      }
      return db;
    });
  }
  return dbPromise;
}

async function readRaw(key: string): Promise<unknown> {
  const db = await openDb();
  if (!db) {
    return null;
  }
  return new Promise((resolve) => {
    try {
      const request = db.transaction(ENRICH_STORE_NAME, 'readonly').objectStore(ENRICH_STORE_NAME).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** Liest den Eintrag (auch einen abgelaufenen); `null` bei fehlendem Eintrag oder Fehler. */
export async function readCachedArtist(key: string): Promise<CachedArtist | null> {
  return parseCachedArtist(await readRaw(key));
}

/** Liest die gespeicherte Spotify-Zuordnung (auch eine abgelaufene); `null` bei fehlendem Eintrag oder Fehler. */
export async function readCachedSpotifyArtist(key: string): Promise<CachedSpotifyArtist | null> {
  return parseCachedSpotifyArtist(await readRaw(key));
}

/** Schreibt den Eintrag; Fehler (Speicher voll, gesperrt) werden verschluckt. */
export async function writeCachedArtist(key: string, entry: CachedArtist | CachedSpotifyArtist): Promise<void> {
  const db = await openDb();
  if (!db) {
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(ENRICH_STORE_NAME, 'readwrite');
      tx.objectStore(ENRICH_STORE_NAME).put(entry, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Liest alle Einträge mit Bild in einem Durchlauf (ein Lesevorgang, kein Netz): Schlüssel -> Eintrag, auf die
 * Bildfelder verkleinert (Biografien bleiben draußen). Grundlage der Künstlerbilder in Übersichten
 * (`artistImageFor`). Abgelaufene Einträge zählen mit: ein altes Bild ist besser als ein Platzhalter; die
 * Künstlerseite erneuert sie beim Öffnen. Ohne IndexedDB oder bei Fehlern kommt eine leere Zuordnung.
 */
export async function readAllCachedArtistImages(): Promise<Map<string, CachedArtist | CachedSpotifyArtist>> {
  const result = new Map<string, CachedArtist | CachedSpotifyArtist>();
  const db = await openDb();
  if (!db) {
    return result;
  }
  return new Promise((resolve) => {
    try {
      const request = db.transaction(ENRICH_STORE_NAME, 'readonly').objectStore(ENRICH_STORE_NAME).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve(result);
          return;
        }
        const key = String(cursor.key);
        if (key.startsWith('spotify:')) {
          const entry = parseCachedSpotifyArtist(cursor.value);
          if (entry?.status === 'found' && entry.artist.imageUrl) {
            result.set(key, {
              status: 'found',
              fetchedAt: entry.fetchedAt,
              artist: { id: entry.artist.id, name: entry.artist.name, genres: [], imageUrl: entry.artist.imageUrl },
            });
          }
        } else {
          const entry = parseCachedArtist(cursor.value);
          if (entry?.status === 'found' && entry.info.imageFile) {
            result.set(key, {
              status: 'found',
              fetchedAt: entry.fetchedAt,
              info: { mbid: entry.info.mbid, name: entry.info.name, imageFile: entry.info.imageFile },
            });
          }
        }
        cursor.continue();
      };
      request.onerror = () => resolve(result);
    } catch {
      resolve(result);
    }
  });
}

/** Löscht alle Einträge (für Tests). */
export async function clearArtistCache(): Promise<void> {
  const db = await openDb();
  if (!db) {
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(ENRICH_STORE_NAME, 'readwrite');
      tx.objectStore(ENRICH_STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * "Spotify vergessen": löscht alle Spotify-Einträge (Präfix `spotify:`: Künstler-ID, Bild, Genres). Die Einträge von
 * Wikipedia, Wikidata und MusicBrainz bleiben; Bilder aus offenen Quellen greifen danach über `artistImageFor`.
 */
export async function clearSpotifyArtistCache(): Promise<void> {
  const db = await openDb();
  if (!db) {
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(ENRICH_STORE_NAME, 'readwrite');
      const request = tx.objectStore(ENRICH_STORE_NAME).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          return;
        }
        if (String(cursor.key).startsWith('spotify:')) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Schreibt die Spotify-Zuordnung (gleicher Store, Schlüssel mit Präfix `spotify:`). */
export const writeCachedSpotifyArtist = writeCachedArtist;
