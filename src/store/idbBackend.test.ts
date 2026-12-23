import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIdbBackend, legacyBackupKey } from './idbBackend';
import { idbClear, idbCloseConnection, idbGet, idbSet } from './idbKv';
import { resetPersistStatus, usePersistStatus } from './persistStatus';
import { createThrottledStorage } from './persistStorage';

interface S {
  items: string[];
  progressSec: number;
}

const KEY = 'coda-music-store';
const legacyValue = { state: { items: ['a', 'b', 'c'], progressSec: 12 }, version: 6 };
const legacyText = JSON.stringify(legacyValue);

const makeStorage = () => createThrottledStorage<S>({ throttledKey: 'progressSec', backend: createIdbBackend() });
const status = () => usePersistStatus.getState();

beforeEach(async () => {
  await idbClear();
  localStorage.clear();
  resetPersistStatus();
});
afterEach(() => vi.restoreAllMocks());

describe('Migration localStorage -> IndexedDB (Erfolg)', () => {
  it('übernimmt den Bestand, legt ein Backup an und leert den localStorage-Eintrag erst danach', async () => {
    localStorage.setItem(KEY, legacyText);
    const storage = makeStorage();

    expect(await storage.getItem(KEY)).toEqual(legacyValue);

    expect(await idbGet(KEY)).toBe(legacyText); // verifizierter Bestand
    expect(await idbGet(legacyBackupKey(KEY))).toBe(legacyText); // Original als Backup
    expect(localStorage.getItem(KEY)).toBeNull(); // erst nach Verifikation entfernt
    expect(status()).toMatchObject({ backend: 'idb', migration: 'migrated', failureReason: null });
  });

  it('entfernt den localStorage-Eintrag nicht vor der Verifikation (Reihenfolge der Schritte)', async () => {
    localStorage.setItem(KEY, legacyText);
    const seenDuringVerification: (string | null)[] = [];
    const realGet = IDBObjectStore.prototype.get;
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, key) {
      seenDuringVerification.push(localStorage.getItem(KEY));
      return realGet.call(this, key);
    });
    await makeStorage().getItem(KEY);
    // Alle Rücklesevorgänge der Verifikation sahen den alten Eintrag noch.
    expect(seenDuringVerification.length).toBeGreaterThanOrEqual(2);
    expect(seenDuringVerification.every((v) => v === legacyText)).toBe(true);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('ist idempotent: der zweite Start liest aus IndexedDB und migriert nicht erneut', async () => {
    localStorage.setItem(KEY, legacyText);
    await makeStorage().getItem(KEY);
    // Nach der Migration ändert sich der Bestand in IndexedDB.
    const changed = JSON.stringify({ ...legacyValue, state: { items: ['neu'], progressSec: 0 } });
    await idbSet(KEY, changed);
    resetPersistStatus();

    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const second = makeStorage();
    expect((await second.getItem(KEY))?.state.items).toEqual(['neu']);
    expect(put).not.toHaveBeenCalled();
    expect(status().migration).toBe('not-needed');
    expect(await idbGet(legacyBackupKey(KEY))).toBe(legacyText); // das Backup bleibt das Original
  });

  it('migriert nicht, wenn der neue Schlüssel schon existiert, und lässt einen abweichenden alten Eintrag unangetastet', async () => {
    const newer = JSON.stringify({ ...legacyValue, state: { items: ['neuer'], progressSec: 1 } });
    await idbSet(KEY, newer);
    localStorage.setItem(KEY, legacyText);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect((await makeStorage().getItem(KEY))?.state.items).toEqual(['neuer']);
    expect(localStorage.getItem(KEY)).toBe(legacyText); // nichts Unverifiziertes löschen
    expect(await idbGet(legacyBackupKey(KEY))).toBeNull();
  });

  it('räumt ein Überbleibsel einer unterbrochenen Migration (identischer Inhalt) auf', async () => {
    await idbSet(KEY, legacyText);
    localStorage.setItem(KEY, legacyText);
    await makeStorage().getItem(KEY);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('frische Installation: nichts zu migrieren, kein Backup', async () => {
    const storage = makeStorage();
    expect(await storage.getItem(KEY)).toBeNull();
    expect(status()).toMatchObject({ backend: 'idb', migration: 'not-needed' });
    expect(await idbGet(legacyBackupKey(KEY))).toBeNull();
  });

  it('schreibt nach der Migration in IndexedDB und nicht mehr in localStorage', async () => {
    localStorage.setItem(KEY, legacyText);
    const storage = makeStorage();
    await storage.getItem(KEY);
    storage.setItem(KEY, { state: { items: ['x'], progressSec: 0 }, version: 6 });
    await storage.flush();
    expect(JSON.parse((await idbGet(KEY)) ?? '{}').state.items).toEqual(['x']);
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe('Migration schlägt fehl: localStorage bleibt erhalten', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => undefined));

  it('Kontingent beim Schreiben nach IndexedDB: alter Eintrag unangetastet, Start mit dem alten Stand', async () => {
    localStorage.setItem(KEY, legacyText);
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    const storage = makeStorage();

    expect(await storage.getItem(KEY)).toEqual(legacyValue); // Stand aus localStorage
    expect(localStorage.getItem(KEY)).toBe(legacyText); // unangetastet
    expect(await idbGet(KEY)).toBeNull(); // kein halber neuer Bestand
    expect(status()).toMatchObject({ backend: 'localStorage', migration: 'failed' });
    expect(status().failureReason).toContain('QuotaExceededError');
  });

  it('danach geht das Speichern weiter über localStorage, und der nächste Start versucht die Übernahme erneut', async () => {
    localStorage.setItem(KEY, legacyText);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    const storage = makeStorage();
    await storage.getItem(KEY);
    storage.setItem(KEY, { state: { items: ['neu'], progressSec: 0 }, version: 6 });
    await storage.flush();
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').state.items).toEqual(['neu']);
    expect(await idbGet(KEY)).toBeNull();

    // Zweiter Start, IndexedDB funktioniert wieder.
    put.mockRestore();
    resetPersistStatus();
    expect((await makeStorage().getItem(KEY))?.state.items).toEqual(['neu']);
    expect(status().migration).toBe('migrated');
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('IndexedDB nicht verfügbar: Start mit dem Stand aus localStorage, gemeldet als gescheiterte Übernahme', async () => {
    localStorage.setItem(KEY, legacyText);
    await idbCloseConnection(); // sonst nutzt der Test die gecachte, offene Verbindung
    vi.stubGlobal('indexedDB', undefined);
    try {
      const storage = makeStorage();
      expect(await storage.getItem(KEY)).toEqual(legacyValue);
      expect(localStorage.getItem(KEY)).toBe(legacyText);
      expect(status()).toMatchObject({ backend: 'localStorage', migration: 'failed' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('IndexedDB nicht verfügbar und kein alter Bestand: leerer Start im Rückfall, ohne Migrationsfehler', async () => {
    await idbCloseConnection(); // sonst nutzt der Test die gecachte, offene Verbindung
    vi.stubGlobal('indexedDB', undefined);
    try {
      const storage = makeStorage();
      expect(await storage.getItem(KEY)).toBeNull();
      expect(status()).toMatchObject({ backend: 'localStorage', migration: 'not-needed' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('defektes JSON im alten Eintrag: nichts wird geschrieben oder gelöscht, der Start stoppt', async () => {
    localStorage.setItem(KEY, '{kaputt');
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const storage = makeStorage();
    await expect(storage.getItem(KEY)).rejects.toThrow();
    expect(put).not.toHaveBeenCalled();
    expect(localStorage.getItem(KEY)).toBe('{kaputt');
    expect(status().migration).toBe('failed');
    // Die Schreibsperre bleibt zu: auch ein späteres setItem überschreibt nichts.
    storage.setItem(KEY, { state: { items: [], progressSec: 0 }, version: 6 });
    await storage.flush();
    expect(localStorage.getItem(KEY)).toBe('{kaputt');
    expect(await idbGet(KEY)).toBeNull();
  });
});
