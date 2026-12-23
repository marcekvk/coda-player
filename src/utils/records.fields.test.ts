import { afterEach, describe, expect, it } from 'vitest';
import { setActiveLocale } from '../i18n';
import type { CollectionRecord } from '../types/music';
import {
  KNOWN_GENRES,
  collectTagSuggestions,
  compareLpNumbers,
  filterRecords,
  isFormatSizeText,
  isOwnCoverRef,
  normalizeFormatSize,
  normalizeRecordInput,
  normalizeTags,
  sanitizeMbReleaseId,
  sanitizeRecords,
  sortRecords,
} from './records';

afterEach(() => setActiveLocale('de'));

const rec = (id: string, overrides: Partial<CollectionRecord> = {}): CollectionRecord => ({
  id,
  artist: `Artist ${id}`,
  album: `Album ${id}`,
  format: 'vinyl',
  addedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const MB = '5b11f4ce-a62d-471e-81fc-a69a8278c7da';

describe('neue Felder: normalizeRecordInput', () => {
  it('übernimmt LP-Nummer, Größe, RPM, LP-Anzahl, Genre, Stil und MusicBrainz-ID; Größe wird vereinheitlicht', () => {
    const result = normalizeRecordInput({
      artist: 'A',
      album: 'B',
      lpNumber: ' A-07 ',
      formatSize: '12″',
      rpm: '33',
      discCount: '2',
      genres: ['Rock', 'Pop'],
      styles: 'Prog; Konzeptalbum',
      mbReleaseId: MB.toUpperCase(),
    });
    expect(result).toEqual({
      ok: true,
      value: {
        artist: 'A',
        album: 'B',
        format: 'vinyl',
        lpNumber: 'A-07',
        formatSize: '12"',
        rpm: 33,
        discCount: 2,
        genres: ['Rock', 'Pop'],
        styles: ['Prog', 'Konzeptalbum'],
        mbReleaseId: MB,
      },
    });
  });

  it('alle neuen Felder sind optional: leer, null und [] entfallen, es gibt keine erfundenen Standardwerte', () => {
    expect(
      normalizeRecordInput({ artist: 'A', album: 'B', lpNumber: '', formatSize: ' ', rpm: null, discCount: '', genres: [], styles: '', mbReleaseId: null }),
    ).toEqual({ ok: true, value: { artist: 'A', album: 'B', format: 'vinyl' } });
  });

  it('RPM: nur 33, 45, 78; auch "33 1/3 U/min" und "45 rpm"', () => {
    const rpm = (value: number | string) => normalizeRecordInput({ artist: 'A', album: 'B', rpm: value });
    expect(rpm(45)).toMatchObject({ ok: true, value: { rpm: 45 } });
    expect(rpm('33 1/3 U/min')).toMatchObject({ ok: true, value: { rpm: 33 } });
    expect(rpm('45 rpm')).toMatchObject({ ok: true, value: { rpm: 45 } });
    expect(rpm('78')).toMatchObject({ ok: true, value: { rpm: 78 } });
    for (const bad of [12, '16', '133', 'schnell', 0]) {
      expect(rpm(bad)).toEqual({ ok: false, error: { code: 'bad-rpm' } });
    }
  });

  it('LP-Anzahl: positive ganze Zahl bis 99', () => {
    const count = (value: number | string) => normalizeRecordInput({ artist: 'A', album: 'B', discCount: value });
    expect(count(3)).toMatchObject({ ok: true, value: { discCount: 3 } });
    expect(count('2.0')).toMatchObject({ ok: true, value: { discCount: 2 } });
    for (const bad of [0, -1, 100, '1,5', 'zwei']) {
      expect(count(bad)).toEqual({ ok: false, error: { code: 'bad-disc-count' } });
    }
  });

  it('LP-Nummer und Größe: bis 20 Zeichen, länger ist ein Fehler (nichts wird still gekürzt)', () => {
    expect(normalizeRecordInput({ artist: 'A', album: 'B', lpNumber: '1'.repeat(20) }).ok).toBe(true);
    expect(normalizeRecordInput({ artist: 'A', album: 'B', lpNumber: '1'.repeat(21) })).toEqual({
      ok: false,
      error: { code: 'too-long', field: 'lpNumber' },
    });
    expect(normalizeRecordInput({ artist: 'A', album: 'B', formatSize: 'x'.repeat(21) })).toEqual({
      ok: false,
      error: { code: 'too-long', field: 'formatSize' },
    });
  });

  it('Größe: Zoll-Schreibweisen werden zu 12", 10", 7"; Freitext bleibt Freitext', () => {
    for (const text of ['12"', '12″', '12 inch', '12 Zoll', '12', '12 IN']) {
      expect(normalizeFormatSize(text)).toBe('12"');
    }
    expect(normalizeFormatSize('7″')).toBe('7"');
    expect(normalizeFormatSize('Maxi')).toBe('Maxi');
    expect(normalizeFormatSize('  ')).toBe('');
    expect(isFormatSizeText('10″')).toBe(true);
    expect(isFormatSizeText('45')).toBe(false); // 45 ist eine Drehzahl, keine Größe
    expect(isFormatSizeText('Vinyl')).toBe(false);
  });

  it('Größe und Format sind getrennte Angaben: Größe verändert die Vinyl-Art nicht', () => {
    expect(normalizeRecordInput({ artist: 'A', album: 'B', format: 'cd', formatSize: '12"' })).toMatchObject({
      ok: true,
      value: { format: 'cd', formatSize: '12"' },
    });
  });

  it('Genre und Stil: getrimmt, auf 40 Zeichen gekürzt, ohne Doppelte (ohne Groß-/Kleinschreibung), höchstens 20', () => {
    expect(normalizeTags('Rock, rock ;  Pop\nJazz|')).toEqual(['Rock', 'Pop', 'Jazz']);
    expect(normalizeTags(['Café', 'Cafe', ' ', 'x'.repeat(60)])).toEqual(['Café', 'x'.repeat(40)]);
    expect(normalizeTags(Array.from({ length: 30 }, (_, i) => `G${i}`))).toHaveLength(20);
    expect(normalizeTags(42)).toEqual([]);
  });

  it('MusicBrainz-ID: nur eine UUID', () => {
    expect(sanitizeMbReleaseId(MB)).toBe(MB);
    expect(sanitizeMbReleaseId('abc')).toBeUndefined();
    expect(sanitizeMbReleaseId(5)).toBeUndefined();
  });

  it('lokales Cover: nur der eigene Verweis (Platten-ID), nie Data-URL oder fremde ID', () => {
    expect(isOwnCoverRef('coda-cover:rec_1#abc', 'rec_1')).toBe(true);
    expect(isOwnCoverRef('coda-cover:rec_2#abc', 'rec_1')).toBe(false);
    expect(isOwnCoverRef('coda-cover:rec_10#abc', 'rec_1')).toBe(false);
    expect(normalizeRecordInput({ artist: 'A', album: 'B', coverUrl: 'coda-cover:rec_1#a' }, 'rec_1')).toMatchObject({
      ok: true,
      value: { coverUrl: 'coda-cover:rec_1#a' },
    });
    for (const bad of ['coda-cover:rec_1#a', 'data:image/png;base64,AAAA', 'javascript:alert(1)']) {
      expect(normalizeRecordInput({ artist: 'A', album: 'B', coverUrl: bad })).toEqual({ ok: false, error: { code: 'bad-cover' } });
    }
  });
});

describe('neue Felder: sanitizeRecords (Laden und Backup-Import)', () => {
  it('bereinigt jedes neue Feld und lässt Ungültiges weg; Altbestand ohne neue Felder bleibt unverändert', () => {
    const old = { id: 'old', artist: 'A', album: 'B', format: 'cd', addedAt: '2026-01-01T00:00:00.000Z' };
    const dirty = {
      id: 'rec_1',
      artist: 'A',
      album: 'B',
      format: 'vinyl',
      addedAt: '2026-01-01T00:00:00.000Z',
      lpNumber: ` ${'9'.repeat(30)}`,
      formatSize: '10 inch',
      rpm: 99,
      discCount: 0,
      genres: ['Rock', 'rock', 5, '', 'Pop'],
      styles: 'kein Array',
      mbReleaseId: 'kaputt',
      coverUrl: 'coda-cover:rec_999#x',
      unbekannt: 'wird nicht übernommen',
    };
    const [first, second] = sanitizeRecords([old, dirty]);
    expect(first).toEqual(old);
    expect(second).toEqual({
      id: 'rec_1',
      artist: 'A',
      album: 'B',
      format: 'vinyl',
      addedAt: '2026-01-01T00:00:00.000Z',
      lpNumber: '9'.repeat(20),
      formatSize: '10"',
      genres: ['Rock', 'Pop'],
    });
  });

  it('behält gültige Felder und den eigenen Cover-Verweis', () => {
    const good: CollectionRecord = {
      ...rec('rec_1'),
      lpNumber: 'A-07',
      formatSize: '7"',
      rpm: 45,
      discCount: 2,
      genres: ['Rock'],
      styles: ['Prog'],
      mbReleaseId: MB,
      coverUrl: 'coda-cover:rec_1#v1',
    };
    expect(sanitizeRecords([good])).toEqual([good]);
  });
});

describe('Sortierung nach LP-Nummer (natürlich) und Suche', () => {
  const lp = (id: string, lpNumber?: string, extra: Partial<CollectionRecord> = {}) =>
    rec(id, { ...(lpNumber === undefined ? {} : { lpNumber }), ...extra });

  it('"2" steht vor "10", "A-07" vor "A-10"; Einträge ohne Nummer zuletzt (dann nach Künstler)', () => {
    const sorted = sortRecords([lp('c', '10'), lp('d'), lp('a', '2'), lp('e', 'A-10'), lp('b', 'A-07'), lp('f', '1')]);
    expect(sorted.map((r) => r.lpNumber ?? '–')).toEqual(['1', '2', '10', 'A-07', 'A-10', '–']);
    expect(compareLpNumbers('2', '10')).toBeLessThan(0);
    expect(compareLpNumbers(undefined, '1')).toBeGreaterThan(0);
    expect(compareLpNumbers(undefined, undefined)).toBe(0);
  });

  it('ohne LP-Nummern entspricht die Standardsortierung der alten (Künstler, Album)', () => {
    const records = [rec('z', { artist: 'Zappa' }), rec('a', { artist: 'abba' }), rec('b', { artist: 'Abba', album: 'Zzz' })];
    expect(sortRecords(records).map((r) => r.id)).toEqual(sortRecords(records, 'artist').map((r) => r.id));
  });

  it('Schlüssel Künstler, Album, Jahr (ohne Jahr zuletzt)', () => {
    const records = [
      rec('1', { artist: 'B', album: 'Y', year: 1990 }),
      rec('2', { artist: 'A', album: 'Z' }),
      rec('3', { artist: 'C', album: 'X', year: 1970 }),
    ];
    expect(sortRecords(records, 'artist').map((r) => r.id)).toEqual(['2', '1', '3']);
    expect(sortRecords(records, 'album').map((r) => r.id)).toEqual(['3', '1', '2']);
    expect(sortRecords(records, 'year').map((r) => r.id)).toEqual(['3', '1', '2']);
  });

  it('Suche über LP-Nummer, Genre und Stil (ohne Groß-/Kleinschreibung und Akzente)', () => {
    const records = [
      rec('1', { lpNumber: 'A-07', genres: ['Électro'] }),
      rec('2', { styles: ['Krautrock'] }),
      rec('3', { label: 'Harvest' }),
    ];
    expect(filterRecords(records, 'a-07').map((r) => r.id)).toEqual(['1']);
    expect(filterRecords(records, 'electro').map((r) => r.id)).toEqual(['1']);
    expect(filterRecords(records, 'KRAUT').map((r) => r.id)).toEqual(['2']);
    expect(filterRecords(records, 'harvest').map((r) => r.id)).toEqual(['3']);
  });
});

describe('collectTagSuggestions', () => {
  it('Häufigkeit zuerst, dann Grundstock und Zusatz; ohne Doppelte und ohne bereits Gewähltes', () => {
    const records = [
      rec('1', { genres: ['Dub', 'Rock'] }),
      rec('2', { genres: ['dub'] }),
      rec('3', { genres: ['Dub', 'Krautrock'] }),
    ];
    const list = collectTagSuggestions(records, 'genres', ['Shoegaze', 'rock'], ['Krautrock']);
    expect(list[0]).toBe('Dub');
    expect(list[1]).toBe('Rock');
    // Zusatzwerte (frisch geholt) stehen vor dem Grundstock.
    expect(list.indexOf('Shoegaze')).toBe(2);
    expect(list).not.toContain('Krautrock');
    expect(list).toContain('Shoegaze');
    expect(list.filter((g) => g.toLowerCase() === 'rock')).toHaveLength(1);
    // Der Grundstock ist dabei, soweit er nicht schon vorkommt.
    expect(KNOWN_GENRES.every((g) => list.some((x) => x.toLowerCase() === g.toLowerCase()))).toBe(true);
  });

  it('Stile haben keinen Grundstock: nur vorhandene Werte und Zusatz', () => {
    expect(collectTagSuggestions([rec('1', { styles: ['Prog'] })], 'styles', ['Doom'])).toEqual(['Prog', 'Doom']);
    expect(collectTagSuggestions([], 'styles')).toEqual([]);
  });
});
