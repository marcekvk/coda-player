import { t } from '../i18n';
import type { AddTrackInput } from '../store/useCodaStore';
import { getTidalAccessToken } from './auth';
import { TIDAL_API_URL } from './config';

/**
 * Tidal-Web-API (JSON:API unter `openapi.tidal.com/v2`). Pfade und Attributnamen stammen aus den
 * generierten Typen des offiziellen `@tidal-music/api` (0.71.0).
 */

export class TidalApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'TidalApiError';
    this.status = status;
  }
}

export interface ResourceIdentifier {
  id: string;
  type: string;
}

export interface JsonApiResource extends ResourceIdentifier {
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data?: ResourceIdentifier | ResourceIdentifier[] | null }>;
}

export interface JsonApiDocument {
  data?: ResourceIdentifier | ResourceIdentifier[] | JsonApiResource | JsonApiResource[] | null;
  included?: JsonApiResource[];
  links?: { next?: string | null };
}

export interface TidalRequestDeps {
  fetchFn?: typeof fetch;
  getToken?: () => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
}

const MAX_RETRIES = 5;
const DEFAULT_RETRY_MS = 1000;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** GET gegen die Tidal-API; Pfade relativ zu `/v2` oder absolute `https://openapi.tidal.com`-Links (Paginierung). */
export async function tidalGet(path: string, deps: TidalRequestDeps = {}): Promise<JsonApiDocument> {
  const fetchFn = deps.fetchFn ?? fetch;
  const getToken = deps.getToken ?? (() => getTidalAccessToken(fetchFn));
  const sleep = deps.sleep ?? defaultSleep;
  const url = path.startsWith('https://') ? path : `${TIDAL_API_URL}${path}`;
  if (!url.startsWith(TIDAL_API_URL)) {
    throw new TidalApiError(0, t('tidal.msg.apiError', { status: '0' }));
  }

  for (let attempt = 0; ; attempt += 1) {
    const token = await getToken();
    const response = await fetchFn(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.api+json' },
    });
    if (response.status === 429 && attempt < MAX_RETRIES) {
      const retryAfter = Number(response.headers.get('Retry-After'));
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : DEFAULT_RETRY_MS);
      continue;
    }
    if (!response.ok) {
      throw new TidalApiError(response.status, await errorMessage(response));
    }
    return (await response.json()) as JsonApiDocument;
  }
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { errors?: { detail?: string }[] };
    const detail = body.errors?.[0]?.detail;
    if (detail) {
      return detail;
    }
  } catch {
    // Kein JSON: unten die allgemeine Meldung.
  }
  return t('tidal.msg.apiError', { status: String(response.status) });
}

/** Nachschlagetabelle der mitgelieferten `included`-Ressourcen (Typ + ID). */
export class ResourceIndex {
  private readonly byKey = new Map<string, JsonApiResource>();

  constructor(resources: readonly JsonApiResource[] = []) {
    this.add(resources);
  }

  add(resources: readonly JsonApiResource[]): void {
    for (const resource of resources) {
      this.byKey.set(`${resource.type}:${resource.id}`, resource);
    }
  }

  get(ref: ResourceIdentifier | null | undefined): JsonApiResource | undefined {
    return ref ? this.byKey.get(`${ref.type}:${ref.id}`) : undefined;
  }

  /** Alle Ziele einer Beziehung (ein oder mehrere), aufgelöst; unbekannte fallen weg. */
  related(resource: JsonApiResource | undefined, relationship: string): JsonApiResource[] {
    const data = resource?.relationships?.[relationship]?.data;
    const refs = Array.isArray(data) ? data : data ? [data] : [];
    return refs.flatMap((ref) => {
      const found = this.get(ref);
      return found ? [found] : [];
    });
  }
}

/** Liest alle Seiten einer Liste; jede Seite wird mit ihren `included`-Ressourcen übergeben. */
export async function collectPages(
  firstPath: string,
  deps: TidalRequestDeps,
  onPage: (document: JsonApiDocument) => void,
): Promise<void> {
  let next: string | null = firstPath;
  while (next) {
    const document: JsonApiDocument = await tidalGet(next, deps);
    onPage(document);
    next = document.links?.next ?? null;
  }
}

/** Ob die Antwort eine Ressourcenliste ist (Identifier oder volle Ressourcen). */
export function listOf(document: JsonApiDocument): (ResourceIdentifier | JsonApiResource)[] {
  const data = document.data;
  if (Array.isArray(data)) {
    return data;
  }
  return data ? [data] : [];
}

/** Volle Ressource zu einem Eintrag der Liste: die `included`-Ressource, sonst der Eintrag selbst (mit Attributen). */
export function resolveEntry(entry: ResourceIdentifier | JsonApiResource, index: ResourceIndex): JsonApiResource | undefined {
  const found = index.get(entry);
  if (found) {
    return found;
  }
  return 'attributes' in entry ? entry : undefined;
}

// ---------------------------------------------------------------------------
// Attribute
// ---------------------------------------------------------------------------

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

/** ISO-8601-Dauer ("PT3M20.5S", "PT1H2M") in ganzen Sekunden; ungültig ergibt 0. */
export function parseIsoDuration(value: unknown): number {
  const match = /^P(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)$/.exec(text(value));
  if (!match) {
    return 0;
  }
  const [, hours = '0', minutes = '0', seconds = '0'] = match;
  return Math.round(Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds));
}

/** Jahr aus "2019-04-12" bzw. "2019"; sonst undefined. */
export function yearOf(releaseDate: unknown): number | undefined {
  const match = /^(\d{4})/.exec(text(releaseDate));
  return match ? Number(match[1]) : undefined;
}

/** https-Adresse des Covers, die Breite am nächsten an `preferredWidth`; leer, wenn keines da ist. */
export function pickArtworkUrl(artwork: JsonApiResource | undefined, preferredWidth: number): string {
  const files = Array.isArray(artwork?.attributes?.files) ? (artwork?.attributes?.files as unknown[]) : [];
  const candidates = files.flatMap((file) => {
    const entry = file as { href?: unknown; meta?: { width?: unknown } };
    const href = text(entry.href);
    if (!href.startsWith('https://')) {
      return [];
    }
    const width = typeof entry.meta?.width === 'number' ? entry.meta.width : preferredWidth;
    return [{ href, width }];
  });
  candidates.sort((a, b) => Math.abs(a.width - preferredWidth) - Math.abs(b.width - preferredWidth));
  return candidates[0]?.href ?? '';
}

const TRACK_COVER_WIDTH = 320;

/** Tidal führt Zusätze wie "Remastered 2011" getrennt vom Titel und zeigt sie in Klammern dahinter. */
function titleWithVersion(title: string, version: string): string {
  return title && version && !title.toLowerCase().includes(version.toLowerCase()) ? `${title} (${version})` : title;
}

/** Ein Tidal-Titel als Coda-Eingabe; `null` für Einträge ohne Titel oder ohne ID. Album und Künstler kommen aus `index`. */
export function mapTidalTrack(resource: JsonApiResource, index: ResourceIndex): AddTrackInput | null {
  const title = titleWithVersion(text(resource.attributes?.title), text(resource.attributes?.version));
  if (!resource.id || !title || resource.type !== 'tracks') {
    return null;
  }
  const artists = index.related(resource, 'artists').map((artist) => text(artist.attributes?.name)).filter(Boolean);
  const album = index.related(resource, 'albums')[0];
  const albumArtist = index.related(album, 'artists').map((artist) => text(artist.attributes?.name)).filter(Boolean);
  const year = yearOf(album?.attributes?.releaseDate);
  const trackNumber = positiveInt(resource.attributes?.trackNumber);
  const discNumber = positiveInt(resource.attributes?.volumeNumber);
  const coverUrl = pickArtworkUrl(index.related(album, 'coverArt')[0], TRACK_COVER_WIDTH);
  return {
    isrc: text(resource.attributes?.isrc),
    title,
    artist: artists.join(', ') || text(albumArtist[0]),
    album: text(album?.attributes?.title),
    ...(albumArtist.length > 0 ? { albumArtist: albumArtist.join(', ') } : {}),
    ...(trackNumber !== undefined ? { trackNumber } : {}),
    ...(discNumber !== undefined ? { discNumber } : {}),
    ...(year !== undefined ? { year } : {}),
    durationSec: parseIsoDuration(resource.attributes?.duration),
    coverUrl,
    source: 'tidal',
    sourceId: resource.id,
    ...(album ? { tidalAlbumId: album.id } : {}),
  };
}

// ---------------------------------------------------------------------------
// Benutzer und Lieblingstitel
// ---------------------------------------------------------------------------

/**
 * Platzhalter für den angemeldeten Nutzer in den Mediathek-Pfaden. Die ID aus `/users/me` lehnt Tidal dort ab
 * ("Must be a Base62-encoded user ID").
 */
export const TIDAL_ME = 'me';

/** Die ID des angemeldeten Nutzers (nur zum Erkennen eigener Playlists, nicht für die Mediathek-Pfade). */
export async function fetchTidalUserId(deps: TidalRequestDeps = {}): Promise<string> {
  const document = await tidalGet('/users/me', deps);
  const user = listOf(document)[0];
  const id = user && 'id' in user ? text(user.id) : '';
  if (!id) {
    throw new TidalApiError(0, t('tidal.msg.apiError', { status: '0' }));
  }
  return id;
}

export interface TidalTrackList {
  tracks: AddTrackInput[];
  /** Einträge, die nicht übernommen werden (Videos, Titel ohne Titelangabe). */
  skipped: number;
}

/** Alle Titel aus einer Liste mit Beziehung `items` (Mediathek oder Playlist). */
export function mapTrackListPage(document: JsonApiDocument, tracks: AddTrackInput[]): number {
  const index = new ResourceIndex(document.included ?? []);
  let skipped = 0;
  for (const entry of listOf(document)) {
    const resource = resolveEntry(entry, index);
    const input = resource ? mapTidalTrack(resource, index) : null;
    if (input) {
      tracks.push(input);
    } else {
      skipped += 1;
    }
  }
  return skipped;
}

const TRACK_INCLUDE = 'items,items.artists,items.albums,items.albums.artists,items.albums.coverArt';

/**
 * Die Mediathek des Nutzers: gespeicherte Titel (`userCollectionTracks`) und alle Titel der gespeicherten Alben
 * (`userCollectionAlbums`). Titel, die in beidem stehen, kommen nur einmal vor.
 */
export async function fetchTidalLibrary(
  deps: TidalRequestDeps & { onProgress?: (loaded: number) => void } = {},
): Promise<TidalTrackList> {
  const byId = new Map<string, AddTrackInput>();
  let skipped = 0;
  const readTracks = (path: string) =>
    collectPages(`${path}/relationships/items?include=${TRACK_INCLUDE}`, deps, (document) => {
      const page: AddTrackInput[] = [];
      skipped += mapTrackListPage(document, page);
      for (const track of page) {
        const key = track.sourceId ?? '';
        if (!byId.has(key)) {
          byId.set(key, track);
        }
      }
      deps.onProgress?.(byId.size);
    });

  await readTracks(`/userCollectionTracks/${TIDAL_ME}`);
  const albumIds: string[] = [];
  await collectPages(`/userCollectionAlbums/${TIDAL_ME}/relationships/items`, deps, (document) => {
    albumIds.push(...listOf(document).filter((entry) => entry.type === 'albums').map((entry) => entry.id));
  });
  for (const albumId of albumIds) {
    try {
      await readTracks(`/albums/${encodeURIComponent(albumId)}`);
    } catch (error) {
      // Ein nicht mehr verfügbares Album (404) hält den Import nicht auf.
      if (!(error instanceof TidalApiError) || error.status !== 404) {
        throw error;
      }
      skipped += 1;
    }
  }
  return { tracks: [...byId.values()], skipped };
}
