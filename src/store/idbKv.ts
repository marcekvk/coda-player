/**
 * Minimaler Key-Value-Speicher auf IndexedDB für den persistierten Coda-Zustand.
 *
 * Eigene Datenbank (`coda-store`), damit nichts mit den Blob-Datenbanken kollidiert: Audiodateien
 * und Cover liegen in `coda-local-files` (localFileStore.ts, Version 2, Object-Stores `files` und
 * `covers`). Werte sind Strings (der serialisierte JSON-Zustand), dadurch lässt sich ein Schreibvorgang
 * byte-genau zurücklesen und vergleichen.
 */
import { t } from '../i18n';

export const STORE_DB_NAME = 'coda-store';
export const STORE_DB_VERSION = 1;
export const KV_STORE_NAME = 'kv';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error(t('local.idbUnavailable')));
        return;
      }
      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(STORE_DB_NAME, STORE_DB_VERSION);
      } catch (error) {
        reject(error instanceof Error ? error : new Error(t('local.idbUnavailable')));
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(KV_STORE_NAME)) {
          db.createObjectStore(KV_STORE_NAME);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        // Löscht oder aktualisiert jemand die Datenbank, geben wir die Verbindung frei.
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error ?? new Error(t('local.idbUnavailable')));
      request.onblocked = () => reject(new Error(t('local.idbUnavailable')));
    }).catch((error: unknown) => {
      dbPromise = null; // nächster Zugriff versucht es erneut
      throw error;
    });
  }
  return dbPromise;
}

/** Führt `operation` in einer Transaktion aus und löst erst nach dem Commit auf (Dauerhaftigkeit). */
async function run<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T> | undefined,
): Promise<T | undefined> {
  const db = await openDb();
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(KV_STORE_NAME, mode);
    const request = operation(tx.objectStore(KV_STORE_NAME));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error ?? new Error(t('local.idbError')));
    tx.onabort = () => reject(tx.error ?? new Error(t('local.idbAborted')));
  });
}

/** Liest einen String; `null`, wenn der Schlüssel fehlt. */
export async function idbGet(key: string): Promise<string | null> {
  const value = await run<unknown>('readonly', (store) => store.get(key));
  return typeof value === 'string' ? value : null;
}

/** Schreibt mehrere Einträge in EINER Transaktion: entweder alle oder keiner. */
export async function idbSetMany(entries: ReadonlyArray<readonly [key: string, value: string]>): Promise<void> {
  await run('readwrite', (store) => {
    let last: IDBRequest<IDBValidKey> | undefined;
    for (const [key, value] of entries) {
      last = store.put(value, key);
    }
    return last;
  });
}

export async function idbSet(key: string, value: string): Promise<void> {
  await idbSetMany([[key, value]]);
}

export async function idbRemove(key: string): Promise<void> {
  await run('readwrite', (store) => store.delete(key));
}

/** Leert den Store (für Tests). */
export async function idbClear(): Promise<void> {
  await run('readwrite', (store) => store.clear());
}

/** Schließt die gecachte Verbindung (z. B. vor `indexedDB.deleteDatabase` in Tests). */
export async function idbCloseConnection(): Promise<void> {
  const pending = dbPromise;
  dbPromise = null;
  if (pending) {
    try {
      (await pending).close();
    } catch {
      // war nie geöffnet
    }
  }
}
