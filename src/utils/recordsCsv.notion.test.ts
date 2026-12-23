import { afterEach, describe, expect, it } from 'vitest';
import { setActiveLocale } from '../i18n';
import type { CollectionRecord } from '../types/music';
import {
  MAX_CSV_ROWS,
  extractYear,
  mapCsvHeader,
  parseRecordsCsv,
  planCsvImport,
  recordsTemplateCsv,
  recordsToCsv,
} from './recordsCsv';
import type { CsvParseResult } from './recordsCsv';

afterEach(() => setActiveLocale('de'));

const ok = (result: CsvParseResult) => {
  if (!result.ok) {
    throw new Error(`Parser-Fehler: ${result.error}`);
  }
  return result;
};

const rec = (id: string, overrides: Partial<CollectionRecord> = {}): CollectionRecord => ({
  id,
  artist: `Artist ${id}`,
  album: `Album ${id}`,
  format: 'vinyl',
  addedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

/** Ein Notion-Export (Komma getrennt, "Format" ist die Größe, Mehrfachwerte mit ", ", COVER und eine Relation). */
const NOTION = [
  `"LP Nr.",Titel,Interpret,Label,LP's,Format,RPM,Veröffentlichung,Genre,Stil,Notiz,COVER,Songs (Relation)`,
  `12,The Dark Side of the Moon,Pink Floyd,Harvest,1,12″,33,"March 1, 1973","Rock, Progressive Rock","Konzeptalbum, Psychedelic",Erstpressung,https://example.test/c.jpg,"Money (https://notion.so/x)"`,
  `A-07,Discovery,Daft Punk,Virgin,2,12″,33 1/3,2001-03-12,Electronic;House,French House,,,`,
  `3,Blue Monday,New Order,Factory,1,7″,45,1983,Synth-pop,,,,`,
].join('\n');

describe('Notion-Export einlesen', () => {
  const parsed = ok(parseRecordsCsv(NOTION));

  it('erkennt LP-Nr, Titel/Album, Interpret, Label, LP\'s, Format, RPM, Veröffentlichung, Genre, Stil und Notiz', () => {
    expect(parsed.delimiter).toBe(',');
    expect(parsed.columns.map((c) => c.field)).toEqual([
      'lpNumber',
      'album',
      'artist',
      'label',
      'discCount',
      'format',
      'rpm',
      'year',
      'genres',
      'styles',
      'notes',
    ]);
  });

  it('COVER und Relationen werden ignoriert und gemeldet', () => {
    expect(parsed.unknownColumns).toEqual(['COVER', 'Songs (Relation)']);
    expect(parsed.rows.every((row) => row.record && !('coverUrl' in row.record))).toBe(true);
  });

  it('Format 12″ ist die Größe (formatSize), die Art bleibt Vinyl; 7″ ist (wie die Vinyl-Kennzeichnung) eine Single', () => {
    const [first, second, third] = parsed.rows.map((row) => row.record);
    expect(first).toMatchObject({ format: 'vinyl', formatSize: '12"' });
    expect(second).toMatchObject({ format: 'vinyl', formatSize: '12"' });
    expect(third).toMatchObject({ format: 'single', formatSize: '7"' });
  });

  it('Mehrfachwerte mit Komma oder Semikolon; Datum wird zum Jahr; "33 1/3" wird 33', () => {
    const [first, second] = parsed.rows.map((row) => row.record);
    expect(first).toMatchObject({
      lpNumber: '12',
      artist: 'Pink Floyd',
      album: 'The Dark Side of the Moon',
      year: 1973,
      rpm: 33,
      discCount: 1,
      genres: ['Rock', 'Progressive Rock'],
      styles: ['Konzeptalbum', 'Psychedelic'],
      notes: 'Erstpressung',
    });
    expect(second).toMatchObject({ lpNumber: 'A-07', year: 2001, rpm: 33, discCount: 2, genres: ['Electronic', 'House'] });
  });

  it('extractYear nimmt die erste Jahreszahl aus Datumsangaben', () => {
    expect(extractYear('12. März 1973')).toBe('1973');
    expect(extractYear('1973')).toBe('1973');
    expect(extractYear('o. J.')).toBe('o. J.');
    expect(extractYear(undefined)).toBeUndefined();
  });
});

describe('Kopfzeilen-Zuordnung Deutsch und Englisch', () => {
  it('deutsche Überschriften', () => {
    const mapping = mapCsvHeader(['LP-Nr', 'Künstler', 'Album', 'Jahr', 'Label', 'Format', 'Größe', 'RPM', "LP's", 'Genre', 'Stil', 'Notiz']);
    expect(mapping.fields).toEqual(['lpNumber', 'artist', 'album', 'year', 'label', 'format', 'formatSize', 'rpm', 'discCount', 'genres', 'styles', 'notes']);
    expect(mapping.unknown).toEqual([]);
  });

  it('englische Überschriften, beliebige Groß-/Kleinschreibung, Satzzeichen und Reihenfolge', () => {
    const mapping = mapCsvHeader(['NOTES', 'style', 'GENRE', 'Discs', 'rpm', 'Size', 'Format', 'label', 'Year', 'title', 'artist', 'LP No.']);
    expect(mapping.fields).toEqual(['notes', 'styles', 'genres', 'discCount', 'rpm', 'formatSize', 'format', 'label', 'year', 'album', 'artist', 'lpNumber']);
    expect(mapCsvHeader(['Interpret', 'Titel', 'lp nr', 'Veröffentlichung', 'Stile', 'Größe']).fields).toEqual([
      'artist',
      'album',
      'lpNumber',
      'year',
      'styles',
      'formatSize',
    ]);
  });

  it('eine doppelte Überschrift gilt nur einmal, die Wiederholung wird gemeldet', () => {
    const mapping = mapCsvHeader(['Künstler', 'Artist', 'Album']);
    expect(mapping.fields).toEqual(['artist', null, 'album']);
    expect(mapping.unknown).toEqual(['Artist']);
  });
});

describe('Größe über eine eigene Spalte und Art in "Format"', () => {
  it('"Größe" hat Vorrang vor einer Größe in "Format"; die Art in "Format" bleibt erhalten', () => {
    const parsed = ok(parseRecordsCsv('Künstler;Album;Format;Größe\nA;B;CD;12″\nC;D;12″;10″\nE;F;EP;7″\n'));
    const [cd, both, ep] = parsed.rows.map((row) => row.record);
    expect(cd).toMatchObject({ format: 'cd', formatSize: '12"' });
    expect(both).toMatchObject({ format: 'vinyl', formatSize: '10"' });
    expect(ep).toMatchObject({ format: 'ep', formatSize: '7"' });
  });

  it('ungültige RPM und LP-Anzahl machen nur diese Zeile fehlerhaft', () => {
    const parsed = ok(parseRecordsCsv("Künstler;Album;RPM;LP's\nA;B;16;1\nC;D;33;0\nE;F;45;2\n"));
    expect(parsed.rows.map((row) => row.error?.code ?? 'ok')).toEqual(['bad-rpm', 'bad-disc-count', 'ok']);
  });
});

describe('Round-Trip mit den neuen Feldern', () => {
  const full: CollectionRecord = rec('1', {
    artist: 'Pink Floyd',
    album: 'The Wall',
    year: 1979,
    label: 'Harvest',
    notes: 'Doppel-LP; "Erstpressung"',
    lpNumber: 'A-07',
    formatSize: '12"',
    rpm: 33,
    discCount: 2,
    genres: ['Rock', 'Progressive Rock'],
    styles: ['Konzeptalbum'],
  });
  const single = rec('2', { artist: 'New Order', album: 'Blue Monday', format: 'single', formatSize: '7"', rpm: 45, lpNumber: '10' });
  const minimal = rec('3', { artist: 'Daft Punk', album: 'Discovery', format: 'cd' });

  const strip = ({ id: _id, addedAt: _addedAt, ...rest }: CollectionRecord) => rest;

  it('Export -> Import ergibt dieselben Einträge, auch auf Englisch', () => {
    for (const locale of ['de', 'en'] as const) {
      setActiveLocale(locale);
      const csv = recordsToCsv([full, single, minimal]);
      const parsed = ok(parseRecordsCsv(csv));
      expect(parsed.unknownColumns).toEqual([]);
      // Reihenfolge: nach LP-Nr natürlich ("10", "A-07"), dann ohne Nummer.
      expect(parsed.rows.map((row) => row.record)).toEqual([single, full, minimal].map(strip));
    }
  });

  it('die Größe steht im Export mit ″ (keine verdoppelten Anführungszeichen) und kommt als 12" zurück', () => {
    const csv = recordsToCsv([full]);
    expect(csv).toContain(';12″;');
    expect(csv).not.toContain('""12');
  });

  it('Genre-Listen mit Komma im Export: ", " getrennt, ohne dass das Trennzeichen kollidiert', () => {
    const line = recordsToCsv([full]).split('\r\n')[1];
    expect(line).toContain('Rock, Progressive Rock');
    const parsed = ok(parseRecordsCsv(recordsToCsv([full])));
    expect(parsed.rows[0].record?.genres).toEqual(['Rock', 'Progressive Rock']);
  });

  it('Formelschutz gilt auch für die neuen Spalten und wird beim Import zurückgenommen', () => {
    const evil = rec('4', { lpNumber: '=1+1', genres: ['@evil'], styles: ['-x'], notes: '+1' });
    const csv = recordsToCsv([evil]);
    const cells = csv.split('\r\n')[1];
    expect(cells.startsWith("'=1+1;")).toBe(true);
    expect(cells).toContain("'@evil");
    const parsed = ok(parseRecordsCsv(csv));
    expect(parsed.rows[0].record).toMatchObject({ lpNumber: '=1+1', genres: ['@evil'], styles: ['-x'], notes: '+1' });
  });

  it('die Vorlage enthält alle Spalten und lässt sich selbst importieren', () => {
    const parsed = ok(parseRecordsCsv(recordsTemplateCsv()));
    expect(parsed.columns).toHaveLength(12);
    expect(parsed.rows.every((row) => row.record !== null)).toBe(true);
    expect(parsed.rows[0].record).toMatchObject({ lpNumber: '1', formatSize: '12"', rpm: 33, discCount: 1 });
    expect(parsed.rows[0].record?.genres?.length).toBeGreaterThan(1);
  });
});

describe('bisherige Regeln bleiben: Dubletten, Limits', () => {
  it('Dubletten über Künstler + Album (normalisiert), auch in der Datei; Bestand wird nie überschrieben', () => {
    const parsed = ok(
      parseRecordsCsv('LP-Nr;Künstler;Album;Genre\n1;Sigur Rós;Ágætis byrjun;Post-Rock\n2;sigur ros;AGÆTIS BYRJUN;x\n3;Neu;Album;Rock\n'),
    );
    const plan = planCsvImport(parsed.rows, [rec('x', { artist: 'Neu', album: 'ALBUM' })]);
    expect(plan.add.map((r) => r.lpNumber)).toEqual(['1']);
    expect(plan.duplicates).toBe(2);
  });

  it('Limits: mehr als 20.000 Zeilen und zu große Datei werden abgelehnt, Pflichtspalten fehlen', () => {
    const rows = Array.from({ length: MAX_CSV_ROWS + 1 }, (_, i) => `A${i};B${i}`).join('\n');
    expect(parseRecordsCsv(`Künstler;Album\n${rows}`)).toEqual({ ok: false, error: 'too-many-rows' });
    expect(parseRecordsCsv(`${'x'.repeat(5 * 1024 * 1024 + 1)}`)).toEqual({ ok: false, error: 'too-large' });
    expect(parseRecordsCsv('LP-Nr;Genre\n1;Rock\n')).toEqual({ ok: false, error: 'missing-columns', missing: ['artist', 'album'] });
  });
});
