import { t } from '../i18n';
import type { CodaSource, SourceFilter } from '../types/music';
import { filterSource } from './sourceFilters';

/** Anzeigename der Quelle in der aktiven Sprache; Markennamen bleiben unverändert. */
export function sourceLabel(source: CodaSource): string {
  return t(`source.${source}`);
}

/** Anzeigename eines Quellen-Filters: "Alle", "Tidal" oder "Nur bei Tidal". */
export function sourceFilterLabel(filter: SourceFilter): string {
  const source = filterSource(filter);
  if (source === null) {
    return t('tracks.filterAll');
  }
  return source === filter ? sourceLabel(source) : t(source === 'local' ? 'tracks.filterOnlyLocal' : 'tracks.filterOnly', { source: sourceLabel(source) });
}

/** Sekunden als "m:ss" bzw. ab einer Stunde als "h:mm:ss". Ungültige Werte ergeben "0:00". */
export function formatDuration(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec < 0) return '0:00';

  const sec = Math.floor(totalSec);
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = String(sec % 60).padStart(2, '0');

  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`;
  return `${minutes}:${seconds}`;
}

/** Gegenstück zu formatDuration: akzeptiert "m:ss", "mm:ss", "h:mm:ss" oder reine Sekunden. */
export function parseDuration(input: string): number | null {
  const text = input.trim();
  if (text === '') return null;

  if (/^\d+$/.test(text)) return Number(text);

  const match = /^(?:(\d+):)?(\d+):(\d{2})$/.exec(text);
  if (!match) return null;

  const [, hoursPart, minutesPart, secondsPart] = match;
  const minutes = Number(minutesPart);
  const seconds = Number(secondsPart);
  if (seconds >= 60) return null;

  if (hoursPart === undefined) return minutes * 60 + seconds;
  if (minutes >= 60) return null;

  return Number(hoursPart) * 3600 + minutes * 60 + seconds;
}

/** Trimmen, Mehrfach-Leerzeichen zu einem zusammenziehen, Unicode NFC. Groß-/Kleinschreibung bleibt. */
export function normalizeText(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Anzeigename des Künstlers. Der Artikel bleibt erhalten, siehe artistSortKey für die Sortierung. */
export function normalizeArtistName(name: string): string {
  return normalizeText(name);
}

const LEADING_ARTICLE = /^(the|der|die)\s+/;

/** Sortierschlüssel: klein geschrieben, ohne führenden Artikel ("The ", "Der ", "Die "). */
export function artistSortKey(name: string): string {
  return normalizeText(name).toLowerCase().replace(LEADING_ARTICLE, '');
}

const ISRC_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ISRC_ALPHANUMERIC = `${ISRC_LETTERS}0123456789`;

function randomChar(chars: string): string {
  return chars[Math.floor(Math.random() * chars.length)];
}

/** Formal gültiger ISRC (CC XXX YY NNNNN), Großschreibung, ohne Bindestriche. Nur für Platzhalter. */
export function generateFakeIsrc(): string {
  const country = randomChar(ISRC_LETTERS) + randomChar(ISRC_LETTERS);
  const registrant = Array.from({ length: 3 }, () => randomChar(ISRC_ALPHANUMERIC)).join('');
  const year = String(Math.floor(Math.random() * 100)).padStart(2, '0');
  const designation = String(Math.floor(Math.random() * 100000)).padStart(5, '0');

  return `${country}${registrant}${year}${designation}`;
}
