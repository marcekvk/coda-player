import { t } from '../i18n';
import type { MessageKey } from '../i18n';
import type { CollectionRecord, RecordFormat } from '../types/music';
import { isFormatSizeText, normalizeRecordInput, parseRecordFormat, recordMatchKey, sortRecords } from './records';
import type { NormalizedRecord, RecordInputError } from './records';

/**
 * CSV-Import und -Export der Plattensammlung (reine Funktionen).
 *
 * Entscheidungen:
 *  - Export und Vorlage: UTF-8 mit BOM, Trennzeichen Semikolon (Excel-Standard im deutschsprachigen Raum), Zeilenende
 *    CRLF. Der Import erkennt Semikolon, Komma und Tabulator selbst.
 *  - Spalten (Kopfzeile, Deutsch und Englisch, ohne Groß-/Kleinschreibung, Akzente, Satz- und Leerzeichen, Reihenfolge
 *    egal): LP-Nr, Künstler/Interpret/Artist, Album/Titel/Title, Jahr/Veröffentlichung/Year, Label, Format, Größe/Size,
 *    RPM, LP's/Discs, Genre, Stil/Style, Notiz/Notes. Pflicht: Künstler und Album. Notion-Export: "COVER" und
 *    Relationen werden nicht importiert (sie stehen in der Meldung "ignoriert"); Mehrfachwerte (Genre, Stil) trennt
 *    Komma oder Semikolon, geschrieben werden sie mit ", ".
 *  - Format: Die Spalte "Format" nimmt die Art (Vinyl, Single, EP, CD …) ODER, wie in Notion, die Größe (12″, 10″, 7″). Eine
 *    Größe landet in `formatSize` (Art bleibt Vinyl, bzw. Single bei 7″, wie die Vinyl-Kennzeichnung es kennt); eine eigene
 *    Spalte "Größe" hat Vorrang. Der Export schreibt Art und Größe getrennt (Größe mit ″, damit Anführungszeichen
 *    im CSV nicht verdoppelt werden müssen).
 *  - Eingabeschutz: höchstens 5 MB und 20.000 Datenzeilen, Felder bis 200 Zeichen.
 *  - Formel-Injektion: Der Export setzt vor Zellen, die mit = + - @ beginnen, ein Apostroph; der Import nimmt dieses
 *    Apostroph wieder weg, damit ein Export beim Import dieselben Einträge ergibt (Round-Trip).
 *  - Dubletten: gleicher Künstler + Album (normalisiert, siehe `recordMatchKey`) wird übersprungen, auch innerhalb
 *    derselben Datei; vorhandene Einträge werden nie überschrieben.
 */

export const MAX_CSV_BYTES = 5 * 1024 * 1024;
export const MAX_CSV_ROWS = 20_000;
export const CSV_BOM = '﻿';

export type CsvDelimiter = ';' | ',' | '\t';
const DELIMITERS: readonly CsvDelimiter[] = [';', ',', '\t'];

export type RecordCsvField =
  | 'lpNumber'
  | 'artist'
  | 'album'
  | 'year'
  | 'label'
  | 'format'
  | 'formatSize'
  | 'rpm'
  | 'discCount'
  | 'genres'
  | 'styles'
  | 'notes';
/** Spaltenreihenfolge von Export und Vorlage. */
const FIELDS: readonly RecordCsvField[] = [
  'lpNumber',
  'artist',
  'album',
  'year',
  'label',
  'format',
  'formatSize',
  'rpm',
  'discCount',
  'genres',
  'styles',
  'notes',
];

/**
 * Erlaubte Kopfzeilen-Namen in Kompaktform (klein, ohne Akzente, ß = ss, nur Buchstaben und Ziffern: "LP-Nr." = `lpnr`,
 * "LP's" = `lps`); `kuenstler` und `kunstler` für Tastaturen ohne Umlaut.
 */
const HEADER_ALIASES: Record<string, RecordCsvField> = {
  lpnr: 'lpNumber',
  lpnummer: 'lpNumber',
  lpno: 'lpNumber',
  lpnumber: 'lpNumber',
  nr: 'lpNumber',
  nummer: 'lpNumber',
  no: 'lpNumber',
  number: 'lpNumber',
  kunstler: 'artist',
  kuenstler: 'artist',
  interpret: 'artist',
  interpretin: 'artist',
  artist: 'artist',
  album: 'album',
  title: 'album',
  titel: 'album',
  jahr: 'year',
  year: 'year',
  veroffentlichung: 'year',
  veroeffentlichung: 'year',
  erscheinungsjahr: 'year',
  releaseyear: 'year',
  release: 'year',
  label: 'label',
  format: 'format',
  grosse: 'formatSize',
  groesse: 'formatSize',
  size: 'formatSize',
  formatsize: 'formatSize',
  rpm: 'rpm',
  upm: 'rpm',
  lps: 'discCount',
  discs: 'discCount',
  disccount: 'discCount',
  anzahl: 'discCount',
  genre: 'genres',
  genres: 'genres',
  stil: 'styles',
  stile: 'styles',
  style: 'styles',
  styles: 'styles',
  notiz: 'notes',
  notizen: 'notes',
  notes: 'notes',
  note: 'notes',
};

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

export const stripBom = (text: string): string => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/**
 * Trennzeichen aus der Kopfzeile (außerhalb von Anführungszeichen): das häufigste von `;`, `,` und Tabulator;
 * bei Gleichstand oder ohne Treffer `;`.
 */
export function detectDelimiter(text: string): CsvDelimiter {
  const counts = new Map<CsvDelimiter, number>(DELIMITERS.map((d) => [d, 0]));
  let inQuotes = false;
  for (const char of stripBom(text)) {
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (char === '\n' || char === '\r') {
        if ([...counts.values()].some((count) => count > 0)) {
          break;
        }
        continue; // Leerzeilen vor der Kopfzeile überspringen
      }
      if ((DELIMITERS as readonly string[]).includes(char)) {
        counts.set(char as CsvDelimiter, (counts.get(char as CsvDelimiter) ?? 0) + 1);
      }
    }
  }
  let best: CsvDelimiter = ';';
  let bestCount = counts.get(';') ?? 0;
  for (const delimiter of DELIMITERS) {
    const count = counts.get(delimiter) ?? 0;
    if (count > bestCount) {
      best = delimiter;
      bestCount = count;
    }
  }
  return best;
}

export interface CsvLine {
  /** Zeilennummer in der Datei (1-basiert) der ersten Zeile des Datensatzes (die Kopfzeile ist Zeile 1). */
  line: number;
  cells: string[];
}

/**
 * Zerlegt CSV-Text (RFC 4180 mit Toleranz): Felder in Anführungszeichen dürfen Trennzeichen und Zeilenumbrüche
 * enthalten, `""` ist ein Anführungszeichen; Zeilenenden LF, CRLF und CR. Ein BOM am Anfang wird ignoriert,
 * völlig leere Zeilen werden übersprungen. Die Zeilennummer zählt echte Zeilen der Datei.
 */
export function parseCsv(text: string, delimiter: CsvDelimiter): CsvLine[] {
  const source = stripBom(text);
  const rows: CsvLine[] = [];
  let cells: string[] = [];
  let cell = '';
  let inQuotes = false;
  let line = 1;
  let rowLine = 1;

  const endCell = () => {
    cells.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    // Leere Zeilen (auch `;;;`, wie Tabellenprogramme sie schreiben) zählen nicht.
    if (cells.some((value) => value.trim() !== '')) {
      rows.push({ line: rowLine, cells });
    }
    cells = [];
  };

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (char === '\n') {
          line += 1;
        } else if (char === '\r' && source[i + 1] !== '\n') {
          line += 1;
        }
        cell += char;
      }
      continue;
    }
    if (char === '"' && cell === '') {
      inQuotes = true;
    } else if (char === delimiter) {
      endCell();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') {
        i += 1;
      }
      endRow();
      line += 1;
      rowLine = line;
    } else {
      cell += char;
    }
  }
  if (cell !== '' || cells.length > 0 || inQuotes) {
    endRow();
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Kopfzeile und Zeilen auswerten
// ---------------------------------------------------------------------------

/** Kopfzeilen-Name vergleichbar machen: klein, ohne Akzente (ß = ss), ohne BOM, nur Buchstaben und Ziffern. */
const headerKey = (header: string): string =>
  stripBom(header)
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '');

export interface CsvColumnMapping {
  /** Je Spalte der Datei: das Feld oder `null` (unbekannt oder doppelt). */
  fields: (RecordCsvField | null)[];
  recognized: { header: string; field: RecordCsvField }[];
  /** Kopfzeilen-Namen, die nicht zugeordnet wurden (unbekannt oder Wiederholung eines Feldes), ohne leere Namen. */
  unknown: string[];
}

export function mapCsvHeader(headers: readonly string[]): CsvColumnMapping {
  const used = new Set<RecordCsvField>();
  const fields: (RecordCsvField | null)[] = [];
  const recognized: CsvColumnMapping['recognized'] = [];
  const unknown: string[] = [];
  for (const header of headers) {
    const field = HEADER_ALIASES[headerKey(header)];
    if (field !== undefined && !used.has(field)) {
      used.add(field);
      fields.push(field);
      recognized.push({ header: header.trim(), field });
    } else {
      fields.push(null);
      if (header.trim() !== '') {
        unknown.push(header.trim());
      }
    }
  }
  return { fields, recognized, unknown };
}

/** Das Apostroph, das der Export vor Formelzeichen setzt, wieder entfernen (Gegenstück zu `escapeFormula`). */
export function unescapeFormula(value: string): string {
  return /^'[=+\-@]/.test(value) ? value.slice(1) : value;
}

export type CsvFatalError = 'empty' | 'too-large' | 'too-many-rows' | 'missing-columns';

export interface CsvRow {
  /** Zeilennummer in der Datei (1-basiert, die Kopfzeile ist Zeile 1). */
  line: number;
  record: NormalizedRecord | null;
  error?: RecordInputError;
}

export type CsvParseResult =
  | { ok: false; error: CsvFatalError; /** Bei `missing-columns`: die fehlenden Pflichtspalten. */ missing?: RecordCsvField[] }
  | {
      ok: true;
      delimiter: CsvDelimiter;
      columns: CsvColumnMapping['recognized'];
      unknownColumns: string[];
      rows: CsvRow[];
    };

/**
 * Dekodiert die Bytes einer CSV-Datei: UTF-8 (mit oder ohne BOM); ist die Datei kein gültiges UTF-8, gilt Windows-1252
 * (der Standard von Excel in Deutschland bei "CSV (Trennzeichen-getrennt)"), damit Umlaute nicht zerstört werden.
 */
export function decodeCsvBytes(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(view);
  } catch {
    return new TextDecoder('windows-1252').decode(view);
  }
}

/** UTF-8-Größe eines Textes in Byte. */
export const utf8Bytes = (text: string): number => new TextEncoder().encode(text).length;

/**
 * Jahr aus einer Datumsangabe ("1973", "12. März 1973", "1973-03-12", "March 12, 1973"): eine vierstellige Zahl von 1850
 * bis 2100 darin. Ohne passende Zahl bleibt der Text, wie er ist (dann meldet die Prüfung "Jahr ungültig").
 */
export function extractYear(value: string | undefined): string | undefined {
  if (value === undefined || /^\d{4}$/.test(value.trim())) {
    return value;
  }
  const match = /(?<!\d)(18[5-9]\d|19\d{2}|20\d{2}|2100)(?!\d)/.exec(value);
  return match ? match[1] : value;
}

/**
 * Liest den Text einer CSV-Datei: Trennzeichen erkennen, Kopfzeile den Feldern zuordnen, jede Datenzeile prüfen.
 * Fehlerhafte Zeilen brechen nichts ab, sie stehen mit Zeilennummer und Grund in `rows` (`record: null`).
 * Ganze Datei abgelehnt wird nur bei: leer, größer als 5 MB, mehr als 20.000 Datenzeilen oder fehlenden
 * Pflichtspalten (Künstler, Album).
 */
export function parseRecordsCsv(text: string): CsvParseResult {
  // Grob vorab (UTF-16-Länge ≤ Bytes ≤ 3 × Länge), um riesige Texte gar nicht erst zu kodieren.
  if (text.length > MAX_CSV_BYTES || (text.length * 3 > MAX_CSV_BYTES && utf8Bytes(text) > MAX_CSV_BYTES)) {
    return { ok: false, error: 'too-large' };
  }
  const delimiter = detectDelimiter(text);
  const lines = parseCsv(text, delimiter);
  if (lines.length === 0) {
    return { ok: false, error: 'empty' };
  }
  const [header, ...dataLines] = lines;
  const mapping = mapCsvHeader(header.cells);
  const missing = (['artist', 'album'] as const).filter((field) => !mapping.fields.includes(field));
  if (missing.length > 0) {
    return { ok: false, error: 'missing-columns', missing };
  }
  if (dataLines.length > MAX_CSV_ROWS) {
    return { ok: false, error: 'too-many-rows' };
  }
  const rows: CsvRow[] = dataLines.map(({ line, cells }) => {
    const input: Partial<Record<RecordCsvField, string>> = {};
    mapping.fields.forEach((field, index) => {
      if (field !== null) {
        input[field] = unescapeFormula((cells[index] ?? '').trim());
      }
    });
    // "Format" nimmt die Art oder (Notion) die Größe; eine eigene Größenspalte hat Vorrang.
    let format = input.format ?? '';
    let formatSize = input.formatSize ?? '';
    if (format !== '' && isFormatSizeText(format)) {
      if (formatSize === '') {
        formatSize = format;
      }
      format = parseRecordFormat(format) !== null ? format : 'vinyl';
    }
    const result = normalizeRecordInput({
      lpNumber: input.lpNumber,
      artist: input.artist,
      album: input.album,
      year: extractYear(input.year),
      label: input.label,
      format,
      formatSize,
      rpm: input.rpm,
      discCount: input.discCount,
      genres: input.genres,
      styles: input.styles,
      notes: input.notes,
    });
    return result.ok ? { line, record: result.value } : { line, record: null, error: result.error };
  });
  return { ok: true, delimiter, columns: mapping.recognized, unknownColumns: mapping.unknown, rows };
}

// ---------------------------------------------------------------------------
// Import-Plan
// ---------------------------------------------------------------------------

export type CsvRowStatus = 'new' | 'duplicate' | 'invalid';

/**
 * Status je Zeile für die Vorschau: neu, doppelt (gegen `existing` und frühere Zeilen der Datei) oder fehlerhaft.
 * Dieselbe Regel wie `planCsvImport`, das darauf aufbaut.
 */
export function classifyCsvRows(rows: readonly CsvRow[], existing: readonly CollectionRecord[]): CsvRowStatus[] {
  const known = new Set(existing.map((record) => recordMatchKey(record.artist, record.album)));
  return rows.map((row) => {
    if (row.record === null) {
      return 'invalid';
    }
    const key = recordMatchKey(row.record.artist, row.record.album);
    if (known.has(key)) {
      return 'duplicate';
    }
    known.add(key);
    return 'new';
  });
}

export interface CsvImportPlan {
  /** Neue Einträge in Dateireihenfolge. */
  add: NormalizedRecord[];
  /** Zeilen, die übersprungen wurden, weil Künstler + Album schon vorhanden (oder in der Datei davor) sind. */
  duplicates: number;
  invalid: { line: number; error: RecordInputError }[];
}

/**
 * Was der Import tun würde: gültige, neue Zeilen hinzufügen; Dubletten (gleicher Künstler + Album normalisiert,
 * gegen `existing` und gegen frühere Zeilen der Datei) überspringen und zählen; ungültige Zeilen melden.
 */
export function planCsvImport(rows: readonly CsvRow[], existing: readonly CollectionRecord[]): CsvImportPlan {
  const statuses = classifyCsvRows(rows, existing);
  const plan: CsvImportPlan = { add: [], duplicates: 0, invalid: [] };
  rows.forEach((row, index) => {
    if (statuses[index] === 'invalid' || row.record === null) {
      plan.invalid.push({ line: row.line, error: row.error ?? { code: 'artist-required' } });
    } else if (statuses[index] === 'duplicate') {
      plan.duplicates += 1;
    } else {
      plan.add.push(row.record);
    }
  });
  return plan;
}

// ---------------------------------------------------------------------------
// Export und Vorlage
// ---------------------------------------------------------------------------

/** Schreibt Zellen so, dass Tabellenprogramme sie nicht als Formel auswerten: Apostroph vor `=`, `+`, `-`, `@`. */
export function escapeFormula(value: string): string {
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}

/** Eine Zelle für die Ausgabe: Formelschutz, bei Bedarf in Anführungszeichen (Trennzeichen, Anführungszeichen, Zeilenumbruch). */
export function csvCell(value: string, delimiter: CsvDelimiter = ';'): string {
  const safe = escapeFormula(value);
  return safe.includes(delimiter) || /["\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const HEADER_KEYS = {
  lpNumber: 'recordsCsv.col.lpNumber',
  artist: 'recordsCsv.col.artist',
  album: 'recordsCsv.col.album',
  year: 'recordsCsv.col.year',
  label: 'recordsCsv.col.label',
  format: 'recordsCsv.col.format',
  formatSize: 'recordsCsv.col.size',
  rpm: 'recordsCsv.col.rpm',
  discCount: 'recordsCsv.col.discs',
  genres: 'recordsCsv.col.genre',
  styles: 'recordsCsv.col.style',
  notes: 'recordsCsv.col.notes',
} as const satisfies Record<RecordCsvField, MessageKey>;

export const RECORD_FORMAT_LABEL_KEYS = {
  vinyl: 'records.format.vinyl',
  single: 'records.format.single',
  ep: 'records.format.ep',
  cassette: 'records.format.cassette',
  cd: 'records.format.cd',
  other: 'records.format.misc',
} as const satisfies Record<RecordFormat, MessageKey>;

const EXPORT_DELIMITER: CsvDelimiter = ';';

/** Zeilen als CSV im Exportformat (BOM, Semikolon, CRLF). */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return CSV_BOM + rows.map((row) => row.map((cell) => csvCell(cell, EXPORT_DELIMITER)).join(EXPORT_DELIMITER)).join('\r\n') + '\r\n';
}

const headerRow = (): string[] => FIELDS.map((field) => t(HEADER_KEYS[field]));

/** Größe für die Ausgabe: mit ″ statt ", damit im CSV keine Anführungszeichen verdoppelt werden müssen (der Import liest beides). */
const sizeCell = (size: string | undefined): string => (size ?? '').replace(/"/g, '″');

/** Exportzeile eines Eintrags in der Spaltenreihenfolge der Vorlage; das Format in der Sprache der Oberfläche. */
const recordRow = (record: CollectionRecord): string[] => [
  record.lpNumber ?? '',
  record.artist,
  record.album,
  record.year === undefined ? '' : String(record.year),
  record.label ?? '',
  t(RECORD_FORMAT_LABEL_KEYS[record.format]),
  sizeCell(record.formatSize),
  record.rpm === undefined ? '' : String(record.rpm),
  record.discCount === undefined ? '' : String(record.discCount),
  (record.genres ?? []).join(', '),
  (record.styles ?? []).join(', '),
  record.notes ?? '',
];

/** Alle Einträge als CSV (Semikolon, UTF-8 mit BOM), nach LP-Nummer (natürlich), Künstler und Album sortiert; Spaltenüberschriften in der aktiven Sprache. */
export function recordsToCsv(records: readonly CollectionRecord[]): string {
  return toCsv([headerRow(), ...sortRecords(records).map(recordRow)]);
}

/** Vorlage: Kopfzeile und zwei Beispielzeilen (siehe `recordsCsv.example.*`). */
export function recordsTemplateCsv(): string {
  return toCsv([
    headerRow(),
    ['1', t('recordsCsv.example1.artist'), t('recordsCsv.example1.album'), '1973', t('recordsCsv.example1.label'), t('records.format.vinyl'), '12″', '33', '1', t('recordsCsv.example1.genres'), t('recordsCsv.example1.styles'), t('recordsCsv.example1.notes')],
    ['2', t('recordsCsv.example2.artist'), t('recordsCsv.example2.album'), '2001', t('recordsCsv.example2.label'), t('records.format.vinyl'), '12″', '33', '2', t('recordsCsv.example2.genres'), t('recordsCsv.example2.styles'), ''],
  ]);
}

export const RECORDS_EXPORT_FILE = 'coda-plattensammlung.csv';
export const RECORDS_TEMPLATE_FILE = 'coda-plattensammlung-vorlage.csv';
