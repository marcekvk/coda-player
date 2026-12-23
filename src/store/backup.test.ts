import { beforeEach, describe, expect, it } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import { readPersistedState, waitForHydration } from '../test/persist';
import {
  BACKUP_APP,
  BACKUP_FORMAT,
  applyBackup,
  backupFileName,
  buildBackup,
  parseBackup,
  serializeBackup,
} from './backup';
import { STORE_VERSION, toPersistedState, useCodaStore } from './useCodaStore';

const state = () => useCodaStore.getState();
const snapshot = () => toPersistedState(state());

function populate() {
  resetStore([makeTrack('a'), makeTrack('b'), makeTrack('c', { title: 'Ünïcödé „Titel“ 🎵' })]);
  const folder = state().createFolder('Sommer');
  const playlist = state().createPlaylist('Mix', 'Beschreibung');
  state().addTrackToPlaylist(playlist, 'a');
  state().addTrackToPlaylist(playlist, 'c');
  state().movePlaylistToFolder(playlist, folder);
  state().play(state().tracks[1], ['a', 'b', 'c']);
  state().addToQueue('c');
  state().setVolume(0.35);
  state().toggleShuffle();
  state().setProgress(42);
}

describe('Export/Import-Roundtrip', () => {
  beforeEach(async () => {
    await waitForHydration();
  });

  it('stellt nach dem Export und einem Zurücksetzen exakt den gesicherten Stand wieder her', () => {
    populate();
    const before = snapshot();
    const text = serializeBackup(buildBackup());

    resetStore(); // anderer Stand dazwischen
    expect(state().tracks).toHaveLength(0);

    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    applyBackup(parsed.state);
    expect(snapshot()).toEqual(before);
  });

  it('Datei hat Kennung, Format, Version und Zeitstempel', () => {
    populate();
    const file = JSON.parse(serializeBackup(buildBackup(undefined, new Date('2026-12-04T10:00:00Z'))));
    expect(file).toMatchObject({
      app: BACKUP_APP,
      format: BACKUP_FORMAT,
      storeVersion: STORE_VERSION,
      exportedAt: '2026-12-04T10:00:00.000Z',
    });
    expect(file.state.tracks).toHaveLength(3);
    // Flüchtiger UI-Zustand gehört nicht in die Sicherung.
    expect(file.state).not.toHaveProperty('searchQuery');
    expect(file.state).not.toHaveProperty('isPlaying');
  });

  it('der Import wird persistiert (IndexedDB) und hält die Wiedergabe an', async () => {
    populate();
    const text = serializeBackup(buildBackup());
    resetStore();
    useCodaStore.setState({ isPlaying: true, searchQuery: 'x', playbackError: 'Fehler', history: ['q'] });
    const parsed = parseBackup(text);
    if (!parsed.ok) {
      throw new Error('Sicherung ungültig');
    }
    applyBackup(parsed.state);
    expect(state()).toMatchObject({ isPlaying: false, searchQuery: '', playbackError: null, history: [] });
    const stored = await readPersistedState<{ tracks: unknown[]; playlists: unknown[] }>();
    expect(stored?.state.tracks).toHaveLength(3);
    expect(stored?.state.playlists).toHaveLength(1);
  });

  it('hebt eine Sicherung aus einer älteren Store-Version auf die aktuelle und ergänzt Standardwerte', () => {
    const old = {
      app: BACKUP_APP,
      format: BACKUP_FORMAT,
      exportedAt: '2026-01-01T00:00:00.000Z',
      storeVersion: 4,
      state: { tracks: [makeTrack('a')], playlists: [{ id: 'pl', name: 'P', trackIds: ['a'], createdAt: 'x' }] },
    };
    const parsed = parseBackup(JSON.stringify(old));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.folders).toEqual([]);
      expect(parsed.state.queue).toEqual([]);
      expect(parsed.state.repeat).toBe('off');
      expect(parsed.state.volume).toBe(0.8);
    }
  });

  it('Dateiname trägt das lokale Datum', () => {
    expect(backupFileName(new Date(2026, 11, 4, 23, 59))).toBe('coda-backup-2026-12-04.json');
    expect(backupFileName(new Date(2026, 0, 9))).toBe('coda-backup-2026-01-09.json');
  });
});

describe('Prüfung der Sicherungsdatei', () => {
  const valid = () => ({
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    exportedAt: '2026-12-04T10:00:00.000Z',
    storeVersion: STORE_VERSION,
    state: { tracks: [makeTrack('a')], playlists: [], folders: [] },
  });
  const code = (value: unknown) => {
    const r = parseBackup(typeof value === 'string' ? value : JSON.stringify(value));
    return r.ok ? 'ok' : r.code;
  };

  it('akzeptiert eine gültige Datei', () => {
    expect(code(valid())).toBe('ok');
  });

  it.each([
    ['kein JSON', '{kaputt', 'invalid-json'],
    ['keine Coda-Datei', { foo: 1 }, 'not-a-backup'],
    ['Liste statt Objekt', [1, 2], 'not-a-backup'],
    ['fremdes Format', { ...valid(), format: 99 }, 'unsupported-format'],
    ['neuere Store-Version', { ...valid(), storeVersion: STORE_VERSION + 1 }, 'too-new'],
    ['Version fehlt', { ...valid(), storeVersion: 'x' }, 'invalid-state'],
    ['Zustand fehlt', { ...valid(), state: null }, 'invalid-state'],
    ['Titel keine Liste', { ...valid(), state: { tracks: {}, playlists: [] } }, 'invalid-state'],
    ['Titel ohne ID', { ...valid(), state: { tracks: [{ title: 'x' }], playlists: [] } }, 'invalid-state'],
    ['Playlist ohne Titelliste', { ...valid(), state: { tracks: [], playlists: [{ id: 'p' }] } }, 'invalid-state'],
    ['Ordner defekt', { ...valid(), state: { tracks: [], playlists: [], folders: [1] } }, 'invalid-state'],
  ])('lehnt ab: %s', (_name, value, expected) => {
    expect(code(value)).toBe(expected);
  });

  it('ein abgelehnter Import verändert den Stand nicht', () => {
    populate();
    const before = snapshot();
    expect(parseBackup('{kaputt').ok).toBe(false);
    expect(snapshot()).toEqual(before);
  });
});
