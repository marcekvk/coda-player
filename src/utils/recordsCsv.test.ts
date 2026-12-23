import { afterEach, describe, expect, it } from 'vitest';
import { setActiveLocale } from '../i18n';
import type { CollectionRecord } from '../types/music';
import {
  CSV_BOM,
  MAX_CSV_ROWS,
  classifyCsvRows,
  csvCell,
  decodeCsvBytes,
  detectDelimiter,
  escapeFormula,
  mapCsvHeader,
  parseCsv,
  parseRecordsCsv,
  planCsvImport,
  recordsTemplateCsv,
  recordsToCsv,
  unescapeFormula,
} from './recordsCsv';
import type { CsvParseResult } from './recordsCsv';

afterEach(() => setActiveLocale('de'));

const rec = (id: string, overrides: Partial<CollectionRecord> = {}): CollectionRecord => ({
  id,
  artist: `Artist ${id}`,
  album: `Album ${id}`,
  format: 'vinyl',
  addedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const ok = (result: CsvParseResult) => {
  if (!result.ok) {
    throw new Error(`Parser-Fehler: ${result.error}`);
  }
  return result;
};

describe('detectDelimiter', () => {
  it('erkennt Semikolon, Komma und Tabulator aus der Kopfzeile', () => {
    expect(detectDelimiter('Künstler;Album;Jahr\nA;B;1999')).toBe(';');
    expect(detectDelimiter('Artist,Album,Year\nA,B,1999')).toBe(',');
    expect(detectDelimiter('Artist\tAlbum\tYear\nA\tB\t1999')).toBe('\t');
  });
  it('zählt nur außerhalb von Anführungszeichen und nur die Kopfzeile', () => {
    expect(detectDelimiter('"Artist, Band";Album\nA,B,C,D,E')).toBe(';');
  });
  it('Standard ist Semikolon (leer, eine Spalte, Gleichstand); BOM und Leerzeilen davor stören nicht', () => {
    expect(detectDelimiter('')).toBe(';');
    expect(detectDelimiter('Album\nA')).toBe(';');
    expect(detectDelimiter('a;b,c')).toBe(';');
    expect(detectDelimiter(`${CSV_BOM}\n\nArtist,Album`)).toBe(',');
  });
});

describe('parseCsv', () => {
  it('Felder mit Anführungszeichen: Trennzeichen, verdoppelte Anführungszeichen und Zeilenumbrüche im Feld', () => {
    const rows = parseCsv('a;"b;c";"d ""x"" e"\n"zeile\numbruch";2;3', ';');
    expect(rows.map((r) => r.cells)).toEqual([
      ['a', 'b;c', 'd "x" e'],
      ['zeile\numbruch', '2', '3'],
    ]);
  });
  it('Zeilenenden LF, CRLF und CR; Zeilennummern zählen echte Zeilen der Datei (auch mit Umbruch im Feld)', () => {
    expect(parseCsv('a;b\r\nc;d\re;f\n', ';').map((r) => [r.line, ...r.cells])).toEqual([
      [1, 'a', 'b'],
      [2, 'c', 'd'],
      [3, 'e', 'f'],
    ]);
    const rows = parseCsv('h1;h2\n"x\ny";z\nnext;row', ';');
    expect(rows.map((r) => r.line)).toEqual([1, 2, 4]);
  });
  it('BOM wird ignoriert; leere Zeilen (auch ";;;") werden übersprungen; letzte Zeile ohne Zeilenende zählt', () => {
    expect(parseCsv(`${CSV_BOM}a;b\n\n;;\n  ;  \nc;d`, ';').map((r) => r.cells)).toEqual([['a', 'b'], ['c', 'd']]);
  });
  it('Randfälle: leeres Feld am Ende, Anführungszeichen mitten im Feld bleiben, offenes Anführungszeichen läuft bis zum Ende', () => {
    expect(parseCsv('a;b;', ';')[0].cells).toEqual(['a', 'b', '']);
    expect(parseCsv('5" Single;x', ';')[0].cells).toEqual(['5" Single', 'x']);
    expect(parseCsv('a;"offen\nweiter', ';')[0].cells).toEqual(['a', 'offen\nweiter']);
  });
  it('Tabulator und Komma als Trennzeichen', () => {
    expect(parseCsv('a\tb,c\td', '\t')[0].cells).toEqual(['a', 'b,c', 'd']);
    expect(parseCsv('a,"b,c",d', ',')[0].cells).toEqual(['a', 'b,c', 'd']);
  });
});

describe('Kopfzeilen-Zuordnung (Deutsch und Englisch)', () => {
  it('erkennt alle Namen, egal ob klein/groß und mit Randleerzeichen, in beliebiger Reihenfolge', () => {
    const mapping = mapCsvHeader([' KÜNSTLER ', 'title', 'Jahr', 'LABEL', 'format ', 'Notiz']);
    expect(mapping.fields).toEqual(['artist', 'album', 'year', 'label', 'format', 'notes']);
    expect(mapCsvHeader(['Notes', 'Format', 'Label', 'Year', 'Album', 'Artist']).fields).toEqual([
      'notes', 'format', 'label', 'year', 'album', 'artist',
    ]);
    expect(mapCsvHeader(['Kuenstler', 'Album']).fields).toEqual(['artist', 'album']);
    expect(mapCsvHeader([`${CSV_BOM}Künstler`]).fields).toEqual(['artist']);
  });
  it('unbekannte Spalten werden ignoriert und gemeldet; eine zweite Spalte desselben Feldes ebenso', () => {
    const mapping = mapCsvHeader(['Künstler', 'Album', 'Preis', 'Artist', '', 'Zustand']);
    expect(mapping.fields).toEqual(['artist', 'album', null, null, null, null]);
    expect(mapping.unknown).toEqual(['Preis', 'Artist', 'Zustand']);
    expect(mapping.recognized.map((c) => c.field)).toEqual(['artist', 'album']);
  });
});

describe('parseRecordsCsv: Validierung und Datenzeilen', () => {
  it('liest eine deutsche Datei mit allen Spalten', () => {
    const result = ok(
      parseRecordsCsv(
        `${CSV_BOM}Künstler;Album;Jahr;Label;Format;Notiz\r\nPink Floyd;The Wall;1979;Harvest;LP;Erstpressung\r\nDaft Punk;Discovery;2001;Virgin;CD;\r\n`,
      ),
    );
    expect(result.delimiter).toBe(';');
    expect(result.rows.map((r) => r.record)).toEqual([
      { artist: 'Pink Floyd', album: 'The Wall', year: 1979, label: 'Harvest', format: 'vinyl', notes: 'Erstpressung' },
      { artist: 'Daft Punk', album: 'Discovery', year: 2001, label: 'Virgin', format: 'cd' },
    ]);
  });
  it('liest eine englische Komma-Datei in anderer Reihenfolge und mit unbekannten Spalten', () => {
    const result = ok(parseRecordsCsv('Album,Price,Artist,Year\nDiscovery,9,Daft Punk,2001\n'));
    expect(result.delimiter).toBe(',');
    expect(result.unknownColumns).toEqual(['Price']);
    expect(result.rows[0].record).toEqual({ artist: 'Daft Punk', album: 'Discovery', year: 2001, format: 'vinyl' });
  });
  it('Pflichtspalten fehlen: Ablehnung der Datei mit den fehlenden Spalten', () => {
    expect(parseRecordsCsv('Album;Jahr\nA;1999')).toEqual({ ok: false, error: 'missing-columns', missing: ['artist'] });
    expect(parseRecordsCsv('Jahr;Label\n1999;x')).toEqual({ ok: false, error: 'missing-columns', missing: ['artist', 'album'] });
  });
  it('leere Datei oder nur Leerzeilen = "empty"; nur eine Kopfzeile ist gültig ohne Zeilen', () => {
    expect(parseRecordsCsv('')).toEqual({ ok: false, error: 'empty' });
    expect(parseRecordsCsv(`${CSV_BOM}\n\n  \n`)).toEqual({ ok: false, error: 'empty' });
    expect(ok(parseRecordsCsv('Künstler;Album\n')).rows).toEqual([]);
  });
  it('fehlerhafte Zeilen: Zeilennummer und Grund, die übrigen laufen weiter', () => {
    const result = ok(
      parseRecordsCsv(
        [
          'Künstler;Album;Jahr;Format',
          'A;B;1999;LP', // 2 ok
          ';B;1999;LP', // 3 Künstler fehlt
          'A;;1999;LP', // 4 Album fehlt
          'A;B2;19x9;LP', // 5 Jahr
          'A;B3;1999;Tonband', // 6 Format
          `${'x'.repeat(201)};B4;1999;LP`, // 7 zu lang
          'A;B5;2000;CD', // 8 ok
        ].join('\n'),
      ),
    );
    expect(result.rows.map((r) => [r.line, r.record ? 'ok' : r.error?.code])).toEqual([
      [2, 'ok'], [3, 'artist-required'], [4, 'album-required'], [5, 'bad-year'], [6, 'bad-format'], [7, 'too-long'], [8, 'ok'],
    ]);
    expect(result.rows[5].error).toEqual({ code: 'too-long', field: 'artist' });
  });
  it('Zeilennummern bleiben mit Umbrüchen in Feldern und Leerzeilen richtig', () => {
    const result = ok(parseRecordsCsv('Künstler;Album;Notiz\nA;B;"zwei\nZeilen"\n\n;X;\nC;D;'));
    expect(result.rows.map((r) => r.line)).toEqual([2, 5, 6]);
    expect(result.rows[0].record?.notes).toBe('zwei\nZeilen');
    expect(result.rows[1].error).toEqual({ code: 'artist-required' });
  });
  it('zu kurze Zeilen (fehlende Zellen) und zu lange (zusätzliche Zellen) sind kein Fehler', () => {
    const result = ok(parseRecordsCsv('Künstler;Album;Jahr\nA;B\nC;D;1999;übrig;noch mehr'));
    expect(result.rows.map((r) => r.record)).toEqual([
      { artist: 'A', album: 'B', format: 'vinyl' },
      { artist: 'C', album: 'D', year: 1999, format: 'vinyl' },
    ]);
  });
});

describe('Eingabeschutz (Limits)', () => {
  it('mehr als 20.000 Datenzeilen = Ablehnung; genau 20.000 sind erlaubt', () => {
    const header = 'Künstler;Album\n';
    const body = (n: number) => Array.from({ length: n }, (_, i) => `A${i};B${i}`).join('\n');
    expect(parseRecordsCsv(header + body(MAX_CSV_ROWS + 1))).toEqual({ ok: false, error: 'too-many-rows' });
    const exact = ok(parseRecordsCsv(header + body(MAX_CSV_ROWS)));
    expect(exact.rows).toHaveLength(MAX_CSV_ROWS);
  });
  it('mehr als 5 MB = Ablehnung (in Byte, nicht in Zeichen)', () => {
    expect(parseRecordsCsv('Künstler;Album\n' + 'x'.repeat(5 * 1024 * 1024))).toEqual({ ok: false, error: 'too-large' });
    // 2,2 Mio. Umlaute sind 4,4 MB als Zeichen-Länge, aber über 4,4 MB in UTF-8? -> hier 2,7 Mio.: 5,4 MB
    expect(parseRecordsCsv('Künstler;Album\n' + 'ä'.repeat(2_700_000))).toEqual({ ok: false, error: 'too-large' });
    expect(parseRecordsCsv('Künstler;Album\n' + 'ä'.repeat(100)).ok).toBe(true);
  });
  it('Felder bis 200 Zeichen ok, darüber Zeilenfehler', () => {
    const result = ok(parseRecordsCsv(`Künstler;Album;Notiz\nA;B;${'n'.repeat(200)}\nA;C;${'n'.repeat(201)}`));
    expect(result.rows[0].record?.notes).toHaveLength(200);
    expect(result.rows[1].error).toEqual({ code: 'too-long', field: 'notes' });
  });
});

describe('Import-Plan: Dubletten und Fehler', () => {
  const parse = (text: string) => ok(parseRecordsCsv(text)).rows;

  it('neue Zeilen werden hinzugefügt, ungültige gemeldet, der Import läuft trotzdem', () => {
    const plan = planCsvImport(parse('Künstler;Album\nA;B\n;kaputt\nC;D'), []);
    expect(plan.add.map((r) => r.album)).toEqual(['B', 'D']);
    expect(plan.invalid).toEqual([{ line: 3, error: { code: 'artist-required' } }]);
    expect(plan.duplicates).toBe(0);
  });

  it('Dublette = gleicher Künstler+Album normalisiert (Groß-/Kleinschreibung, Akzente, Leerraum), egal welches Format/Jahr', () => {
    const existing = [rec('r1', { artist: 'Sigur Rós', album: 'Ágætis byrjun', year: 1999 })];
    const plan = planCsvImport(parse('Künstler;Album;Jahr;Format\nSIGUR ROS ;  ágætis   byrjun;2000;CD\nAndere;Platte;2001;LP'), existing);
    expect(plan.duplicates).toBe(1);
    expect(plan.add.map((r) => r.artist)).toEqual(['Andere']);
  });

  it('Dubletten innerhalb der Datei: nur die erste Zeile zählt, die weiteren werden übersprungen', () => {
    const plan = planCsvImport(parse('Künstler;Album\nA;B\na;b\nA;B\nC;D'), []);
    expect(plan.add.map((r) => `${r.artist}/${r.album}`)).toEqual(['A/B', 'C/D']);
    expect(plan.duplicates).toBe(2);
  });

  it('vorhandene Einträge werden nie überschrieben oder verändert', () => {
    const existing = [rec('r1', { artist: 'A', album: 'B', notes: 'alt' })];
    const snapshot = JSON.stringify(existing);
    const plan = planCsvImport(parse('Künstler;Album;Notiz\nA;B;neu'), existing);
    expect(plan.add).toEqual([]);
    expect(JSON.stringify(existing)).toBe(snapshot);
  });

  it('ein fehlerhafter Dublettenkandidat zählt als fehlerhaft, nicht als Dublette', () => {
    const existing = [rec('r1', { artist: 'A', album: 'B' })];
    const plan = planCsvImport(parse('Künstler;Album;Jahr\nA;B;abc'), existing);
    expect(plan.invalid).toHaveLength(1);
    expect(plan.duplicates).toBe(0);
  });

  it('classifyCsvRows gibt je Zeile new/duplicate/invalid (gleiche Regel wie der Plan)', () => {
    const rows = parse('Künstler;Album\nA;B\nA;B\n;x\nC;D');
    expect(classifyCsvRows(rows, [])).toEqual(['new', 'duplicate', 'invalid', 'new']);
    expect(classifyCsvRows(rows, [rec('r', { artist: 'c', album: 'd' })])).toEqual(['new', 'duplicate', 'invalid', 'duplicate']);
  });
});

describe('Export: Format, Formelschutz, Vorlage', () => {
  it('beginnt mit BOM, Semikolon-getrennt, CRLF, Kopfzeile der aktiven Sprache, sortiert nach Künstler und Album', () => {
    const csv = recordsToCsv([
      rec('2', { artist: 'Zappa', album: 'Joe', year: 1979, label: 'Zappa Records', format: 'cassette', notes: 'Notiz' }),
      rec('1', { artist: 'Abba', album: 'Arrival', format: 'ep' }),
    ]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv.split('\r\n')).toEqual([
      `${CSV_BOM}LP-Nr;Künstler;Album;Jahr;Label;Format;Größe;RPM;LP's;Genre;Stil;Notiz`,
      ';Abba;Arrival;;;EP;;;;;;',
      ';Zappa;Joe;1979;Zappa Records;Kassette;;;;;;Notiz',
      '',
    ]);
    setActiveLocale('en');
    expect(recordsToCsv([rec('1', { format: 'cassette' })]).split('\r\n').slice(0, 2)).toEqual([
      `${CSV_BOM}LP no.;Artist;Album;Year;Label;Format;Size;RPM;Discs;Genre;Style;Notes`,
      ';Artist 1;Album 1;;;Cassette;;;;;;',
    ]);
  });

  it('Formel-Injektion: Zellen mit = + - @ am Anfang bekommen ein Apostroph (nur Export)', () => {
    for (const evil of ['=1+1', '+49 123', '-2+3', '@SUM(A1)', '=HYPERLINK("http://x.test")']) {
      expect(escapeFormula(evil)).toBe(`'${evil}`);
    }
    for (const harmless of ['Abba', 'a=b', '1999', '', "'x", ' =x']) {
      expect(escapeFormula(harmless)).toBe(harmless);
    }
    const csv = recordsToCsv([rec('1', { artist: '=cmd|\' /C calc\'!A0', album: '@evil', label: '+1', notes: '-1' })]);
    const line = csv.split('\r\n')[1];
    expect(line).toBe(`;'=cmd|' /C calc'!A0;'@evil;;'+1;Vinyl;;;;;;'-1`);
    // jede Zelle beginnt nicht mit einem Formelzeichen
    for (const cell of parseCsv(csv, ';')[1].cells) {
      expect(/^[=+\-@]/.test(cell)).toBe(false);
    }
  });

  it('Anführungszeichen nur, wenn nötig: Semikolon, Anführungszeichen, Zeilenumbruch', () => {
    expect(csvCell('einfach')).toBe('einfach');
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('sie sagte "hi"')).toBe('"sie sagte ""hi"""');
    expect(csvCell('zwei\nzeilen')).toBe('"zwei\nzeilen"');
    expect(csvCell('a,b')).toBe('a,b');
    expect(csvCell('=a;b')).toBe('"\'=a;b"');
  });

  it('unescapeFormula ist das Gegenstück (nur Apostroph vor = + - @)', () => {
    expect(unescapeFormula("'=1+1")).toBe('=1+1');
    expect(unescapeFormula("'+/-")).toBe('+/-');
    expect(unescapeFormula("'Abba")).toBe("'Abba");
    expect(unescapeFormula('=x')).toBe('=x');
  });

  it('Vorlage: Kopfzeile und zwei Beispielzeilen, lässt sich selbst importieren', () => {
    const csv = recordsTemplateCsv();
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(`${CSV_BOM}LP-Nr;Künstler;Album;Jahr;Label;Format;Größe;RPM;LP's;Genre;Stil;Notiz`);
    const parsed = ok(parseRecordsCsv(csv));
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows.every((r) => r.record !== null)).toBe(true);
    expect(parsed.unknownColumns).toEqual([]);
    setActiveLocale('en');
    expect(recordsTemplateCsv().split('\r\n')[0]).toBe(`${CSV_BOM}LP no.;Artist;Album;Year;Label;Format;Size;RPM;Discs;Genre;Style;Notes`);
  });
});

describe('Round-Trip: Export -> Import ergibt dieselben Einträge', () => {
  const content = (record: { artist: string; album: string; year?: number; label?: string; format: string; notes?: string }) => ({
    artist: record.artist, album: record.album, year: record.year, label: record.label, format: record.format, notes: record.notes,
  });

  const samples: CollectionRecord[] = [
    rec('1', { artist: 'Pink Floyd', album: 'The Dark Side of the Moon', year: 1973, label: 'Harvest', format: 'vinyl', notes: 'Erstpressung' }),
    rec('2', { artist: 'Sigur Rós', album: 'Ágætis byrjun', year: 1999, format: 'cd' }),
    rec('3', { artist: 'AC/DC', album: 'Back in Black', format: 'single' }),
    rec('4', { artist: 'Semikolon; Band', album: 'Mit "Anführungszeichen"', notes: 'Zeile eins\nZeile zwei', format: 'ep' }),
    rec('5', { artist: '+/-', album: '=Gleich', label: '-Minus', notes: '@Anruf', format: 'cassette' }),
    rec('6', { artist: 'Ünïcödé 日本語', album: 'Ωmega ♥', format: 'other' }),
    rec('7', { artist: 'Mit Komma, im Namen', album: 'Album, mit Komma', year: 2020, label: 'L', notes: 'n' }),
  ];

  it('de: gleiche Inhalte nach dem Zurücklesen', () => {
    const parsed = ok(parseRecordsCsv(recordsToCsv(samples)));
    expect(parsed.rows.every((r) => r.record !== null)).toBe(true);
    const back = parsed.rows.map((r) => r.record!);
    const expected = [...samples].sort((a, b) => a.artist.localeCompare(b.artist, 'de', { sensitivity: 'base' }));
    expect(back.map(content).sort((a, b) => a.artist.localeCompare(b.artist))).toEqual(
      expected.map(content).sort((a, b) => a.artist.localeCompare(b.artist)),
    );
  });

  it('en: dasselbe mit englischer Kopfzeile und Formatnamen', () => {
    setActiveLocale('en');
    const back = ok(parseRecordsCsv(recordsToCsv(samples))).rows.map((r) => r.record!);
    expect(back).toHaveLength(samples.length);
    const byArtist = new Map(back.map((r) => [r.artist, r] as const));
    for (const original of samples) {
      expect(content(byArtist.get(original.artist)!)).toEqual(content(original));
    }
  });

  it('zweiter Import desselben Exports: alles Dubletten, nichts neu', () => {
    const parsed = ok(parseRecordsCsv(recordsToCsv(samples)));
    const plan = planCsvImport(parsed.rows, samples);
    expect(plan.add).toEqual([]);
    expect(plan.duplicates).toBe(samples.length);
  });
});

describe('decodeCsvBytes', () => {
  it('UTF-8 (mit und ohne BOM)', () => {
    const bytes = new TextEncoder().encode('Künstler;Album');
    expect(decodeCsvBytes(bytes)).toBe('Künstler;Album');
    expect(decodeCsvBytes(new TextEncoder().encode(`${CSV_BOM}Künstler`))).toBe('Künstler'); // BOM wird beim Dekodieren entfernt
    expect(decodeCsvBytes(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)).toBe('Künstler;Album');
  });
  it('Windows-1252 (Excel) als Rückfall: Umlaute bleiben erhalten', () => {
    // "Künstler;Café" in Windows-1252: ü = 0xFC, é = 0xE9
    const bytes = new Uint8Array([0x4b, 0xfc, 0x6e, 0x73, 0x74, 0x6c, 0x65, 0x72, 0x3b, 0x43, 0x61, 0x66, 0xe9]);
    expect(decodeCsvBytes(bytes)).toBe('Künstler;Café');
  });
});
