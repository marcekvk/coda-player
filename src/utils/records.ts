import { getLocale } from '../i18n';
import type { Locale } from '../i18n';
import type { CollectionRecord, RecordFormat, RecordRpm } from '../types/music';

/**
 * Plattensammlung: reine Funktionen für Eintragsdaten, Prüfung, Sortierung, Suche und die Vinyl-Kennzeichnung.
 * Alles hier ist unabhängig von Oberfläche und Store.
 */

export const RECORD_FORMATS: readonly RecordFormat[] = ['vinyl', 'single', 'ep', 'cassette', 'cd', 'other'];
export const DEFAULT_RECORD_FORMAT: RecordFormat = 'vinyl';
/** Formate, die als "Vinyl" gekennzeichnet werden (Schallplatte, Single, EP). */
export const VINYL_FORMATS: readonly RecordFormat[] = ['vinyl', 'single', 'ep'];

/** Zeichenlimit je Textfeld (Künstler, Album, Label, Notiz). */
export const MAX_RECORD_FIELD_LENGTH = 200;
/** Adressen dürfen länger sein als Namen. */
export const MAX_RECORD_URL_LENGTH = 2000;
export const MIN_RECORD_YEAR = 1850;
export const MAX_RECORD_YEAR = 2100;
/** LP-Nummer und Größe: kurze freie Angaben. */
export const MAX_RECORD_LP_LENGTH = 20;
export const MAX_RECORD_SIZE_LENGTH = 20;
/** Genre und Stil: je Eintrag höchstens 40 Zeichen, höchstens 20 Einträge je Feld. */
export const MAX_RECORD_TAG_LENGTH = 40;
export const MAX_RECORD_TAGS = 20;
export const MAX_RECORD_DISCS = 99;
export const RECORD_RPMS: readonly RecordRpm[] = [33, 45, 78];
/** Vorgegebene Größen (weitere sind als Freitext möglich); `12"` ist der Standard im Formular. */
export const RECORD_SIZES: readonly string[] = ['12"', '10"', '7"'];
export const DEFAULT_RECORD_SIZE = '12"';
/** Hinweis: Das Cover einer Platte liegt unter `coda-cover:<Platten-ID>#<Version>` in IndexedDB. */
const LOCAL_COVER_PREFIX = 'coda-cover:';

/** Bekannte Genres als Grundstock der Vorschläge; sie wachsen aus den vorhandenen Einträgen und den Diensten. */
export const KNOWN_GENRES: readonly string[] = [
  'Rock', 'Pop', 'Jazz', 'Blues', 'Soul', 'Funk', 'R&B', 'Hip-Hop', 'Electronic', 'Klassik', 'Folk', 'Country',
  'Reggae', 'Metal', 'Punk', 'Disco', 'Schlager', 'Soundtrack', 'Ambient', 'Indie', 'Singer-Songwriter', 'Weltmusik',
];

export function isRecordFormat(value: unknown): value is RecordFormat {
  return typeof value === 'string' && (RECORD_FORMATS as readonly string[]).includes(value);
}

export const isVinylFormat = (format: RecordFormat): boolean => VINYL_FORMATS.includes(format);

// ---------------------------------------------------------------------------
// Vergleichsschlüssel
// ---------------------------------------------------------------------------

/**
 * Dieselbe Normalisierung wie `normalizeSearchText` im Store (Grundlage der Album- und Künstlerschlüssel):
 * Kleinschreibung ohne Akzente. Hier nachgebaut, damit der Store diese Datei laden darf, ohne dass ein
 * Importzyklus entsteht.
 */
const fold = (text: string): string => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * Vergleichstext für Künstler und Album: Kleinschreibung, ohne Akzente (wie `normalizeSearchText`, die Grundlage
 * von Album- und Künstlerschlüsseln), dazu Leerraum zusammengezogen sowie typografische Apostrophe, Anführungszeichen
 * und Striche vereinheitlicht ("Guns N’ Roses" = "Guns N' Roses", "Sigur Rós" = "Sigur Ros").
 */
export function recordMatchText(value: string): string {
  return fold(
    value
      .normalize('NFKC')
      .replace(/[‘’‚′`´]/g, "'")
      .replace(/[“”„″]/g, '"')
      .replace(/[‐‑‒–—―]/g, '-'),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/** Schlüssel "Künstler + Album" (normalisiert); Grundlage der Dublettenerkennung und der Vinyl-Kennzeichnung. */
export function recordMatchKey(artist: string, album: string): string {
  return `${recordMatchText(artist)}\u0000${recordMatchText(album)}`;
}

// ---------------------------------------------------------------------------
// Eingabe prüfen
// ---------------------------------------------------------------------------

/** Wie ein Eintrag aus Formular oder CSV kommt: alles Text, nichts geprüft. */
export interface RecordInput {
  artist?: string;
  album?: string;
  year?: number | string | null;
  label?: string;
  format?: RecordFormat | string;
  notes?: string;
  coverUrl?: string;
  linkedAlbumKey?: string;
  lpNumber?: string;
  /** `12"`, `12″`, `12 inch`, `12` … oder Freitext. */
  formatSize?: string;
  /** 33, 45, 78 (auch als Text, z. B. "33 1/3 U/min"); `null`/leer = keine Angabe. */
  rpm?: number | string | null;
  discCount?: number | string | null;
  /** Liste oder Text mit Komma, Semikolon oder Zeilenumbruch als Trenner. */
  genres?: readonly string[] | string;
  styles?: readonly string[] | string;
  mbReleaseId?: string | null;
}

/** Geprüfter, bereinigter Eintrag ohne `id` und `addedAt` (die vergibt der Store). */
export type NormalizedRecord = Omit<CollectionRecord, 'id' | 'addedAt'>;

export type RecordTextField = 'artist' | 'album' | 'label' | 'notes' | 'coverUrl' | 'lpNumber' | 'formatSize';

export type RecordInputError =
  | { code: 'artist-required' }
  | { code: 'album-required' }
  | { code: 'too-long'; field: RecordTextField }
  | { code: 'bad-year' }
  | { code: 'bad-format' }
  | { code: 'bad-cover' }
  | { code: 'bad-rpm' }
  | { code: 'bad-disc-count' }
  /** Nur beim Ändern: den Eintrag gibt es nicht (mehr). */
  | { code: 'not-found' };

export type NormalizeResult = { ok: true; value: NormalizedRecord } | { ok: false; error: RecordInputError };

const FORMAT_ALIASES: ReadonlyArray<readonly [RecordFormat, readonly string[]]> = [
  ['vinyl', ['vinyl', 'lp', 'schallplatte', 'platte', 'record', '12"', '12 inch', '12 zoll', '10"', '10 inch']],
  ['single', ['single', '7"', '7 inch', '7 zoll', '45']],
  ['ep', ['ep', 'mini-album', 'minialbum']],
  ['cassette', ['kassette', 'cassette', 'tape', 'mc', 'musikkassette']],
  ['cd', ['cd', 'compact disc', 'compact disk']],
  ['other', ['sonstiges', 'other', 'sonstige', 'andere', 'misc']],
];

/**
 * Format aus Text (deutsch oder englisch, ohne Groß-/Kleinschreibung): "LP", "Schallplatte", "Cassette" …
 * `null`, wenn der Text kein bekanntes Format nennt. Leer ist kein Fehler (Standard greift, siehe `normalizeRecordInput`).
 */
export function parseRecordFormat(text: string): RecordFormat | null {
  const value = text.trim().toLowerCase().replace(/[″”“]/g, '"');
  if (isRecordFormat(value)) {
    return value;
  }
  for (const [format, aliases] of FORMAT_ALIASES) {
    if (aliases.includes(value)) {
      return format;
    }
  }
  // Mehrteilige Angaben ("Vinyl, LP, Album"): das erste erkennbare Wort entscheidet.
  for (const word of value.split(/[\s,;/]+/).filter(Boolean)) {
    if (isRecordFormat(word)) {
      return word;
    }
    for (const [format, aliases] of FORMAT_ALIASES) {
      if (aliases.includes(word)) {
        return format;
      }
    }
  }
  return null;
}

/** Nur http(s)-Adressen; alles andere (leer, javascript:, data:, kaputt) gibt `undefined`. */
export function sanitizeCoverUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const text = value.trim();
  if (text === '' || text.length > MAX_RECORD_URL_LENGTH) {
    return undefined;
  }
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? text : undefined;
  } catch {
    return undefined;
  }
}

/** Ob `value` das gespeicherte Cover der Platte `recordId` ist (`coda-cover:<id>#<Version>`). */
export function isOwnCoverRef(value: unknown, recordId: string): boolean {
  return (
    typeof value === 'string' &&
    recordId !== '' &&
    (value === `${LOCAL_COVER_PREFIX}${recordId}` || value.startsWith(`${LOCAL_COVER_PREFIX}${recordId}#`)) &&
    value.length <= MAX_RECORD_URL_LENGTH
  );
}

/** Cover einer Platte: http(s)-Adresse oder der eigene lokale Verweis; sonst `undefined`. */
export function sanitizeRecordCover(value: unknown, recordId?: string): string | undefined {
  if (typeof value === 'string' && recordId !== undefined && isOwnCoverRef(value.trim(), recordId)) {
    return value.trim();
  }
  return sanitizeCoverUrl(value);
}

const SIZE_PATTERN = /^(\d{1,2})\s*(?:"|''|'|in|inch|inches|zoll)?\.?$/i;

/** Ob der Text eine gängige Größe ist (7, 10 oder 12 Zoll: `12"`, `12″`, `7 inch`, `10 Zoll`, `12`). */
export function isFormatSizeText(text: string): boolean {
  const match = SIZE_PATTERN.exec(text.trim().replace(/[″”“]/g, '"').replace(/[′’‘]/g, "'"));
  return match !== null && [7, 10, 12].includes(Number(match[1]));
}

/**
 * Größe vereinheitlichen: `12″`, `12 inch`, `12 Zoll`, `12` werden zu `12"`; alles andere bleibt als getrimmter Freitext.
 * Leer gibt `''`.
 */
export function normalizeFormatSize(text: string): string {
  const raw = text.trim().replace(/[″”“]/g, '"').replace(/[′’‘]/g, "'");
  const match = SIZE_PATTERN.exec(raw);
  return match ? `${Number(match[1])}"` : raw;
}

/** `undefined`: keine Angabe; `'bad'`: nicht 33, 45 oder 78. Auch "33 1/3 U/min" und "45 rpm" werden erkannt. */
function parseRpm(value: unknown): RecordRpm | undefined | 'bad' {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  if (text === '') {
    return typeof value === 'string' ? undefined : 'bad';
  }
  const match = /(?<!\d)(33|45|78)(?!\d)/.exec(text);
  return match ? (Number(match[1]) as RecordRpm) : 'bad';
}

/** `undefined`: keine Angabe; `'bad'`: keine positive ganze Zahl bis 99. */
function parseDiscCount(value: unknown): number | undefined | 'bad' {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  if (text === '') {
    return undefined;
  }
  if (!/^\d{1,3}(?:[.,]0+)?$/.test(text)) {
    return 'bad';
  }
  const count = Math.trunc(Number(text.replace(',', '.')));
  return count >= 1 && count <= MAX_RECORD_DISCS ? count : 'bad';
}

/**
 * Genre- bzw. Stil-Liste bereinigen: Text wird an Komma, Semikolon, senkrechtem Strich und Zeilenumbruch getrennt,
 * Einträge getrimmt, auf 40 Zeichen gekürzt, ohne Doppelte (ohne Groß-/Kleinschreibung und Akzente), höchstens 20.
 */
export function normalizeTags(value: unknown): string[] {
  const parts: string[] =
    typeof value === 'string'
      ? value.split(/[;,|\n\r]+/)
      : Array.isArray(value)
        ? value.filter((entry): entry is string => typeof entry === 'string')
        : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const tag = part.replace(/\s+/g, ' ').trim().slice(0, MAX_RECORD_TAG_LENGTH).trim();
    const key = fold(tag);
    if (tag === '' || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(tag);
    if (result.length >= MAX_RECORD_TAGS) {
      break;
    }
  }
  return result;
}

const MB_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** MusicBrainz-Release-ID (UUID, kleingeschrieben) oder `undefined`. */
export function sanitizeMbReleaseId(value: unknown): string | undefined {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return MB_ID_PATTERN.test(text) ? text : undefined;
}

function parseYear(value: number | string | null | undefined): number | undefined | 'bad' {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  const text = typeof value === 'number' ? String(value) : value.trim();
  if (text === '') {
    return undefined;
  }
  if (!/^\d{4}$/.test(text)) {
    return 'bad';
  }
  const year = Number(text);
  return year >= MIN_RECORD_YEAR && year <= MAX_RECORD_YEAR ? year : 'bad';
}

/**
 * Prüft und bereinigt einen Eintrag: Künstler und Album sind Pflicht, Texte getrimmt und auf 200 Zeichen begrenzt
 * (länger = Fehler, nichts wird stillschweigend gekürzt), Jahr vierstellig (1850–2100), Format erkannt (leer = Vinyl),
 * Cover als http(s)-Adresse oder (mit `recordId`) als eigener lokaler Verweis. LP-Nummer und Größe: bis 20 Zeichen;
 * RPM 33/45/78; LP-Anzahl 1–99; Genre und Stil als bereinigte Listen; MusicBrainz-ID nur als UUID. Leere optionale
 * Felder entfallen. Standardwerte (Größe 12", LP-Anzahl 1) setzt das Formular, nicht diese Funktion.
 */
export function normalizeRecordInput(input: RecordInput, recordId?: string): NormalizeResult {
  const text = (value: string | undefined): string => (typeof value === 'string' ? value.trim() : '');
  const artist = text(input.artist);
  const album = text(input.album);
  if (artist === '') {
    return { ok: false, error: { code: 'artist-required' } };
  }
  if (album === '') {
    return { ok: false, error: { code: 'album-required' } };
  }
  const label = text(input.label);
  const notes = text(input.notes);
  const coverText = text(input.coverUrl);
  const lpNumber = text(input.lpNumber);
  const formatSize = normalizeFormatSize(text(input.formatSize));
  const limited: ReadonlyArray<readonly [RecordTextField, string, number]> = [
    ['artist', artist, MAX_RECORD_FIELD_LENGTH],
    ['album', album, MAX_RECORD_FIELD_LENGTH],
    ['label', label, MAX_RECORD_FIELD_LENGTH],
    ['notes', notes, MAX_RECORD_FIELD_LENGTH],
    ['lpNumber', lpNumber, MAX_RECORD_LP_LENGTH],
    ['formatSize', formatSize, MAX_RECORD_SIZE_LENGTH],
    ['coverUrl', coverText, MAX_RECORD_URL_LENGTH],
  ];
  for (const [field, value, max] of limited) {
    if (value.length > max) {
      return { ok: false, error: { code: 'too-long', field } };
    }
  }
  const year = parseYear(input.year);
  if (year === 'bad') {
    return { ok: false, error: { code: 'bad-year' } };
  }
  const formatText = typeof input.format === 'string' ? input.format.trim() : '';
  const format = formatText === '' ? DEFAULT_RECORD_FORMAT : parseRecordFormat(formatText);
  if (format === null) {
    return { ok: false, error: { code: 'bad-format' } };
  }
  let coverUrl: string | undefined;
  if (coverText !== '') {
    coverUrl = sanitizeRecordCover(coverText, recordId);
    if (coverUrl === undefined) {
      return { ok: false, error: { code: 'bad-cover' } };
    }
  }
  const rpm = parseRpm(input.rpm);
  if (rpm === 'bad') {
    return { ok: false, error: { code: 'bad-rpm' } };
  }
  const discCount = parseDiscCount(input.discCount);
  if (discCount === 'bad') {
    return { ok: false, error: { code: 'bad-disc-count' } };
  }
  const genres = normalizeTags(input.genres);
  const styles = normalizeTags(input.styles);
  const mbReleaseId = sanitizeMbReleaseId(input.mbReleaseId);
  const linked = text(input.linkedAlbumKey);
  return {
    ok: true,
    value: {
      artist,
      album,
      ...(year !== undefined ? { year } : {}),
      ...(label !== '' ? { label } : {}),
      format,
      ...(notes !== '' ? { notes } : {}),
      ...(coverUrl !== undefined ? { coverUrl } : {}),
      ...(linked !== '' ? { linkedAlbumKey: linked } : {}),
      ...(lpNumber !== '' ? { lpNumber } : {}),
      ...(formatSize !== '' ? { formatSize } : {}),
      ...(rpm !== undefined ? { rpm } : {}),
      ...(discCount !== undefined ? { discCount } : {}),
      ...(genres.length > 0 ? { genres } : {}),
      ...(styles.length > 0 ? { styles } : {}),
      ...(mbReleaseId !== undefined ? { mbReleaseId } : {}),
    },
  };
}

/**
 * Bereinigt `records` aus dem gespeicherten Stand oder einer Sicherung: Nichtlisten werden zu `[]`, Einträge ohne
 * brauchbare ID, Künstler oder Album fallen weg, doppelte IDs auch; Felder werden geprüft (kaputtes Jahr, Format,
 * Cover, RPM, LP-Anzahl, MusicBrainz-ID entfallen bzw. fallen auf den Standard), Texte werden gekürzt, Genre und
 * Stil bereinigt. Unbekannte Felder werden nicht übernommen.
 */
export function sanitizeRecords(value: unknown): CollectionRecord[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: CollectionRecord[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }
    const raw = entry as Record<string, unknown>;
    const id = typeof raw.id === 'string' ? raw.id : '';
    if (id === '' || seen.has(id)) {
      continue;
    }
    const clip = (field: unknown, max: number = MAX_RECORD_FIELD_LENGTH): string =>
      typeof field === 'string' ? field.trim().slice(0, max).trim() : '';
    const artist = clip(raw.artist);
    const album = clip(raw.album);
    if (artist === '' || album === '') {
      continue;
    }
    const year = parseYear(typeof raw.year === 'number' || typeof raw.year === 'string' ? raw.year : undefined);
    const label = clip(raw.label);
    const notes = clip(raw.notes);
    const coverUrl = sanitizeRecordCover(raw.coverUrl, id);
    const linked = typeof raw.linkedAlbumKey === 'string' ? raw.linkedAlbumKey : '';
    const lpNumber = clip(raw.lpNumber, MAX_RECORD_LP_LENGTH);
    const formatSize = normalizeFormatSize(clip(raw.formatSize, MAX_RECORD_SIZE_LENGTH));
    const rpm = parseRpm(typeof raw.rpm === 'number' || typeof raw.rpm === 'string' ? raw.rpm : undefined);
    const discCount = parseDiscCount(
      typeof raw.discCount === 'number' || typeof raw.discCount === 'string' ? raw.discCount : undefined,
    );
    const genres = normalizeTags(Array.isArray(raw.genres) ? raw.genres : undefined);
    const styles = normalizeTags(Array.isArray(raw.styles) ? raw.styles : undefined);
    const mbReleaseId = sanitizeMbReleaseId(raw.mbReleaseId);
    const parsedAt = typeof raw.addedAt === 'string' ? new Date(raw.addedAt) : null;
    seen.add(id);
    result.push({
      id,
      artist,
      album,
      ...(typeof year === 'number' ? { year } : {}),
      ...(label !== '' ? { label } : {}),
      format: isRecordFormat(raw.format) ? raw.format : DEFAULT_RECORD_FORMAT,
      ...(notes !== '' ? { notes } : {}),
      ...(coverUrl !== undefined ? { coverUrl } : {}),
      ...(linked !== '' ? { linkedAlbumKey: linked } : {}),
      ...(lpNumber !== '' ? { lpNumber } : {}),
      ...(formatSize !== '' ? { formatSize } : {}),
      ...(typeof rpm === 'number' ? { rpm } : {}),
      ...(typeof discCount === 'number' ? { discCount } : {}),
      ...(genres.length > 0 ? { genres } : {}),
      ...(styles.length > 0 ? { styles } : {}),
      ...(mbReleaseId !== undefined ? { mbReleaseId } : {}),
      addedAt: parsedAt && !Number.isNaN(parsedAt.getTime()) ? (raw.addedAt as string) : new Date(0).toISOString(),
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Sortierung und Suche
// ---------------------------------------------------------------------------

const collators = new Map<Locale, Intl.Collator>();

/** Natürliche Sortierung ("2" vor "10", "A-07" vor "A-10"), ohne Groß-/Kleinschreibung und Akzente, nach der aktiven Sprache. */
function collator(): Intl.Collator {
  const locale = getLocale();
  let instance = collators.get(locale);
  if (!instance) {
    instance = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
    collators.set(locale, instance);
  }
  return instance;
}

/** Sortierschlüssel der Plattensammlung; `lp` (LP-Nummer, natürlich) ist der Standard der Ansicht. */
export type RecordSortKey = 'lp' | 'artist' | 'album' | 'year';
export const RECORD_SORT_KEYS: readonly RecordSortKey[] = ['lp', 'artist', 'album', 'year'];

/** LP-Nummern natürlich vergleichen; Einträge ohne Nummer stehen hinter denen mit Nummer. */
export function compareLpNumbers(a: string | undefined, b: string | undefined): number {
  const hasA = a !== undefined && a !== '';
  const hasB = b !== undefined && b !== '';
  if (hasA !== hasB) {
    return hasA ? -1 : 1;
  }
  return hasA && hasB ? collator().compare(a, b) : 0;
}

/**
 * Vergleich zweier Einträge nach dem Schlüssel (Standard `lp`); Gleichstand entscheiden Künstler, Album, Jahr und ID,
 * damit die Reihenfolge stabil ist. Ohne LP-Nummern ergibt `lp` dieselbe Reihenfolge wie `artist`.
 */
export function compareRecords(a: CollectionRecord, b: CollectionRecord, key: RecordSortKey = 'lp'): number {
  const byArtist = () => collator().compare(a.artist, b.artist);
  const byAlbum = () => collator().compare(a.album, b.album);
  const byYear = () => (a.year ?? 0) - (b.year ?? 0);
  switch (key) {
    case 'album':
      return byAlbum() || byArtist() || byYear() || a.id.localeCompare(b.id);
    case 'year': {
      const hasA = a.year !== undefined;
      const hasB = b.year !== undefined;
      if (hasA !== hasB) {
        return hasA ? -1 : 1;
      }
      return byYear() || byArtist() || byAlbum() || a.id.localeCompare(b.id);
    }
    case 'artist':
      return byArtist() || byAlbum() || byYear() || a.id.localeCompare(b.id);
    case 'lp':
    default:
      return compareLpNumbers(a.lpNumber, b.lpNumber) || byArtist() || byAlbum() || byYear() || a.id.localeCompare(b.id);
  }
}

export const sortRecords = (records: readonly CollectionRecord[], key: RecordSortKey = 'lp'): CollectionRecord[] =>
  [...records].sort((a, b) => compareRecords(a, b, key));

/**
 * Suche in der Plattensammlung: Künstler, Album, Label, LP-Nummer, Genre, Stil, Jahr und Notiz (normalisiert);
 * leer = alles.
 */
export function filterRecords(records: readonly CollectionRecord[], query: string): CollectionRecord[] {
  const needle = fold(query);
  if (needle === '') {
    return [...records];
  }
  return records.filter((record) =>
    [
      record.artist,
      record.album,
      record.label ?? '',
      record.lpNumber ?? '',
      ...(record.genres ?? []),
      ...(record.styles ?? []),
      record.year === undefined ? '' : String(record.year),
      record.notes ?? '',
    ].some((field) => fold(field).includes(needle)),
  );
}

/**
 * Vorschläge für Genre bzw. Stil: die Werte der vorhandenen Einträge nach Häufigkeit, dann `extra` (z. B. Werte aus
 * Diensten oder MusicBrainz) und (bei `genres`) der Grundstock bekannter Genres, jeweils ohne Doppelte (ohne
 * Groß-/Kleinschreibung und Akzente). `exclude` (bereits gewählte Werte) entfällt.
 */
export function collectTagSuggestions(
  records: readonly CollectionRecord[],
  field: 'genres' | 'styles',
  extra: readonly string[] = [],
  exclude: readonly string[] = [],
): string[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const record of records) {
    for (const tag of record[field] ?? []) {
      const key = fold(tag);
      const entry = counts.get(key);
      if (entry) {
        entry.count += 1;
      } else {
        counts.set(key, { label: tag, count: 1 });
      }
    }
  }
  const fromRecords = [...counts.values()]
    .sort((a, b) => b.count - a.count || collator().compare(a.label, b.label))
    .map((entry) => entry.label);
  // Frisch geholte Vorschläge (MusicBrainz, Dienste) stehen vor dem Grundstock, damit man sie sofort sieht.
  const sorted = (list: readonly string[]) => list.slice().sort((a, b) => collator().compare(a, b));
  const rest = [...sorted(extra), ...sorted(field === 'genres' ? KNOWN_GENRES : [])];
  const taken = new Set(exclude.map(fold));
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of [...fromRecords, ...rest]) {
    const key = fold(tag);
    if (tag.trim() === '' || seen.has(key) || taken.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(tag);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Vinyl-Kennzeichnung
// ---------------------------------------------------------------------------

export interface VinylIndex {
  byKey: ReadonlyMap<string, CollectionRecord>;
  byLinkedAlbum: ReadonlyMap<string, CollectionRecord>;
}

const indexCache = new WeakMap<readonly CollectionRecord[], VinylIndex>();

/**
 * Index der Einträge mit Vinyl-Format (Vinyl, Single, EP) für schnelles Nachschlagen je Album; je Array gemerkt
 * (viele Albumkarten teilen sich einen Index). Bei mehreren Treffern gilt der erste Eintrag.
 */
export function vinylIndex(records: readonly CollectionRecord[]): VinylIndex {
  let index = indexCache.get(records);
  if (!index) {
    const byKey = new Map<string, CollectionRecord>();
    const byLinkedAlbum = new Map<string, CollectionRecord>();
    for (const record of records) {
      if (!isVinylFormat(record.format)) {
        continue;
      }
      const key = recordMatchKey(record.artist, record.album);
      if (!byKey.has(key)) {
        byKey.set(key, record);
      }
      if (record.linkedAlbumKey && !byLinkedAlbum.has(record.linkedAlbumKey)) {
        byLinkedAlbum.set(record.linkedAlbumKey, record);
      }
    }
    index = { byKey, byLinkedAlbum };
    indexCache.set(records, index);
  }
  return index;
}

/**
 * Der Vinyl-Eintrag zu einem Album der Kollektion, oder `undefined`. Ein Eintrag passt, wenn sein Format Vinyl,
 * Single oder EP ist und Künstler und Album normalisiert übereinstimmen (siehe `recordMatchText`) oder er ausdrücklich
 * mit dem Album verknüpft ist (`linkedAlbumKey`). "Ohne Album" bekommt nie eine Kennzeichnung.
 */
export function findVinylRecord(
  index: VinylIndex,
  album: { key: string; artist: string; title: string; isNoAlbum?: boolean },
): CollectionRecord | undefined {
  if (album.isNoAlbum) {
    return undefined;
  }
  return index.byLinkedAlbum.get(album.key) ?? index.byKey.get(recordMatchKey(album.artist, album.title));
}
