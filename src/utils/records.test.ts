import { afterEach, describe, expect, it } from 'vitest';
import { setActiveLocale } from '../i18n';
import type { CollectionRecord } from '../types/music';
import {
  MAX_RECORD_FIELD_LENGTH,
  compareRecords,
  filterRecords,
  findVinylRecord,
  isVinylFormat,
  normalizeRecordInput,
  parseRecordFormat,
  recordMatchKey,
  recordMatchText,
  sanitizeCoverUrl,
  sanitizeRecords,
  sortRecords,
  vinylIndex,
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

describe('normalizeRecordInput', () => {
  it('trimmt, übernimmt Pflichtfelder und lässt leere optionale Felder weg; Standardformat ist Vinyl', () => {
    const result = normalizeRecordInput({ artist: '  Pink Floyd ', album: ' The Wall', year: '', label: ' ', notes: '' });
    expect(result).toEqual({ ok: true, value: { artist: 'Pink Floyd', album: 'The Wall', format: 'vinyl' } });
  });

  it('übernimmt Jahr (Zahl oder Text), Label, Format und Notiz', () => {
    expect(normalizeRecordInput({ artist: 'A', album: 'B', year: 1979, label: 'Harvest', format: 'EP', notes: 'Erstpressung' })).toEqual({
      ok: true,
      value: { artist: 'A', album: 'B', year: 1979, label: 'Harvest', format: 'ep', notes: 'Erstpressung' },
    });
    expect(normalizeRecordInput({ artist: 'A', album: 'B', year: ' 1999 ' })).toMatchObject({ ok: true, value: { year: 1999 } });
  });

  it('Künstler und Album sind Pflicht', () => {
    expect(normalizeRecordInput({ artist: ' ', album: 'B' })).toEqual({ ok: false, error: { code: 'artist-required' } });
    expect(normalizeRecordInput({ artist: 'A', album: '' })).toEqual({ ok: false, error: { code: 'album-required' } });
    expect(normalizeRecordInput({})).toEqual({ ok: false, error: { code: 'artist-required' } });
  });

  it('Jahr: vierstellig und 1850 bis 2100, sonst Fehler', () => {
    for (const year of ['99', '19999', 'abc', '1849', '2101', '19 99', -1999, 1999.5]) {
      expect(normalizeRecordInput({ artist: 'A', album: 'B', year })).toEqual({ ok: false, error: { code: 'bad-year' } });
    }
    expect(normalizeRecordInput({ artist: 'A', album: 'B', year: '1850' }).ok).toBe(true);
    expect(normalizeRecordInput({ artist: 'A', album: 'B', year: '2100' }).ok).toBe(true);
  });

  it('Zeichenlimit 200 je Feld: genau 200 ist erlaubt, 201 ein Fehler mit Feldname (nichts wird gekürzt)', () => {
    const ok = 'x'.repeat(MAX_RECORD_FIELD_LENGTH);
    expect(normalizeRecordInput({ artist: ok, album: ok, label: ok, notes: ok }).ok).toBe(true);
    const long = ok + 'x';
    expect(normalizeRecordInput({ artist: long, album: 'B' })).toEqual({ ok: false, error: { code: 'too-long', field: 'artist' } });
    expect(normalizeRecordInput({ artist: 'A', album: long })).toEqual({ ok: false, error: { code: 'too-long', field: 'album' } });
    expect(normalizeRecordInput({ artist: 'A', album: 'B', label: long })).toEqual({ ok: false, error: { code: 'too-long', field: 'label' } });
    expect(normalizeRecordInput({ artist: 'A', album: 'B', notes: long })).toEqual({ ok: false, error: { code: 'too-long', field: 'notes' } });
  });

  it('Format: unbekannt = Fehler, leer = Vinyl', () => {
    expect(normalizeRecordInput({ artist: 'A', album: 'B', format: 'Hologramm' })).toEqual({ ok: false, error: { code: 'bad-format' } });
    expect(normalizeRecordInput({ artist: 'A', album: 'B', format: '  ' })).toMatchObject({ ok: true, value: { format: 'vinyl' } });
  });

  it('Cover: nur http(s) oder leer; alles andere ist ein Fehler', () => {
    expect(normalizeRecordInput({ artist: 'A', album: 'B', coverUrl: 'https://x.test/c.jpg' })).toMatchObject({
      ok: true,
      value: { coverUrl: 'https://x.test/c.jpg' },
    });
    expect(normalizeRecordInput({ artist: 'A', album: 'B', coverUrl: '' }).ok).toBe(true);
    for (const coverUrl of ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'ftp://x.test/a.png', 'kein link', '//x.test/a.png']) {
      expect(normalizeRecordInput({ artist: 'A', album: 'B', coverUrl })).toEqual({ ok: false, error: { code: 'bad-cover' } });
    }
  });

  it('Verknüpfung (linkedAlbumKey) wird übernommen', () => {
    expect(normalizeRecordInput({ artist: 'A', album: 'B', linkedAlbumKey: 'a\u0000b' })).toMatchObject({
      ok: true,
      value: { linkedAlbumKey: 'a\u0000b' },
    });
  });
});

describe('parseRecordFormat / sanitizeCoverUrl', () => {
  it('erkennt deutsche und englische Namen ohne Groß-/Kleinschreibung', () => {
    const expected: Record<string, string> = {
      Vinyl: 'vinyl', LP: 'vinyl', schallplatte: 'vinyl', Single: 'single', '7"': 'single', EP: 'ep', Kassette: 'cassette',
      Cassette: 'cassette', MC: 'cassette', CD: 'cd', Sonstiges: 'other', Other: 'other',
    };
    for (const [text, format] of Object.entries(expected)) {
      expect(parseRecordFormat(text), text).toBe(format);
    }
  });
  it('mehrteilige Angaben: das erste erkennbare Wort entscheidet; Unbekanntes ist null', () => {
    expect(parseRecordFormat('Vinyl, LP, Album')).toBe('vinyl');
    expect(parseRecordFormat('Tonband')).toBeNull();
  });
  it('Cover-Adressen: nur http und https', () => {
    expect(sanitizeCoverUrl('http://a.test/x')).toBe('http://a.test/x');
    expect(sanitizeCoverUrl('  https://a.test/x ')).toBe('https://a.test/x');
    expect(sanitizeCoverUrl('file:///x.png')).toBeUndefined();
    expect(sanitizeCoverUrl(42)).toBeUndefined();
    expect(sanitizeCoverUrl('https://a.test/' + 'x'.repeat(2000))).toBeUndefined();
  });
});

describe('sanitizeRecords (Laden und Sicherung)', () => {
  it('Nichtlisten und kaputte Einträge fallen weg, gültige bleiben', () => {
    expect(sanitizeRecords(undefined)).toEqual([]);
    expect(sanitizeRecords('x')).toEqual([]);
    const result = sanitizeRecords([
      rec('r1'),
      null,
      'text',
      [],
      { id: '', artist: 'A', album: 'B' },
      { id: 'r2', artist: '', album: 'B' },
      { id: 'r3', artist: 'A', album: '   ' },
      rec('r1', { artist: 'Doppelte ID' }),
    ]);
    expect(result.map((r) => r.id)).toEqual(['r1']);
  });

  it('prüft Felder: kaputtes Jahr, Format, Cover und Datum werden bereinigt, lange Texte gekürzt', () => {
    const [result] = sanitizeRecords([
      { id: 'r1', artist: 'A'.repeat(300), album: 'B', year: 12, format: 'xyz', coverUrl: 'javascript:1', addedAt: 'kein Datum', label: 5 },
    ]);
    expect(result.artist).toHaveLength(MAX_RECORD_FIELD_LENGTH);
    expect(result.year).toBeUndefined();
    expect(result.format).toBe('vinyl');
    expect(result.coverUrl).toBeUndefined();
    expect(result.label).toBeUndefined();
    expect(Number.isNaN(new Date(result.addedAt).getTime())).toBe(false);
  });

  it('ändert gültige Einträge nicht', () => {
    const full = rec('r1', { year: 1973, label: 'Harvest', notes: 'x', coverUrl: 'https://a.test/c.png', linkedAlbumKey: 'k', format: 'cd' });
    expect(sanitizeRecords([full])).toEqual([full]);
  });
});

describe('Sortierung und Suche', () => {
  it('nach Künstler, dann Album (ohne Groß-/Kleinschreibung und Akzente), dann Jahr', () => {
    const list = [
      rec('1', { artist: 'Zappa', album: 'Joe' }),
      rec('2', { artist: 'abba', album: 'Waterloo' }),
      rec('3', { artist: 'Abba', album: 'Arrival' }),
      rec('4', { artist: 'Édith Piaf', album: 'La vie' }),
      rec('5', { artist: 'Abba', album: 'Arrival', year: 1976 }),
    ];
    expect(sortRecords(list).map((r) => r.id)).toEqual(['3', '5', '2', '4', '1']);
    expect(list.map((r) => r.id)).toEqual(['1', '2', '3', '4', '5']); // Eingabe unverändert
    expect(compareRecords(list[1], list[1])).toBe(0);
  });

  it('filterRecords: Künstler, Album, Label, Jahr, Notiz; normalisiert; leer = alle', () => {
    const list = [
      rec('1', { artist: 'Sigur Rós', album: 'Ágætis byrjun', year: 1999, label: 'Smekkleysa' }),
      rec('2', { artist: 'Abba', album: 'Arrival', notes: 'signiert' }),
    ];
    expect(filterRecords(list, 'ROS').map((r) => r.id)).toEqual(['1']);
    expect(filterRecords(list, 'agaetis')).toEqual([]);
    expect(filterRecords(list, 'agætis').map((r) => r.id)).toEqual(['1']);
    expect(filterRecords(list, 'smekk').map((r) => r.id)).toEqual(['1']);
    expect(filterRecords(list, '1999').map((r) => r.id)).toEqual(['1']);
    expect(filterRecords(list, 'Signiert').map((r) => r.id)).toEqual(['2']);
    expect(filterRecords(list, '  ')).toHaveLength(2);
    expect(filterRecords(list, 'gibt es nicht')).toEqual([]);
  });
});

describe('Vinyl-Kennzeichnung: Match-Regeln', () => {
  const album = (artist: string, title: string, key = `${artist}\u0000${title}`) => ({ key, artist, title });
  const index = (...records: CollectionRecord[]) => vinylIndex(records);

  it('Vinyl, Single und EP kennzeichnen; Kassette, CD und Sonstiges nicht', () => {
    expect(isVinylFormat('vinyl') && isVinylFormat('single') && isVinylFormat('ep')).toBe(true);
    for (const format of ['cassette', 'cd', 'other'] as const) {
      expect(isVinylFormat(format)).toBe(false);
      expect(findVinylRecord(index(rec('r', { artist: 'A', album: 'B', format })), album('A', 'B'))).toBeUndefined();
    }
    for (const format of ['vinyl', 'single', 'ep'] as const) {
      expect(findVinylRecord(index(rec('r', { artist: 'A', album: 'B', format })), album('A', 'B'))?.id).toBe('r');
    }
  });

  it('Groß-/Kleinschreibung und Randleerzeichen sind egal', () => {
    const idx = index(rec('r', { artist: '  PINK floyd ', album: 'the WALL' }));
    expect(findVinylRecord(idx, album('Pink Floyd', 'The Wall'))?.id).toBe('r');
  });

  it('Akzente sind egal', () => {
    const idx = index(rec('r', { artist: 'Sigur Ros', album: 'Agaetis byrjun' }));
    expect(findVinylRecord(idx, album('Sigur Rós', 'Ágaetis byrjun'))?.id).toBe('r');
    expect(findVinylRecord(index(rec('r', { artist: 'Beyoncé', album: 'Lemonade' })), album('Beyonce', 'LEMONADE'))?.id).toBe('r');
  });

  it('Sonderzeichen: typografische Apostrophe, Striche und mehrfache Leerzeichen werden vereinheitlicht, / und & bleiben', () => {
    expect(findVinylRecord(index(rec('r', { artist: "Guns N' Roses", album: 'Appetite for Destruction' })), album('Guns N’ Roses', 'Appetite for Destruction'))?.id).toBe('r');
    expect(findVinylRecord(index(rec('r', { artist: 'AC/DC', album: 'Back in Black' })), album('AC/DC', 'Back  in   Black'))?.id).toBe('r');
    expect(findVinylRecord(index(rec('r', { artist: 'Simon & Garfunkel', album: 'Bridge Over Troubled Water' })), album('Simon & Garfunkel', 'Bridge Over Troubled Water'))?.id).toBe('r');
    expect(findVinylRecord(index(rec('r', { artist: 'Portishead', album: 'Roseland NYC – Live' })), album('Portishead', 'Roseland NYC - Live'))?.id).toBe('r');
    // verschiedene Zeichen bleiben verschieden
    expect(findVinylRecord(index(rec('r', { artist: 'AC/DC', album: 'Back in Black' })), album('ACDC', 'Back in Black'))).toBeUndefined();
  });

  it('Künstler UND Album müssen passen; ein anderes Album oder ein anderer Künstler kennzeichnet nicht', () => {
    const idx = index(rec('r', { artist: 'Adele', album: '21' }));
    expect(findVinylRecord(idx, album('Adele', '25'))).toBeUndefined();
    expect(findVinylRecord(idx, album('Adele Bloom', '21'))).toBeUndefined();
    expect(findVinylRecord(idx, album('', '21'))).toBeUndefined();
  });

  it('eine ausdrückliche Verknüpfung (linkedAlbumKey) kennzeichnet auch bei abweichenden Namen', () => {
    const idx = index(rec('r', { artist: 'Anderer Name', album: 'Anderes Album', linkedAlbumKey: 'k1' }));
    expect(findVinylRecord(idx, album('A', 'B', 'k1'))?.id).toBe('r');
    expect(findVinylRecord(idx, album('A', 'B', 'k2'))).toBeUndefined();
  });

  it('"Ohne Album" bekommt nie eine Kennzeichnung', () => {
    const idx = index(rec('r', { artist: '', album: '' }), rec('s', { artist: 'A', album: 'B', linkedAlbumKey: 'no-album' }));
    expect(findVinylRecord(idx, { key: 'no-album', artist: '', title: 'Ohne Album', isNoAlbum: true })).toBeUndefined();
  });

  it('bei mehreren Treffern gilt der erste; der Index wird je Array gemerkt', () => {
    const list = [rec('r1', { artist: 'A', album: 'B' }), rec('r2', { artist: 'a', album: 'b', format: 'ep' })];
    expect(findVinylRecord(vinylIndex(list), album('A', 'B'))?.id).toBe('r1');
    expect(vinylIndex(list)).toBe(vinylIndex(list));
    expect(vinylIndex([...list])).not.toBe(vinylIndex(list));
  });

  it('recordMatchText / recordMatchKey sind stabil', () => {
    expect(recordMatchText('  Édith   Piaf ')).toBe('edith piaf');
    expect(recordMatchKey('A', 'B')).toBe('a\u0000b');
  });
});
