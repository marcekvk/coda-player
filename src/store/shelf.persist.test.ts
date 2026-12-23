import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetStore } from '../test/fixtures';
import { applyBackup, buildBackup, parseBackup, serializeBackup } from './backup';
import {
  STORE_VERSION,
  defaultPersistedState,
  migratePersistedState,
  reconcilePersisted,
  toPersistedState,
  useCodaStore,
} from './useCodaStore';

const state = () => useCodaStore.getState();
const AT = '2026-12-06T10:00:00.000Z';

beforeEach(() => resetStore());

describe('Regal (shelfAlbumKeys) im Haupt-Store', () => {
  it('Standard []; ablegen, entfernen und verschieben ändern die Liste und lassen unnötige Schreibvorgänge aus', () => {
    expect(state().shelfAlbumKeys).toEqual([]);
    state().addToShelf('a');
    state().addToShelf('b');
    state().addToShelf('c');
    expect(state().shelfAlbumKeys).toEqual(['a', 'b', 'c']);

    const before = state().shelfAlbumKeys;
    state().addToShelf('a'); // schon enthalten
    state().moveShelfAlbum('b', 1); // schon dort
    state().moveShelfAlbum('zzz', 0); // unbekannt
    expect(state().shelfAlbumKeys).toBe(before); // dasselbe Array: kein Zustandswechsel

    state().moveShelfAlbum('c', 0);
    expect(state().shelfAlbumKeys).toEqual(['c', 'a', 'b']);
    state().removeFromShelf('a');
    expect(state().shelfAlbumKeys).toEqual(['c', 'b']);
  });

  it('gehört zum persistierten Ausschnitt und kommt mit der Sicherung zurück', () => {
    expect(defaultPersistedState().shelfAlbumKeys).toEqual([]);
    state().addToShelf('a');
    state().addToShelf('b');
    expect(toPersistedState(state()).shelfAlbumKeys).toEqual(['a', 'b']);
    expect('homeAlbumIds' in toPersistedState(state())).toBe(false);

    const parsed = parseBackup(serializeBackup(buildBackup()));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.shelfAlbumKeys).toEqual(['a', 'b']);
      resetStore();
      applyBackup(parsed.state);
      expect(state().shelfAlbumKeys).toEqual(['a', 'b']);
    }
  });
});

describe('Zusammenführung: "Meine Auswahl" (homeAlbumIds) geht ins Regal', () => {
  it('reconcilePersisted: Regal bleibt vorn, die Auswahl folgt in ihrer Reihenfolge, ohne Dubletten und Müll', () => {
    expect(
      reconcilePersisted({ shelfAlbumKeys: ['a', 'b'], homeAlbumIds: ['c', 'a', 3, null, '', 'd', 'c'] }).shelfAlbumKeys,
    ).toEqual(['a', 'b', 'c', 'd']);
    expect(reconcilePersisted({ homeAlbumIds: ['x', 'y'] }).shelfAlbumKeys).toEqual(['x', 'y']);
    expect(reconcilePersisted({ shelfAlbumKeys: ['a'] }).shelfAlbumKeys).toEqual(['a']);
    expect(reconcilePersisted({ homeAlbumIds: 'a' }).shelfAlbumKeys).toEqual([]);
    expect(reconcilePersisted({}).shelfAlbumKeys).toEqual([]);
  });

  it('eine Sicherung des lokalen Rechners (nur homeAlbumIds) landet im Regal; das alte Feld bleibt nicht zurück', () => {
    const backup = buildBackup();
    const { shelfAlbumKeys: _drop, ...rest } = backup.state;
    const local = parseBackup(JSON.stringify({ ...backup, state: { ...rest, homeAlbumIds: ['a', 'b'] } }));
    expect(local.ok && local.state.shelfAlbumKeys).toEqual(['a', 'b']);
    expect(local.ok && 'homeAlbumIds' in local.state).toBe(false);
  });

  it('eine Sicherung der Basis (nur shelfAlbumKeys) bleibt unverändert; beide Felder werden vereint', () => {
    const backup = buildBackup();
    const both = parseBackup(
      JSON.stringify({ ...backup, state: { ...backup.state, shelfAlbumKeys: ['s1'], homeAlbumIds: ['h1', 's1'] } }),
    );
    expect(both.ok && both.state.shelfAlbumKeys).toEqual(['s1', 'h1']);
    const baseOnly = parseBackup(JSON.stringify({ ...backup, state: { ...backup.state, shelfAlbumKeys: ['s1'] } }));
    expect(baseOnly.ok && baseOnly.state.shelfAlbumKeys).toEqual(['s1']);
  });

  it('ein gespeicherter Stand mit homeAlbumIds wird beim Laden ins Regal übernommen (neu geladener Store)', async () => {
    const stored = {
      version: STORE_VERSION,
      state: { tracks: [], playlists: [], folders: [], shelfAlbumKeys: ['s1'], homeAlbumIds: ['h1', 'h2', 's1'] },
    };
    vi.resetModules();
    const kv = await import('./idbKv');
    await kv.idbClear();
    await kv.idbSet('coda-music-store', JSON.stringify(stored));
    const fresh = await import('./useCodaStore');
    await new Promise<void>((resolve) => {
      if (fresh.useCodaStore.persist.hasHydrated()) {
        resolve();
        return;
      }
      const off = fresh.useCodaStore.persist.onFinishHydration(() => {
        off();
        resolve();
      });
    });
    expect(fresh.useCodaStore.getState().shelfAlbumKeys).toEqual(['s1', 'h1', 'h2']);
    expect('homeAlbumIds' in fresh.useCodaStore.getState()).toBe(false);
    await kv.idbClear();
  });

  it('ein Stand ohne Regal-Feld läuft ohne Versionssprung weiter und bekommt den Standard []', () => {
    expect(STORE_VERSION).toBe(6);
    const migrated = migratePersistedState({ tracks: [], playlists: [], folders: [] }, 6);
    expect({ ...defaultPersistedState(), ...migrated }.shelfAlbumKeys).toEqual([]);
  });
});

describe('Zusammenführung: eigener Text der Basis (artistEdits.bio) wird eigener Text der Künstlerinfo', () => {
  it('bio -> artistInfo (custom); das Bild bleibt in artistEdits; eine vorhandene Wahl hat Vorrang', () => {
    const result = reconcilePersisted({
      artistEdits: {
        adele: { bio: ' Mein Text ', imageUrl: 'https://example.test/a.jpg' },
        lena: { bio: 'Lena-Text' },
        tom: { imageUrl: 'https://example.test/t.jpg' },
        kaputt: 'x',
      },
      artistInfo: { lena: { source: 'wikidata', updatedAt: AT } },
    });
    expect(result.artistEdits).toEqual({
      adele: { imageUrl: 'https://example.test/a.jpg' },
      tom: { imageUrl: 'https://example.test/t.jpg' },
    });
    expect(result.artistInfo.adele).toMatchObject({ source: 'custom', customText: 'Mein Text' });
    expect(result.artistInfo.lena).toEqual({ source: 'wikidata', updatedAt: AT });
    expect(result.artistInfo.tom).toBeUndefined();
  });

  it('eine Sicherung der Basis mit artistEdits.bio kommt als eigener Text in der Künstlerinfo an', () => {
    const backup = buildBackup();
    const parsed = parseBackup(
      JSON.stringify({ ...backup, state: { ...backup.state, artistEdits: { band: { bio: 'Hallo' } } } }),
    );
    expect(parsed.ok && parsed.state.artistInfo?.band).toMatchObject({ source: 'custom', customText: 'Hallo' });
    expect(parsed.ok && parsed.state.artistEdits).toEqual({});
  });
});
