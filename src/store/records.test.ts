import { beforeEach, describe, expect, it } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import { applyBackup, buildBackup, parseBackup, serializeBackup } from './backup';
import { reconcilePersisted, STORE_VERSION, toPersistedState, useCodaStore } from './useCodaStore';

const state = () => useCodaStore.getState();

beforeEach(() => resetStore());

describe('Plattensammlung im Store: anlegen, ändern, löschen', () => {
  it('addRecord prüft und bereinigt, vergibt ID und Zeitstempel und hängt hinten an', () => {
    const result = state().addRecord({ artist: ' Pink Floyd ', album: 'The Wall', year: '1979', format: 'Single' });
    expect(result.ok).toBe(true);
    expect(state().records).toHaveLength(1);
    expect(state().records[0]).toMatchObject({ artist: 'Pink Floyd', album: 'The Wall', year: 1979, format: 'single' });
    expect(state().records[0].id).toMatch(/^rec_/);
    expect(Number.isNaN(new Date(state().records[0].addedAt).getTime())).toBe(false);
  });

  it('addRecord weist Ungültiges ab (nichts wird gespeichert)', () => {
    expect(state().addRecord({ artist: '', album: 'x' })).toEqual({ ok: false, error: { code: 'artist-required' } });
    expect(state().addRecord({ artist: 'x', album: 'y', year: 'abc' })).toEqual({ ok: false, error: { code: 'bad-year' } });
    expect(state().records).toEqual([]);
  });

  it('updateRecord ändert die Felder, behält ID, Zeitpunkt, Cover und Verknüpfung; leere Felder entfallen', () => {
    useCodaStore.setState({
      records: [
        { id: 'rec_1', artist: 'A', album: 'B', year: 1990, label: 'L', format: 'vinyl', notes: 'n', coverUrl: 'https://a.test/c.png', linkedAlbumKey: 'k', addedAt: '2026-01-02T00:00:00.000Z' },
      ],
    });
    const result = state().updateRecord('rec_1', { artist: 'A2', album: 'B', year: '', label: '', format: 'cd', notes: '' });
    expect(result).toEqual({ ok: true, id: 'rec_1' });
    expect(state().records[0]).toEqual({
      id: 'rec_1', artist: 'A2', album: 'B', format: 'cd', coverUrl: 'https://a.test/c.png', linkedAlbumKey: 'k', addedAt: '2026-01-02T00:00:00.000Z',
    });
  });

  it('updateRecord: ungültig oder unbekannt ändert nichts', () => {
    state().addRecord({ artist: 'A', album: 'B' });
    const id = state().records[0].id;
    expect(state().updateRecord(id, { artist: 'A', album: '' }).ok).toBe(false);
    expect(state().updateRecord('rec_weg', { artist: 'A', album: 'B' })).toEqual({ ok: false, error: { code: 'not-found' } });
    expect(state().records[0].album).toBe('B');
  });

  it('removeRecord löscht genau den Eintrag', () => {
    state().addRecord({ artist: 'A', album: 'B' });
    state().addRecord({ artist: 'C', album: 'D' });
    const [first, second] = state().records;
    state().removeRecord(first.id);
    expect(state().records).toEqual([second]);
  });

  it('addRecords (CSV-Import) fügt geprüfte Einträge mit neuen IDs hinzu', () => {
    expect(state().addRecords([])).toBe(0);
    expect(state().addRecords([{ artist: 'A', album: 'B', format: 'vinyl' }, { artist: 'C', album: 'D', format: 'cd' }])).toBe(2);
    expect(new Set(state().records.map((r) => r.id)).size).toBe(2);
  });

  it('die Plattensammlung ist unabhängig von den Titeln: nichts wird als Titel oder Album angelegt', () => {
    state().addRecord({ artist: 'A', album: 'B' });
    expect(state().tracks).toEqual([]);
  });
});

describe('Persistenz, Version und Sicherung', () => {
  it('STORE_VERSION bleibt 6: records ist ein optionales Feld ohne Migration', () => {
    expect(STORE_VERSION).toBe(6);
  });

  it('records, favoriteAlbumKeys und playHistory sind Teil des persistierten Zustands', () => {
    state().addRecord({ artist: 'A', album: 'B' });
    const persisted = toPersistedState(state());
    expect(persisted.records).toBe(state().records);
    expect(persisted.favoriteAlbumKeys).toBe(state().favoriteAlbumKeys);
    expect(persisted.playHistory).toBe(state().playHistory);
  });

  it('beim Laden: fehlendes Feld = leer, Kaputtes wird bereinigt', () => {
    expect(reconcilePersisted({}).records).toEqual([]);
    expect(reconcilePersisted({ records: 'x' }).records).toEqual([]);
    const cleaned = reconcilePersisted({
      records: [{ id: 'r1', artist: 'A', album: 'B' }, { id: 'r2', artist: '', album: 'B' }, 5],
    }).records;
    expect(cleaned.map((r) => r.id)).toEqual(['r1']);
  });

  it('Sicherung: Export -> Import bringt die Plattensammlung zurück', () => {
    state().addRecord({ artist: 'A', album: 'B', year: 1999, label: 'L', format: 'ep', notes: 'n' });
    const before = state().records;
    const parsed = parseBackup(serializeBackup(buildBackup()));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      useCodaStore.setState({ records: [] });
      applyBackup(parsed.state);
      expect(state().records).toEqual(before);
    }
  });

  it('eine Sicherung ohne records (älterer Stand) ergibt eine leere Sammlung; kaputte Einträge fallen weg', () => {
    const backup = buildBackup();
    const { records: _r, ...rest } = backup.state;
    const old = parseBackup(JSON.stringify({ ...backup, state: rest }));
    expect(old.ok && old.state.records).toEqual([]);
    const broken = parseBackup(JSON.stringify({ ...backup, state: { ...rest, records: [{ id: 'x' }, { id: 'ok', artist: 'A', album: 'B' }] } }));
    expect(broken.ok && broken.state.records?.map((r) => r.id)).toEqual(['ok']);
  });

  it('der Eintrag überlebt das Ausschalten der Sichtbarkeit (Profil) – er liegt im Store, nicht im Profil', () => {
    state().addRecord({ artist: 'A', album: 'B' });
    expect(toPersistedState(state()).records).toHaveLength(1);
  });
});

describe('Warteschlange: anhängen und Playlist mit Titeln', () => {
  const tracks = ['a', 'b', 'c'].map((id) => makeTrack(id));
  beforeEach(() => resetStore(tracks));

  it('appendToQueue: nur bekannte Titel, ohne Dubletten (auch gegenüber der Warteschlange), Reihenfolge bleibt', () => {
    state().addToQueue('a');
    expect(state().appendToQueue(['b', 'a', 'x', 'b', 'c'])).toBe(2);
    expect(state().queue).toEqual(['a', 'b', 'c']);
    expect(state().appendToQueue(['a', 'b'])).toBe(0);
    expect(state().queue).toEqual(['a', 'b', 'c']);
  });

  it('createPlaylistWithTracks legt die Playlist an und füllt sie mit den bekannten, eindeutigen Titeln', () => {
    const id = state().createPlaylistWithTracks('Verlauf 9. Dez. 2026', ['b', 'x', 'a', 'b']);
    const playlist = state().playlists.find((p) => p.id === id);
    expect(playlist).toMatchObject({ name: 'Verlauf 9. Dez. 2026', trackIds: ['b', 'a'] });
  });
});
