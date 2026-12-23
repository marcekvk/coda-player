/**
 * Online-Vorschläge für Metadaten über MusicBrainz (Recording-Suche) und das Cover Art Archive.
 * Beides ist ohne API-Schlüssel nutzbar. MusicBrainz erlaubt im Schnitt eine Anfrage pro Sekunde,
 * daher laufen Anfragen durch eine Warteschlange mit Mindestabstand; Ergebnisse werden im Speicher
 * gehalten. Den User-Agent setzt der Browser selbst.
 */
import { t } from '../i18n';

const MB_RECORDING_URL = 'https://musicbrainz.org/ws/2/recording';
const COVER_ART_URL = 'https://coverartarchive.org/release';
const RESULT_LIMIT = 12;
const MAX_RELEASES_PER_RECORDING = 3;
const MAX_SUGGESTIONS = 15;
const CACHE_SIZE = 50;

/** Etwas über 1 s, damit Schwankungen beim Timing das Limit nicht reißen. */
export const MIN_REQUEST_INTERVAL_MS = 1100;

export interface MusicBrainzQueryInput {
  title: string;
  artist?: string;
  album?: string;
}

export interface MusicBrainzSuggestion {
  /** Eindeutig je Aufnahme und Release. */
  id: string;
  recordingId: string;
  /** Release-MBID, Grundlage für das Cover; fehlt bei Aufnahmen ohne Release. */
  releaseId?: string;
  title: string;
  artist: string;
  album: string;
  albumArtist?: string;
  year?: number;
  durationSec?: number;
  trackNumber?: number;
  discNumber?: number;
}

export class MusicBrainzError extends Error {
  constructor(
    message: string,
    readonly kind: 'offline' | 'busy' | 'http' | 'response',
  ) {
    super(message);
    this.name = 'MusicBrainzError';
  }
}

// ---------------------------------------------------------------------------
// Query-Bau
// ---------------------------------------------------------------------------

/** Maskiert Text für eine Lucene-Phrase in Anführungszeichen (nur `\` und `"` sind dort Sonderzeichen). */
export function escapeLucenePhrase(value: string): string {
  return value.replace(/[\\"]/g, '\\$&').replace(/\s+/g, ' ').trim();
}

/** `recording:"Titel" AND artist:"Künstler" AND release:"Album"`; leere Teile entfallen, ohne Titel ''. */
export function buildRecordingQuery({ title, artist = '', album = '' }: MusicBrainzQueryInput): string {
  const parts: [string, string][] = [
    ['recording', title],
    ['artist', artist],
    ['release', album],
  ];
  if (title.trim() === '') {
    return '';
  }
  return parts
    .map(([field, value]) => [field, escapeLucenePhrase(value)] as const)
    .filter(([, value]) => value !== '')
    .map(([field, value]) => `${field}:"${value}"`)
    .join(' AND ');
}

export function buildSearchUrl(query: string, limit = RESULT_LIMIT): string {
  return `${MB_RECORDING_URL}?query=${encodeURIComponent(query)}&fmt=json&limit=${limit}`;
}

export const coverArtUrl = (releaseId: string, size: 'front-500' | 'front' = 'front-500'): string =>
  `${COVER_ART_URL}/${encodeURIComponent(releaseId)}/${size}`;

// ---------------------------------------------------------------------------
// Ergebnis-Mapping
// ---------------------------------------------------------------------------

interface MbArtistCredit {
  name?: string;
  joinphrase?: string;
  artist?: { name?: string };
}

interface MbRelease {
  id?: string;
  title?: string;
  date?: string;
  status?: string;
  'artist-credit'?: MbArtistCredit[];
  media?: { position?: number; track?: { number?: string }[] }[];
}

interface MbRecording {
  id?: string;
  title?: string;
  length?: number;
  'artist-credit'?: MbArtistCredit[];
  releases?: MbRelease[];
}

export function formatArtistCredit(credit: MbArtistCredit[] | undefined): string {
  return (credit ?? [])
    .map((part) => `${part.name ?? part.artist?.name ?? ''}${part.joinphrase ?? ''}`)
    .join('')
    .trim();
}

const positiveInt = (value: unknown): number | undefined => {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : undefined;
};

function yearOf(date: string | undefined): number | undefined {
  const match = /^(\d{4})/.exec(date ?? '');
  return match ? Number(match[1]) : undefined;
}

/** Offizielle Releases zuerst, dann das früheste Datum; Releases ohne Datum zuletzt. */
function compareReleases(a: MbRelease, b: MbRelease): number {
  const official = Number(b.status === 'Official') - Number(a.status === 'Official');
  if (official !== 0) {
    return official;
  }
  return (a.date || '9999').localeCompare(b.date || '9999');
}

/** Wandelt die JSON-Antwort der Recording-Suche in Vorschläge um (ein Eintrag je Aufnahme und Release). */
export function mapRecordings(json: unknown): MusicBrainzSuggestion[] {
  const recordings = (json as { recordings?: MbRecording[] } | null)?.recordings;
  if (!Array.isArray(recordings)) {
    return [];
  }
  const seen = new Set<string>();
  const suggestions: MusicBrainzSuggestion[] = [];

  for (const recording of recordings) {
    const title = recording.title?.trim();
    if (!recording.id || !title) {
      continue;
    }
    const artist = formatArtistCredit(recording['artist-credit']);
    const durationSec =
      typeof recording.length === 'number' && recording.length > 0
        ? Math.round(recording.length / 1000)
        : undefined;
    const releases = [...(recording.releases ?? [])]
      .filter((release) => release.id && release.title?.trim())
      .sort(compareReleases)
      .slice(0, MAX_RELEASES_PER_RECORDING);

    const base = { recordingId: recording.id, title, artist, ...(durationSec ? { durationSec } : {}) };
    if (releases.length === 0) {
      suggestions.push({ ...base, id: recording.id, album: '' });
      continue;
    }
    for (const release of releases) {
      const album = release.title?.trim() ?? '';
      const year = yearOf(release.date);
      const dedupeKey = `${title}|${artist}|${album}|${year ?? ''}`.toLowerCase();
      if (seen.has(dedupeKey)) {
        continue;
      }
      seen.add(dedupeKey);
      const medium = release.media?.[0];
      const trackNumber = positiveInt(medium?.track?.[0]?.number);
      const discNumber = positiveInt(medium?.position);
      const albumArtist = formatArtistCredit(release['artist-credit']);
      suggestions.push({
        ...base,
        id: `${recording.id}:${release.id}`,
        releaseId: release.id,
        album,
        ...(albumArtist ? { albumArtist } : {}),
        ...(year ? { year } : {}),
        ...(trackNumber ? { trackNumber } : {}),
        ...(discNumber ? { discNumber } : {}),
      });
    }
  }
  return suggestions.slice(0, MAX_SUGGESTIONS);
}

// ---------------------------------------------------------------------------
// Drosselung
// ---------------------------------------------------------------------------

export type Throttle = <T>(task: () => Promise<T>) => Promise<T>;

/**
 * Führt Aufgaben nacheinander aus und hält zwischen zwei Starts mindestens `minIntervalMs` Abstand.
 * Eine fehlgeschlagene Aufgabe hält die Warteschlange nicht an.
 */
export function createThrottle(minIntervalMs: number, now: () => number = Date.now): Throttle {
  let chain: Promise<unknown> = Promise.resolve();
  let lastStart = Number.NEGATIVE_INFINITY;
  return <T>(task: () => Promise<T>): Promise<T> => {
    const result = chain.then(async () => {
      const wait = lastStart + minIntervalMs - now();
      if (wait > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, wait));
      }
      lastStart = now();
      return task();
    });
    chain = result.catch(() => undefined);
    return result;
  };
}

const defaultThrottle = createThrottle(MIN_REQUEST_INTERVAL_MS);

/**
 * Die gemeinsame Drosselung für ALLE MusicBrainz-Anfragen der App (Recording-Suche und
 * Künstler-Anreicherung), damit das Limit von einer Anfrage pro Sekunde insgesamt gilt.
 */
export const musicBrainzThrottle: Throttle = defaultThrottle;
const defaultCache = new Map<string, MusicBrainzSuggestion[]>();

/** Leert den Standard-Cache (für Tests). */
export function clearSuggestionCache(): void {
  defaultCache.clear();
}

// ---------------------------------------------------------------------------
// Anfragen
// ---------------------------------------------------------------------------

export interface MusicBrainzDeps {
  fetchFn?: typeof fetch;
  throttle?: Throttle;
  cache?: Map<string, MusicBrainzSuggestion[]>;
  signal?: AbortSignal;
}

/** Sucht Aufnahmen; wirft `MusicBrainzError` mit verständlicher Meldung in der aktiven Sprache. */
export async function searchRecordings(
  input: MusicBrainzQueryInput,
  { fetchFn = (...args) => fetch(...args), throttle = defaultThrottle, cache = defaultCache, signal }: MusicBrainzDeps = {},
): Promise<MusicBrainzSuggestion[]> {
  const query = buildRecordingQuery(input);
  if (query === '') {
    return [];
  }
  const url = buildSearchUrl(query);
  const cached = cache.get(url);
  if (cached) {
    return cached;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new MusicBrainzError(t('musicBrainz.offline'), 'offline');
  }

  const suggestions = await throttle(async () => {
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
      throw new MusicBrainzError(
        t('musicBrainz.busy'),
        'busy',
      );
    }
    if (!response.ok) {
      throw new MusicBrainzError(t('musicBrainz.http', { status: String(response.status) }), 'http');
    }
    try {
      return mapRecordings(await response.json());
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
  cache.set(url, suggestions);
  return suggestions;
}

/**
 * Lädt das Frontcover eines Releases (erst `front-500`, dann `front`). Gibt bei jedem Fehler,
 * auch 404 (kein Cover vorhanden), still `null` zurück.
 */
export async function fetchCoverImage(
  releaseId: string,
  { fetchFn = (...args) => fetch(...args), signal }: Pick<MusicBrainzDeps, 'fetchFn' | 'signal'> = {},
): Promise<Blob | null> {
  for (const size of ['front-500', 'front'] as const) {
    try {
      const response = await fetchFn(coverArtUrl(releaseId, size), { signal });
      if (!response.ok) {
        continue;
      }
      const blob = await response.blob();
      if (blob.size > 0 && blob.type.startsWith('image/')) {
        return blob;
      }
    } catch {
      return null; // offline oder abgebrochen: kein zweiter Versuch
    }
  }
  return null;
}
