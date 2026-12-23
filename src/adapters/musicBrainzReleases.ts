/**
 * MusicBrainz für die Plattensammlung: Release-Suche (Künstler + Album) für Cover und Zuordnung sowie Genre- und
 * Tag-Vorschläge eines Releases. Alles läuft durch dieselbe Drosselung wie die übrigen MusicBrainz-Anfragen
 * (`musicBrainzThrottle`, höchstens eine Anfrage pro Sekunde) und wird im Speicher gehalten. Anfragen gibt es nur auf
 * Knopfdruck. Fehler werden als `MusicBrainzError` gemeldet; der Aufrufer zeigt keine Alarmmeldung.
 */
import { t } from '../i18n';
import { MIN_MATCH_SCORE, comparableArtistName } from '../enrich/artistLookup';
import { recordMatchText } from '../utils/records';
import { MusicBrainzError, escapeLucenePhrase, formatArtistCredit, musicBrainzThrottle } from './musicBrainz';
import type { Throttle } from './musicBrainz';

const MB_RELEASE_URL = 'https://musicbrainz.org/ws/2/release';
const MB_RELEASE_GROUP_URL = 'https://musicbrainz.org/ws/2/release-group';
const CACHE_SIZE = 100;
const MAX_MATCHES = 3;
const MAX_TAGS = 10;

export interface ReleaseMatch {
  releaseId: string;
  title: string;
  artist: string;
  year?: number;
  score: number;
}

interface MbReleaseCandidate {
  id?: string;
  title?: string;
  score?: number | string;
  date?: string;
  status?: string;
  'artist-credit'?: Parameters<typeof formatArtistCredit>[0];
}

export const buildReleaseSearchUrl = (artist: string, album: string, limit = 10): string =>
  `${MB_RELEASE_URL}?query=${encodeURIComponent(
    `release:"${escapeLucenePhrase(album)}" AND artist:"${escapeLucenePhrase(artist)}"`,
  )}&fmt=json&limit=${limit}`;

export const buildReleaseLookupUrl = (releaseId: string): string =>
  `${MB_RELEASE_URL}/${encodeURIComponent(releaseId)}?inc=genres+tags&fmt=json`;

export const buildReleaseGroupLookupUrl = (groupId: string): string =>
  `${MB_RELEASE_GROUP_URL}/${encodeURIComponent(groupId)}?inc=genres+tags&fmt=json`;

const scoreOf = (value: number | string | undefined): number => {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
};

/**
 * Passende Releases aus den Suchtreffern: Score >= `minScore` (wie bei Künstlern, `MIN_MATCH_SCORE`), derselbe Künstler
 * (ohne Groß-/Kleinschreibung, Akzente und führendes "The") UND derselbe Albumtitel (normalisiert). Offizielle
 * Releases zuerst, dann früheres Datum, dann höherer Score; höchstens drei. Kein Treffer: lieber nichts als falsch.
 */
export function pickReleaseMatches(
  artist: string,
  album: string,
  candidates: readonly MbReleaseCandidate[] | undefined,
  minScore: number = MIN_MATCH_SCORE,
): ReleaseMatch[] {
  const wantedArtist = comparableArtistName(artist);
  const wantedTitle = recordMatchText(album);
  if (!wantedArtist || !wantedTitle || !Array.isArray(candidates)) {
    return [];
  }
  const matches: { match: ReleaseMatch; official: boolean; date: string }[] = [];
  for (const candidate of candidates) {
    const score = scoreOf(candidate.score);
    const title = candidate.title?.trim() ?? '';
    const credit = formatArtistCredit(candidate['artist-credit']);
    if (!candidate.id || title === '' || score < minScore) {
      continue;
    }
    if (recordMatchText(title) !== wantedTitle || comparableArtistName(credit) !== wantedArtist) {
      continue;
    }
    const year = /^(\d{4})/.exec(candidate.date ?? '');
    matches.push({
      match: { releaseId: candidate.id, title, artist: credit, score, ...(year ? { year: Number(year[1]) } : {}) },
      official: candidate.status === 'Official',
      date: candidate.date || '9999',
    });
  }
  return matches
    .sort(
      (a, b) =>
        Number(b.official) - Number(a.official) || a.date.localeCompare(b.date) || b.match.score - a.match.score,
    )
    .slice(0, MAX_MATCHES)
    .map((entry) => entry.match);
}

export interface MusicBrainzReleaseDeps {
  fetchFn?: typeof fetch;
  throttle?: Throttle;
  cache?: Map<string, unknown>;
  signal?: AbortSignal;
}

const defaultCache = new Map<string, unknown>();

/** Leert den Standard-Cache (für Tests). */
export function clearReleaseCache(): void {
  defaultCache.clear();
}

/** Eine gedrosselte, zwischengespeicherte JSON-Anfrage; Fehler als `MusicBrainzError` in der aktiven Sprache. */
async function mbJson(
  url: string,
  { fetchFn = (...args) => fetch(...args), throttle = musicBrainzThrottle, cache = defaultCache, signal }: MusicBrainzReleaseDeps,
): Promise<unknown> {
  if (cache.has(url)) {
    return cache.get(url);
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new MusicBrainzError(t('musicBrainz.offline'), 'offline');
  }
  const json = await throttle(async () => {
    if (signal?.aborted) {
      throw new DOMException('Abgebrochen', 'AbortError');
    }
    let response: Response;
    try {
      response = await fetchFn(url, { headers: { Accept: 'application/json' }, signal });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      throw new MusicBrainzError(t('musicBrainz.offline'), 'offline');
    }
    if (response.status === 503 || response.status === 429) {
      throw new MusicBrainzError(t('musicBrainz.busy'), 'busy');
    }
    if (!response.ok) {
      throw new MusicBrainzError(t('musicBrainz.http', { status: String(response.status) }), 'http');
    }
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new MusicBrainzError(t('musicBrainz.response'), 'response');
    }
  });
  if (cache.size >= CACHE_SIZE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) {
      cache.delete(oldest);
    }
  }
  cache.set(url, json);
  return json;
}

/** Sucht passende Releases zu Künstler + Album (leer, wenn nichts mit hohem Score und gleichem Namen gefunden wird). */
export async function searchReleases(
  input: { artist: string; album: string },
  deps: MusicBrainzReleaseDeps = {},
): Promise<ReleaseMatch[]> {
  if (input.artist.trim() === '' || input.album.trim() === '') {
    return [];
  }
  const json = await mbJson(buildReleaseSearchUrl(input.artist, input.album), deps);
  const releases = (json as { releases?: MbReleaseCandidate[] } | null)?.releases;
  return pickReleaseMatches(input.artist, input.album, releases);
}

interface MbNamed {
  name?: string;
  count?: number;
}

const namesOf = (value: unknown): MbNamed[] =>
  Array.isArray(value) ? (value as MbNamed[]).filter((entry) => typeof entry?.name === 'string') : [];

/** Genres und Tags aus einer Release- oder Release-Group-Antwort: Genres zuerst, nach Häufigkeit, ohne Doppelte, höchstens 10. */
export function parseReleaseTags(json: unknown): string[] {
  const entity = json as { genres?: unknown; tags?: unknown } | null;
  const ranked = (list: MbNamed[]) => [...list].sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of [...ranked(namesOf(entity?.genres)), ...ranked(namesOf(entity?.tags))]) {
    const name = (entry.name ?? '').trim();
    const key = name.toLowerCase();
    if (name === '' || seen.has(key)) {
      continue;
    }
    seen.add(key);
    // MusicBrainz schreibt alles klein ("progressive rock"); für die Anzeige ein großer Anfangsbuchstabe.
    result.push(name.charAt(0).toUpperCase() + name.slice(1));
    if (result.length >= MAX_TAGS) {
      break;
    }
  }
  return result;
}

/**
 * Genre- und Tag-Vorschläge eines Releases (MusicBrainz): erst die des Releases, hat es keine, die seiner Release-Group.
 * Nur auf Knopfdruck aufrufen; jede Anfrage ist gedrosselt und zwischengespeichert.
 */
export async function fetchReleaseTags(releaseId: string, deps: MusicBrainzReleaseDeps = {}): Promise<string[]> {
  const release = await mbJson(buildReleaseLookupUrl(releaseId), deps);
  const direct = parseReleaseTags(release);
  if (direct.length > 0) {
    return direct;
  }
  // Release-Group-ID: eine eigene Anfrage nur, wenn das Release selbst keine Tags trägt (und die ID bekannt ist).
  const groupId = (release as { 'release-group'?: { id?: unknown } } | null)?.['release-group']?.id;
  if (typeof groupId !== 'string' || groupId === '') {
    return [];
  }
  return parseReleaseTags(await mbJson(buildReleaseGroupLookupUrl(groupId), deps));
}
