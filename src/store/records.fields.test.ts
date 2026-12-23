import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore } from '../test/fixtures';
import { applyBackup, buildBackup, parseBackup, serializeBackup } from './backup';
import { STORE_VERSION, reconcilePersisted, toPersistedState, useCodaStore } from './useCodaStore';

const state = () => useCodaStore.getState();
const MB = '5b11f4ce-a62d-471e-81fc-a69a8278c7da';

beforeEach(() => resetStore());

const FULL = {
  artist: 'Pink Floyd',
  album: 'The Wall',
  year: 1979,
  label: 'Harvest',
  format: 'vinyl',
  notes: 'n',
  lpNumber: 'A-07',
  formatSize: '12"',
  rpm: 33,
  discCount: 2,
  genres: ['Rock', 'Progressive Rock'],
  styles: ['Konzeptalbum'],
  mbReleaseId: MB,
};

describe('neue Felder im Store', () => {
  it('addRecord übernimmt alle neuen Felder (geprüft und bereinigt)', () => {
    expect(state().addRecord({ ...FULL, formatSize: '12″', rpm: '33', discCount: '2', genres: 'Rock; Progressive Rock' }).ok).toBe(true);
    expect(state().records[0]).toMatchObject(FULL);
  });

  it('updateRecord: nicht genannte Felder (undefined) bleiben, leere Werte löschen das Feld', () => {
    state().addRecord(FULL);
    const id = state().records[0].id;
    // Nur Album geändert: alles andere bleibt, auch die neuen Felder.
    expect(state().updateRecord(id, { album: 'The Wall (Remaster)' }).ok).toBe(true);
    expect(state().records[0]).toMatchObject({ ...FULL, album: 'The Wall (Remaster)' });
    // Leere Werte entfernen die Felder.
    state().updateRecord(id, { lpNumber: '', formatSize: '', rpm: null, discCount: '', genres: [], styles: [], mbReleaseId: null });
    const { lpNumber, formatSize, rpm, discCount, genres, styles, mbReleaseId, ...kept } = state().records[0];
    expect([lpNumber, formatSize, rpm, discCount, genres, styles, mbReleaseId]).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(kept).toMatchObject({ artist: 'Pink Floyd', album: 'The Wall (Remaster)', year: 1979 });
  });

  it('updateRecord: ungültige neue Felder werden abgewiesen, nichts ändert sich', () => {
    state().addRecord(FULL);
    const id = state().records[0].id;
    expect(state().updateRecord(id, { rpm: 12 })).toEqual({ ok: false, error: { code: 'bad-rpm' } });
    expect(state().updateRecord(id, { discCount: 0 })).toEqual({ ok: false, error: { code: 'bad-disc-count' } });
    expect(state().records[0]).toMatchObject(FULL);
  });

  it('das Cover einer Platte: nur der eigene lokale Verweis wird übernommen', () => {
    state().addRecord({ artist: 'A', album: 'B' });
    const id = state().records[0].id;
    expect(state().updateRecord(id, { coverUrl: `coda-cover:${id}#v1` }).ok).toBe(true);
    expect(state().records[0].coverUrl).toBe(`coda-cover:${id}#v1`);
    expect(state().updateRecord(id, { coverUrl: 'coda-cover:rec_anderer#v1' }).ok).toBe(false);
    // Verweis bleibt bei weiteren Änderungen erhalten.
    state().updateRecord(id, { album: 'C' });
    expect(state().records[0].coverUrl).toBe(`coda-cover:${id}#v1`);
    // Leer entfernt das Cover.
    state().updateRecord(id, { coverUrl: '' });
    expect(state().records[0].coverUrl).toBeUndefined();
  });

  it('die Verknüpfung (linkedAlbumKey) bleibt bei Änderungen, bis sie geleert wird', () => {
    state().addRecord({ artist: 'A', album: 'B', linkedAlbumKey: 'k' });
    const id = state().records[0].id;
    state().updateRecord(id, { album: 'B2' });
    expect(state().records[0].linkedAlbumKey).toBe('k');
    state().updateRecord(id, { linkedAlbumKey: '' });
    expect(state().records[0].linkedAlbumKey).toBeUndefined();
  });
});

describe('Persistenz und Backup mit den neuen Feldern', () => {
  it('Store-Version bleibt 6', () => {
    expect(STORE_VERSION).toBe(6);
  });

  it('Sicherung: Export -> Import bringt alle neuen Felder zurück (Round-Trip)', () => {
    state().addRecord(FULL);
    state().addRecord({ artist: 'Minimal', album: 'Eintrag' });
    const before = state().records;
    const parsed = parseBackup(serializeBackup(buildBackup()));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      useCodaStore.setState({ records: [] });
      applyBackup(parsed.state);
      expect(state().records).toEqual(before);
      expect(toPersistedState(state()).records).toEqual(before);
    }
  });

  it('beim Laden und beim Backup-Import werden kaputte neue Felder bereinigt', () => {
    const dirty = {
      id: 'rec_1',
      artist: 'A',
      album: 'B',
      format: 'vinyl',
      addedAt: '2026-01-01T00:00:00.000Z',
      lpNumber: 'x'.repeat(50),
      rpm: 99,
      discCount: -3,
      genres: ['Rock', 'rock', 7],
      mbReleaseId: 'kaputt',
    };
    const expected = { id: 'rec_1', artist: 'A', album: 'B', format: 'vinyl', addedAt: '2026-01-01T00:00:00.000Z', lpNumber: 'x'.repeat(20), genres: ['Rock'] };
    expect(reconcilePersisted({ records: [dirty] }).records).toEqual([expected]);
    const backup = buildBackup();
    const parsed = parseBackup(JSON.stringify({ ...backup, state: { ...backup.state, records: [dirty] } }));
    expect(parsed.ok && parsed.state.records).toEqual([expected]);
  });

  it('Altbestand ohne neue Felder lädt unverändert (keine Migration, keine Standardwerte)', () => {
    const old = { id: 'rec_old', artist: 'A', album: 'B', format: 'cd', addedAt: '2026-01-01T00:00:00.000Z' };
    expect(reconcilePersisted({ records: [old] }).records).toEqual([old]);
  });
});
