import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTrack } from '../test/fixtures';

/**
 * Der Store hydriert beim Import asynchron aus IndexedDB. Hier wird er pro Test frisch importiert,
 * um das Zeitfenster "Aktionen vor dem Ende des Ladens" zu prüfen: Es darf nichts geschrieben und
 * damit der gespeicherte Bestand nie überschrieben werden.
 */
const KEY = 'coda-music-store';

const stored = {
  version: 6,
  state: {
    tracks: [makeTrack('a'), makeTrack('b')],
    playlists: [{ id: 'pl_1', name: 'Alt', trackIds: ['a'], createdAt: '2026-01-01T00:00:00.000Z' }],
    folders: [],
    queue: ['b'],
    volume: 0.4,
  },
};
const storedText = JSON.stringify(stored);

async function freshStore() {
  vi.resetModules();
  const kv = await import('./idbKv');
  const store = await import('./useCodaStore');
  const status = await import('./persistStatus');
  return { kv, ...store, status };
}

beforeEach(async () => {
  const kv = await import('./idbKv');
  await kv.idbClear();
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const hydrated = (s: Awaited<ReturnType<typeof freshStore>>) =>
  new Promise<void>((resolve) => {
    if (s.useCodaStore.persist.hasHydrated()) {
      resolve();
      return;
    }
    const off = s.useCodaStore.persist.onFinishHydration(() => {
      off();
      resolve();
    });
  });

describe('Keine Schreibvorgänge vor der Hydration', () => {
  it('Aktionen im Ladefenster schreiben nichts; der gespeicherte Bestand bleibt unverändert und wird geladen', async () => {
    const { idbSet } = await import('./idbKv');
    await idbSet(KEY, storedText);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');

    const s = await freshStore();
    expect(s.useCodaStore.persist.hasHydrated()).toBe(false);

    // Aktionen vor dem Ende des Ladens (jede ruft persist.setItem mit dem leeren Anfangszustand auf).
    s.useCodaStore.getState().setVolume(0.9);
    s.useCodaStore.getState().createPlaylist('Zu früh');
    s.useCodaStore.getState().setProgress(5);
    expect(put).not.toHaveBeenCalled();

    await hydrated(s);
    await s.persistStorage.flush();

    // Der Bestand wurde geladen (nicht der leere Anfangszustand) und kein einziges Mal überschrieben.
    expect(s.useCodaStore.getState().tracks.map((t) => t.id)).toEqual(['a', 'b']);
    expect(s.useCodaStore.getState().playlists.map((p) => p.id)).toEqual(['pl_1']);
    expect(put).not.toHaveBeenCalled();
    expect(await s.kv.idbGet(KEY)).toBe(storedText);
  });

  it('nach der Hydration wird geschrieben, mit dem geladenen Bestand plus der Änderung', async () => {
    const { idbSet } = await import('./idbKv');
    await idbSet(KEY, storedText);
    const s = await freshStore();
    await hydrated(s);

    s.useCodaStore.getState().createPlaylist('Neu');
    await s.persistStorage.flush();

    const written = JSON.parse((await s.kv.idbGet(KEY)) ?? '{}') as typeof stored;
    expect(written.version).toBe(s.STORE_VERSION);
    expect(written.state.tracks.map((t) => t.id)).toEqual(['a', 'b']);
    expect(written.state.playlists.map((p) => p.name)).toEqual(['Alt', 'Neu']);
  });

  it('frische Installation: kein Schreiben vor der Hydration, danach schreibt die erste Änderung', async () => {
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const s = await freshStore();
    s.useCodaStore.getState().setVolume(0.3);
    expect(put).not.toHaveBeenCalled();
    await hydrated(s);
    expect(put).not.toHaveBeenCalled(); // die Hydration selbst schreibt nichts
    s.useCodaStore.getState().setVolume(0.2);
    await s.persistStorage.flush();
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('Altbestand aus localStorage: Aktionen im Ladefenster überschreiben weder IndexedDB noch den alten Eintrag', async () => {
    localStorage.setItem(KEY, storedText);
    const s = await freshStore();
    s.useCodaStore.getState().createPlaylist('Zu früh');
    await hydrated(s);
    await s.persistStorage.flush();
    expect(s.useCodaStore.getState().tracks).toHaveLength(2);
    expect(await s.kv.idbGet(KEY)).toBe(storedText); // migriert, unverändert
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('ein nicht lesbarer Bestand bleibt unberührt: Hydration scheitert, Schreibsperre bleibt zu, Fehler wird gemeldet', async () => {
    const { idbSet } = await import('./idbKv');
    await idbSet(KEY, '{kaputt');
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const s = await freshStore();
    await vi.waitFor(() => expect(s.status.usePersistStatus.getState().loadError).not.toBeNull());

    expect(s.useCodaStore.persist.hasHydrated()).toBe(false);
    s.useCodaStore.getState().createPlaylist('Nicht speichern');
    await s.persistStorage.flush();
    expect(put).not.toHaveBeenCalled();
    expect(await s.kv.idbGet(KEY)).toBe('{kaputt');
  });
});

describe('Store-Version', () => {
  it('bleibt 6: derselbe JSON-Inhalt, nur ein anderer Speicherort', async () => {
    const { STORE_VERSION } = await import('./useCodaStore');
    expect(STORE_VERSION).toBe(6);
  });
});
