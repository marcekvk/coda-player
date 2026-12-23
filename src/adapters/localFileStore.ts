/**
 * Persistenz für importierte Audiodateien. localStorage (Zustand-Persist) kann keine
 * Binärdaten halten, daher liegen die Dateien als Blob in IndexedDB, Schlüssel = Track-ID.
 * Eingebettete Cover liegen im zweiten Object-Store `covers` unter demselben Schlüssel.
 */
import { t } from '../i18n';

const DB_NAME = 'coda-local-files';
const DB_VERSION = 2;
const STORE_NAME = 'files';
const COVER_STORE_NAME = 'covers';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        // Version 1 kannte nur `files`; Upgrades lassen vorhandene Dateien unangetastet.
        const db = request.result;
        for (const name of [STORE_NAME, COVER_STORE_NAME]) {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name);
          }
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        reject(request.error ?? new Error(t('local.idbUnavailable')));
      };
    });
  }
  return dbPromise;
}

async function run<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
  storeName: string = STORE_NAME,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const request = operation(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error ?? new Error(t('local.idbError')));
    tx.onabort = () => reject(tx.error ?? new Error(t('local.idbAborted')));
  });
}

export async function saveLocalFile(trackId: string, file: Blob): Promise<void> {
  await run('readwrite', (store) => store.put(file, trackId));
}

export async function loadLocalFile(trackId: string): Promise<Blob | null> {
  const result = await run<Blob | undefined>('readonly', (store) => store.get(trackId));
  return result ?? null;
}

/** Löscht Datei und Cover des Titels in einer Transaktion. */
export async function deleteLocalFile(trackId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_NAME, COVER_STORE_NAME], 'readwrite');
    tx.objectStore(STORE_NAME).delete(trackId);
    tx.objectStore(COVER_STORE_NAME).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(t('local.idbError')));
    tx.onabort = () => reject(tx.error ?? new Error(t('local.idbAborted')));
  });
}

/** Löscht nur die Audiodatei; das Cover bleibt (der Titel besteht über eine andere Quelle weiter). */
export async function deleteLocalAudio(trackId: string): Promise<void> {
  await run('readwrite', (store) => store.delete(trackId));
}

export async function saveLocalCover(trackId: string, cover: Blob): Promise<void> {
  await run('readwrite', (store) => store.put(cover, trackId), COVER_STORE_NAME);
}

export async function loadLocalCover(trackId: string): Promise<Blob | null> {
  const result = await run<Blob | undefined>(
    'readonly',
    (store) => store.get(trackId),
    COVER_STORE_NAME,
  );
  return result ?? null;
}

export async function deleteLocalCover(trackId: string): Promise<void> {
  await run('readwrite', (store) => store.delete(trackId), COVER_STORE_NAME);
}
