import { beforeEach, describe, expect, it } from 'vitest';
import { applyScanBatch } from '../localSources/localLibrary';
import { ROOT, makeSource, resetLocalSources, scanned } from '../test/localSources';
import { resetStore } from '../test/fixtures';
import { buildBackup, parseBackup, serializeBackup } from './backup';
import { STORE_VERSION, defaultPersistedState, migratePersistedState, toPersistedState, useCodaStore } from './useCodaStore';

beforeEach(() => {
  resetStore();
  resetLocalSources([makeSource()]);
});

describe('Ordner-Quellen im persistierten Zustand', () => {
  it('gehören zum persistierten Ausschnitt und haben den Standardwert []', () => {
    expect(defaultPersistedState().localSources).toEqual([]);
    expect(toPersistedState(useCodaStore.getState()).localSources).toEqual([makeSource()]);
  });

  it('ein Stand der Version 6 ohne Ordner-Quellen läuft ohne Migration weiter (nur optionale Felder)', () => {
    expect(STORE_VERSION).toBe(6);
    const old = { tracks: [], playlists: [], folders: [] };
    const migrated = migratePersistedState(old, 6);
    expect(migrated.localSources).toBeUndefined(); // beim Laden bleibt der Standard []
    const merged = { ...defaultPersistedState(), ...migrated };
    expect(merged.localSources).toEqual([]);
  });

  it('Titel mit Pfad, Größe und fehlt-Markierung überstehen Sicherung und Wiederherstellung', () => {
    applyScanBatch('src_1', [scanned(`${ROOT}/a.mp3`, { title: 'A', size: 42, mtimeMs: 7 })]);
    const text = serializeBackup(buildBackup());
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.localSources).toEqual([makeSource()]);
      expect(parsed.state.tracks[0]).toMatchObject({ localPath: `${ROOT}/a.mp3`, fileSize: 42, fileMtimeMs: 7 });
    }
  });

  it('eine ältere Sicherung ohne localSources ergänzt den Standard', () => {
    const backup = buildBackup();
    const { localSources: _omit, ...withoutSources } = backup.state;
    const parsed = parseBackup(JSON.stringify({ ...backup, state: withoutSources }));
    expect(parsed.ok && parsed.state.localSources).toEqual([]);
  });
});
