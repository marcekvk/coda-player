import { useCodaStore } from '../store/useCodaStore';
import { t } from '../i18n';
import type { AddTrackInput } from '../store/useCodaStore';
import { SPOTIFY_API_URL } from './config';
import { getAccessToken } from './auth';

type FetchFn = typeof fetch;

export class SpotifyApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'SpotifyApiError';
    this.status = status;
  }
}

export interface RequestDeps {
  fetchFn?: FetchFn;
  getToken?: () => Promise<string>;
  /** Wartezeit bei HTTP 429; austauschbar für Tests. */
  sleep?: (ms: number) => Promise<void>;
}

const MAX_RETRIES = 3;
const MAX_RETRY_WAIT_MS = 10_000;
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Anfrage mit Bearer-Token; bei HTTP 429 wird nach `Retry-After` wiederholt. */
export async function spotifyRequest(
  pathOrUrl: string,
  init: RequestInit = {},
  { fetchFn = fetch, getToken = getAccessToken, sleep = defaultSleep }: RequestDeps = {},
): Promise<Response> {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${SPOTIFY_API_URL}${pathOrUrl}`;
  for (let attempt = 0; ; attempt += 1) {
    const token = await getToken();
    const response = await fetchFn(url, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    });
    if (response.status !== 429 || attempt >= MAX_RETRIES) {
      return response;
    }
    const retryAfterSec = Number(response.headers.get('Retry-After'));
    const waitMs = Number.isFinite(retryAfterSec) ? retryAfterSec * 1000 : 1000;
    await sleep(Math.min(MAX_RETRY_WAIT_MS, Math.max(0, waitMs)));
  }
}

/** Wandelt eine Fehlerantwort in einen verständlichen Fehler um. */
export async function toApiError(response: Response): Promise<SpotifyApiError> {
  let detail = '';
  try {
    const body = (await response.json()) as { error?: { message?: string } | string };
    detail = typeof body.error === 'string' ? body.error : (body.error?.message ?? '');
  } catch {
    detail = '';
  }
  if (response.status === 401) {
    return new SpotifyApiError(401, t('api.invalidSession'));
  }
  if (response.status === 403) {
    return new SpotifyApiError(
      403,
      t('api.forbidden'),
    );
  }
  return new SpotifyApiError(
    response.status,
    detail
      ? t('api.requestFailedDetail', { status: String(response.status), detail })
      : t('api.requestFailed', { status: String(response.status) }),
  );
}

// ---------------------------------------------------------------------------
// Gespeicherte Titel ("Lieblingssongs")
// ---------------------------------------------------------------------------

export interface SpotifyImage {
  url: string;
  width: number | null;
  height: number | null;
}

export interface SpotifyTrackObject {
  id: string | null;
  name: string;
  type?: string;
  is_local?: boolean;
  duration_ms: number;
  external_ids?: { isrc?: string };
  artists: { name: string }[];
  album: { name: string; images?: SpotifyImage[]; artists?: { name: string }[] };
}

export interface SpotifySavedTrackItem {
  added_at?: string;
  track: SpotifyTrackObject | null;
}

interface SavedTracksPage {
  items: SpotifySavedTrackItem[];
  next: string | null;
  total: number;
}

const PREFERRED_COVER_WIDTH = 300;

/** Das Bild, dessen Breite `preferredWidth` am nächsten kommt (Standard 300 px: genug für die Tabelle, klein genug zum Laden). */
export function pickCover(images: SpotifyImage[] | undefined, preferredWidth: number = PREFERRED_COVER_WIDTH): string {
  if (!images || images.length === 0) {
    return '';
  }
  const best = [...images].sort(
    (a, b) =>
      Math.abs((a.width ?? preferredWidth) - preferredWidth) - Math.abs((b.width ?? preferredWidth) - preferredWidth),
  )[0];
  return best.url;
}

/** Spotify-Titel in Coda-Eingabe umwandeln; `null` für lokale Dateien, Episoden und gelöschte Titel. */
export function mapSavedTrack(item: SpotifySavedTrackItem): AddTrackInput | null {
  const track = item.track;
  if (!track || !track.id || track.is_local || (track.type && track.type !== 'track')) {
    return null;
  }
  // Die Album-Künstler (nicht die Titelkünstler) bestimmen, zu welchem Album ein Titel gehört.
  // Ohne sie würde jeder Titel eines Albums mit anderer Künstlerangabe ein eigenes Album bilden.
  const albumArtist = (track.album.artists ?? []).map((artist) => artist.name).join(', ').trim();
  return {
    isrc: track.external_ids?.isrc ?? '',
    title: track.name,
    artist: track.artists.map((artist) => artist.name).join(', '),
    album: track.album.name,
    ...(albumArtist ? { albumArtist } : {}),
    durationSec: Math.round(track.duration_ms / 1000),
    coverUrl: pickCover(track.album.images),
    source: 'spotify',
    sourceId: track.id,
  };
}

export async function fetchSavedTracks(
  deps: RequestDeps & { onProgress?: (loaded: number, total: number) => void } = {},
): Promise<SpotifySavedTrackItem[]> {
  const items: SpotifySavedTrackItem[] = [];
  let next: string | null = '/me/tracks?limit=50';
  while (next) {
    const response: Response = await spotifyRequest(next, {}, deps);
    if (!response.ok) {
      throw await toApiError(response);
    }
    const page = (await response.json()) as SavedTracksPage;
    items.push(...page.items);
    deps.onProgress?.(items.length, page.total);
    next = page.next;
  }
  return items;
}

export interface ImportSummary {
  total: number;
  created: number;
  /** Titel, die schon in Coda waren (per ISRC oder Spotify-ID) und nur ergänzt wurden. */
  merged: number;
  skipped: number;
}

export function importTracks(
  items: SpotifySavedTrackItem[],
  addTrack: (input: AddTrackInput) => { status: 'created' | 'merged' } = (input) =>
    useCodaStore.getState().addTrackToCoda(input),
): ImportSummary {
  const summary: ImportSummary = { total: items.length, created: 0, merged: 0, skipped: 0 };
  for (const item of items) {
    const input = mapSavedTrack(item);
    if (!input) {
      summary.skipped += 1;
      continue;
    }
    if (addTrack(input).status === 'created') {
      summary.created += 1;
    } else {
      summary.merged += 1;
    }
  }
  return summary;
}
