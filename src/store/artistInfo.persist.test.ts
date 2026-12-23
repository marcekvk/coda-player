import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readPersistedState, waitForHydration } from '../test/persist';
import { resetStore } from '../test/fixtures';
import { MAX_CUSTOM_TEXT_LENGTH } from '../utils/artistInfo';
import { applyBackup, buildBackup, parseBackup, serializeBackup } from './backup';
import {
  STORE_VERSION,
  defaultPersistedState,
  migratePersistedState,
  toPersistedState,
  useCodaStore,
} from './useCodaStore';

const state = () => useCodaStore.getState();
const AT = '2026-12-06T10:00:00.000Z';

beforeEach(() => resetStore());

describe('artistInfo im Haupt-Store', () => {
  it('Standard {}; Quelle und Text setzen, Standard wiederherstellen leert den Künstler', () => {
    expect(state().artistInfo).toEqual({});
    state().setArtistInfo('adele', { source: 'wikidata' });
    expect(state().artistInfo.adele).toMatchObject({ source: 'wikidata' });
    expect(Date.parse(state().artistInfo.adele.updatedAt)).not.toBeNaN();

    state().setArtistInfo('adele', { source: 'custom', customText: '  Eigener Text  ' });
    expect(state().artistInfo.adele).toMatchObject({ source: 'custom', customText: 'Eigener Text' });

    state().setArtistInfo('lena', { source: 'musicbrainz' });
    state().resetArtistInfo('adele');
    expect(Object.keys(state().artistInfo)).toEqual(['lena']);
  });

  it('der Text wird auf 2000 Zeichen begrenzt; custom ohne Text und Standard ohne Text legen nichts an', () => {
    state().setArtistInfo('adele', { source: 'custom', customText: 'x'.repeat(MAX_CUSTOM_TEXT_LENGTH + 10) });
    expect(state().artistInfo.adele.customText).toHaveLength(MAX_CUSTOM_TEXT_LENGTH);
    state().resetArtistInfo('adele');
    state().setArtistInfo('adele', { source: 'custom', customText: '   ' });
    state().setArtistInfo('adele', { source: 'default' });
    state().setArtistInfo('', { source: 'wikidata' });
    expect(state().artistInfo).toEqual({});
  });

  it('unnötige Aufrufe ändern den Zustand nicht (dieselbe Referenz)', () => {
    state().setArtistInfo('adele', { source: 'wikidata' });
    const before = state().artistInfo;
    state().resetArtistInfo('unbekannt');
    state().setArtistInfo('unbekannt', { source: 'default' });
    expect(state().artistInfo).toBe(before);
  });

  it('gehört zum persistierten Ausschnitt (Standard {}) und kommt mit der Sicherung zurück', () => {
    expect(defaultPersistedState().artistInfo).toEqual({});
    state().setArtistInfo('adele', { source: 'custom', customText: 'Hallo\nWelt' });
    state().setArtistInfo('lena', { source: 'wikidata' });
    expect(toPersistedState(state()).artistInfo).toEqual(state().artistInfo);

    const exported = state().artistInfo;
    const parsed = parseBackup(serializeBackup(buildBackup()));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.artistInfo).toEqual(exported);
      resetStore();
      expect(state().artistInfo).toEqual({});
      applyBackup(parsed.state);
      expect(state().artistInfo).toEqual(exported);
    }
  });

  it('wird mit dem Store in IndexedDB geschrieben', async () => {
    await waitForHydration();
    state().setArtistInfo('adele', { source: 'wikipedia' });
    const persisted = await readPersistedState<{ artistInfo?: Record<string, unknown> }>();
    expect(persisted?.state.artistInfo).toMatchObject({ adele: { source: 'wikipedia' } });
  });

  it('beim Laden werden kaputte Einträge bereinigt, gute bleiben (neu geladener Store)', async () => {
    const stored = {
      version: STORE_VERSION,
      state: {
        tracks: [],
        playlists: [],
        folders: [],
        artistInfo: {
          gut: { source: 'custom', customText: 'Hallo', updatedAt: AT },
          kaputt: { source: 'spotify', updatedAt: AT },
          text: 7,
        },
      },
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
    expect(fresh.useCodaStore.getState().artistInfo).toEqual({
      gut: { source: 'custom', customText: 'Hallo', updatedAt: AT },
    });
    await kv.idbClear();
  });

  it('ein Stand ohne das Feld läuft ohne Versionssprung weiter und bekommt den Standard {}', () => {
    expect(STORE_VERSION).toBe(6);
    const migrated = migratePersistedState({ tracks: [], playlists: [], folders: [] }, 6);
    expect(migrated.artistInfo).toBeUndefined();
    expect({ ...defaultPersistedState(), ...migrated }.artistInfo).toEqual({});
  });

  it('eine ältere Sicherung ohne artistInfo ergänzt {}; kaputte Einträge werden bereinigt', () => {
    const backup = buildBackup();
    const { artistInfo: _omit, ...without } = backup.state;
    const old = parseBackup(JSON.stringify({ ...backup, state: without }));
    expect(old.ok && old.state.artistInfo).toEqual({});

    const broken = parseBackup(
      JSON.stringify({
        ...backup,
        state: {
          ...without,
          artistInfo: {
            gut: { source: 'wikidata', updatedAt: AT },
            quelle: { source: 'spotify', updatedAt: AT },
            leer: {},
            text: 'x',
            lang: { source: 'custom', customText: 'y'.repeat(3000), updatedAt: 'kaputt' },
          },
        },
      }),
    );
    expect(broken.ok).toBe(true);
    if (broken.ok) {
      expect(Object.keys(broken.state.artistInfo ?? {}).sort()).toEqual(['gut', 'lang']);
      expect(broken.state.artistInfo?.lang.customText).toHaveLength(MAX_CUSTOM_TEXT_LENGTH);
      expect(Number.isNaN(Date.parse(broken.state.artistInfo?.lang.updatedAt ?? ''))).toBe(false);
    }
    const notAMap = parseBackup(JSON.stringify({ ...backup, state: { ...without, artistInfo: ['a'] } }));
    expect(notAMap.ok && notAMap.state.artistInfo).toEqual({});
  });
});
