import { beforeEach, describe, expect, it } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import { readPersistedState, resetPersistedStorage, waitForHydration } from '../test/persist';
import { STORE_KEY, STORE_VERSION, migratePersistedState, useCodaStore } from './useCodaStore';

const state = () => useCodaStore.getState();
const a = makeTrack('a');

describe('Playlist-Ordner: Aktionen', () => {
  beforeEach(() => resetStore([a]));

  it('createFolder legt einen Ordner mit fld_-ID an, trimmt den Namen und liefert die ID', () => {
    const id = state().createFolder('  Sommer  ');
    expect(id).toMatch(/^fld_/);
    expect(state().folders).toHaveLength(1);
    expect(state().folders[0]).toMatchObject({ id, name: 'Sommer' });
    expect(Number.isNaN(Date.parse(state().folders[0].createdAt))).toBe(false);
    expect('parentId' in state().folders[0]).toBe(false);
  });

  it('createFolder ignoriert leere Namen', () => {
    expect(state().createFolder('   ')).toBe('');
    expect(state().folders).toEqual([]);
  });

  it('createFolder übernimmt einen bekannten Elternordner und ignoriert einen unbekannten', () => {
    const parent = state().createFolder('Eltern');
    const child = state().createFolder('Kind', parent);
    const orphan = state().createFolder('Waise', 'fld_gibt-es-nicht');
    expect(state().folders.find((f) => f.id === child)?.parentId).toBe(parent);
    expect(state().folders.find((f) => f.id === orphan)?.parentId).toBeUndefined();
  });

  it('renameFolder benennt um und ignoriert leere Namen', () => {
    const id = state().createFolder('Alt');
    state().renameFolder(id, '  Neu ');
    expect(state().folders[0].name).toBe('Neu');
    state().renameFolder(id, '   ');
    expect(state().folders[0].name).toBe('Neu');
    state().renameFolder('fld_unbekannt', 'X');
    expect(state().folders).toHaveLength(1);
  });

  it('movePlaylistToFolder verschiebt in den Ordner und zurück in die Wurzel', () => {
    const folder = state().createFolder('F');
    const playlist = state().createPlaylist('P');
    state().movePlaylistToFolder(playlist, folder);
    expect(state().playlists[0].folderId).toBe(folder);
    state().movePlaylistToFolder(playlist, null);
    expect('folderId' in state().playlists[0]).toBe(false);
  });

  it('movePlaylistToFolder ignoriert unbekannte Ordner und Playlists', () => {
    const playlist = state().createPlaylist('P');
    state().movePlaylistToFolder(playlist, 'fld_unbekannt');
    expect(state().playlists[0].folderId).toBeUndefined();
    const folder = state().createFolder('F');
    state().movePlaylistToFolder('pl_unbekannt', folder);
    expect(state().playlists).toHaveLength(1);
    expect(state().playlists[0].folderId).toBeUndefined();
  });

  it('deleteFolder löscht nur den Ordner: Playlists wandern in die Wurzel, Titel bleiben', () => {
    const keep = state().createFolder('Behalten');
    const doomed = state().createFolder('Weg');
    const inDoomed = state().createPlaylist('A');
    const inKeep = state().createPlaylist('B');
    state().addTrackToPlaylist(inDoomed, 'a');
    state().movePlaylistToFolder(inDoomed, doomed);
    state().movePlaylistToFolder(inKeep, keep);
    state().deleteFolder(doomed);
    expect(state().folders.map((f) => f.id)).toEqual([keep]);
    expect(state().playlists).toHaveLength(2);
    const moved = state().playlists.find((p) => p.id === inDoomed);
    expect(moved?.folderId).toBeUndefined();
    expect(moved?.trackIds).toEqual(['a']);
    expect(state().playlists.find((p) => p.id === inKeep)?.folderId).toBe(keep);
    expect(state().tracks).toHaveLength(1);
  });

  it('deleteFolder lässt Unterordner in die Ebene des gelöschten Ordners aufrücken', () => {
    const top = state().createFolder('Oben');
    const middle = state().createFolder('Mitte', top);
    const bottom = state().createFolder('Unten', middle);
    state().deleteFolder(middle);
    expect(state().folders.find((f) => f.id === bottom)?.parentId).toBe(top);
    state().deleteFolder(top);
    expect(state().folders.find((f) => f.id === bottom)?.parentId).toBeUndefined();
  });

  it('deleteFolder ignoriert unbekannte Ordner', () => {
    state().createFolder('F');
    state().deleteFolder('fld_unbekannt');
    expect(state().folders).toHaveLength(1);
  });

  it('persistiert Ordner und Zuordnung', async () => {
    await waitForHydration(); // Schreiben ist bis zur Hydration gesperrt
    const folder = state().createFolder('F');
    const playlist = state().createPlaylist('P');
    state().movePlaylistToFolder(playlist, folder);
    const stored = await readPersistedState<{ folders: { id: string }[]; playlists: { folderId?: string }[] }>();
    expect(stored?.version).toBe(6);
    expect(stored?.state.folders[0].id).toBe(folder);
    expect(stored?.state.playlists[0].folderId).toBe(folder);
  });
});

describe('Playlist-Ordner: Sync', () => {
  const spotifyTrack = makeTrack('s', { sources: ['spotify'], activeSource: 'spotify' });
  beforeEach(() => resetStore([spotifyTrack]));

  it('upsertMirroredPlaylist behält die Ordner-Zuordnung beim erneuten Sync', () => {
    const input = { source: 'spotify' as const, externalId: 'ext1', name: 'Gespiegelt', trackIds: ['s'] };
    const { playlistId } = state().upsertMirroredPlaylist(input);
    const folder = state().createFolder('F');
    state().movePlaylistToFolder(playlistId, folder);
    const result = state().upsertMirroredPlaylist({ ...input, name: 'Umbenannt', trackIds: [] });
    expect(result.status).toBe('updated');
    expect(state().playlists).toHaveLength(1);
    expect(state().playlists[0]).toMatchObject({ name: 'Umbenannt', folderId: folder });
  });

  it('gespiegelte Playlists lassen sich in Ordner verschieben und wieder herausnehmen', () => {
    const { playlistId } = state().upsertMirroredPlaylist({
      source: 'spotify',
      externalId: 'ext2',
      name: 'M',
      trackIds: ['s'],
    });
    const folder = state().createFolder('F');
    state().movePlaylistToFolder(playlistId, folder);
    expect(state().playlists[0].folderId).toBe(folder);
    state().deleteFolder(folder);
    expect(state().playlists[0].origin?.source).toBe('spotify');
    expect(state().playlists[0].folderId).toBeUndefined();
  });
});

describe('Playlist-Ordner: Migration auf Version 6', () => {
  it('hebt die Store-Version auf 6', () => {
    expect(STORE_VERSION).toBe(6);
  });

  it('ergänzt fehlende folders mit []', () => {
    const playlist = { id: 'pl_1', name: 'P', trackIds: [], createdAt: '2026-01-01T00:00:00.000Z' };
    const migrated = migratePersistedState({ tracks: [], playlists: [playlist] }, 5);
    expect(migrated.folders).toEqual([]);
    expect(migrated.playlists).toEqual([playlist]);
  });

  it('läuft nach den älteren Migrationen (v4 -> v6) und lässt die Demo-Entfernung unverändert', () => {
    const demo = { id: 'pl-focus', name: 'Fokus', trackIds: ['trk-001'], createdAt: '2026-01-01T00:00:00.000Z' };
    const real = { id: 'pl_real', name: 'Echt', trackIds: ['trk-001'], createdAt: '2026-01-01T00:00:00.000Z' };
    const migrated = migratePersistedState({ tracks: [], playlists: [demo, real] }, 4);
    expect(migrated.folders).toEqual([]);
    expect(migrated.playlists).toEqual([{ ...real, trackIds: [] }]);
  });

  it('übernimmt vorhandene Ordner unverändert', () => {
    const folder = { id: 'fld_1', name: 'F', createdAt: '2026-01-01T00:00:00.000Z' };
    const migrated = migratePersistedState({ folders: [folder], playlists: [] }, 5);
    expect(migrated.folders).toEqual([folder]);
  });

  it('lädt einen v5-Speicherstand mit bestehenden Playlists über persist in den Store', async () => {
    const playlist = { id: 'pl_1', name: 'P', trackIds: [], createdAt: '2026-01-01T00:00:00.000Z' };
    // Ein Bestand aus der localStorage-Zeit (v5) wird beim Laden nach IndexedDB übernommen.
    await waitForHydration();
    await resetPersistedStorage();
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({ version: 5, state: { tracks: [], playlists: [playlist], queue: [] } }),
    );
    await useCodaStore.persist.rehydrate();
    expect(state().folders).toEqual([]);
    expect(state().playlists).toEqual([playlist]);
  });
});
