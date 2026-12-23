/**
 * Spotify-Künstlerdaten (Bild und Genres) für Künstler, die aus Spotify stammen.
 *
 * Die Spotify-Web-API liefert im Künstler-Objekt Bilder und Genres, aber KEINE Biografie; der Text
 * kommt aus Wikipedia (siehe artistSources.ts). Coda speichert keine Künstler-IDs der Spotify-Titel,
 * und es gibt keine neuen Store-Felder. Die Künstler-ID wird deshalb einmal per Spotify-Suche
 * (`artist:"NAME"`) ermittelt und samt Ergebnis im Cache `coda-enrich` abgelegt (Schlüssel
 * `spotify:<normalisierter Name>`, Treffer 30 Tage, "nicht gefunden" 7 Tage). Zugeordnet wird nur
 * bei exakt gleichem Namen (normalisiert); bei mehreren exakten Treffern gewinnt der mit der
 * höchsten Beliebtheit (`popularity`, falls geliefert), sonst der erste (Spotify sortiert nach Relevanz).
 *
 * Nur mit gültiger Sitzung (`spotifyRequest` holt das Token); ohne Sitzung wird nichts angefragt.
 * Gesendet wird nur der Künstlername. Keine Änderung an Scope oder Anmeldung (die Suche braucht
 * keinen eigenen Scope).
 */
import { normalizeArtistName } from '../utils/artists';
import { spotifyRequest } from '../spotify/api';
import type { RequestDeps, SpotifyImage } from '../spotify/api';
import { artistCacheKey } from './artistSources';
import { isFresh, readCachedSpotifyArtist, writeCachedSpotifyArtist } from './artistCache';
import type { CachedSpotifyArtist, SpotifyArtistInfo } from './artistCache';

export type SpotifyArtistResult =
  | { status: 'found'; artist: SpotifyArtistInfo; fromCache: boolean }
  | { status: 'missing'; fromCache: boolean }
  /** Keine Sitzung, Netzfehler, Limit oder unlesbare Antwort: nichts wurde zwischengespeichert. */
  | { status: 'error' };

export interface SpotifyArtistCacheApi {
  read: (key: string) => Promise<CachedSpotifyArtist | null>;
  write: (key: string, entry: CachedSpotifyArtist) => Promise<void>;
}

export interface SpotifyArtistDeps extends RequestDeps {
  cache?: SpotifyArtistCacheApi;
  now?: () => number;
  signal?: AbortSignal;
  /** Besteht eine Spotify-Sitzung? Standard: ja, `getToken` wirft sonst. */
  isConnected?: () => boolean;
}

interface SearchArtist {
  id?: unknown;
  name?: unknown;
  genres?: unknown;
  images?: unknown;
  popularity?: unknown;
}

const defaultCache: SpotifyArtistCacheApi = { read: readCachedSpotifyArtist, write: writeCachedSpotifyArtist };

/** Gewünschte Bildbreite (Kopf der Künstlerseite, bis 144 px bei 2x Dichte). */
const PREFERRED_IMAGE_WIDTH = 320;

export const buildSpotifyArtistSearchPath = (name: string): string =>
  `/search?${new URLSearchParams({ q: `artist:"${name.replace(/"/g, ' ')}"`, type: 'artist', limit: '10' }).toString()}`;

function pickImage(images: unknown): string | undefined {
  if (!Array.isArray(images)) {
    return undefined;
  }
  const valid = images.filter(
    (image): image is SpotifyImage => !!image && typeof (image as SpotifyImage).url === 'string' && /^https:\/\//.test((image as SpotifyImage).url),
  );
  const best = [...valid].sort(
    (a, b) =>
      Math.abs((a.width ?? PREFERRED_IMAGE_WIDTH) - PREFERRED_IMAGE_WIDTH) -
      Math.abs((b.width ?? PREFERRED_IMAGE_WIDTH) - PREFERRED_IMAGE_WIDTH),
  )[0];
  return best?.url;
}

/**
 * Ordnet den gesuchten Namen einem Treffer der Spotify-Suche zu: exakter Name (normalisiert), bei
 * mehreren der beliebteste. Kein unscharfer Treffer: lieber kein Bild als das eines anderen Künstlers.
 */
export function pickSpotifyArtist(name: string, candidates: readonly SearchArtist[] | undefined): SpotifyArtistInfo | null {
  const wanted = normalizeArtistName(name);
  if (!wanted || !candidates) {
    return null;
  }
  const exact = candidates.filter(
    (candidate) =>
      typeof candidate?.id === 'string' &&
      candidate.id !== '' &&
      typeof candidate.name === 'string' &&
      normalizeArtistName(candidate.name) === wanted,
  );
  if (exact.length === 0) {
    return null;
  }
  const popularity = (candidate: SearchArtist) => (typeof candidate.popularity === 'number' ? candidate.popularity : -1);
  // `sort` ist stabil: bei gleicher Beliebtheit bleibt die Relevanz-Reihenfolge von Spotify.
  const best = [...exact].sort((a, b) => popularity(b) - popularity(a))[0];
  const imageUrl = pickImage(best.images);
  return {
    id: best.id as string,
    name: best.name as string,
    genres: Array.isArray(best.genres) ? best.genres.filter((genre): genre is string => typeof genre === 'string') : [],
    ...(imageUrl ? { imageUrl } : {}),
  };
}

/**
 * Bild und Genres eines Künstlers von Spotify: aus dem Cache (gültig), sonst per Suche. Fehler
 * (keine Sitzung, Netz, Limit) ergeben `error` und werden nicht zwischengespeichert; der Aufrufer
 * fällt dann auf die nächste Quelle zurück. Wirft nur bei Abbruch (`AbortError`).
 */
export async function fetchSpotifyArtist(
  name: string,
  { cache = defaultCache, now = Date.now, signal, isConnected = () => true, ...requestDeps }: SpotifyArtistDeps = {},
): Promise<SpotifyArtistResult> {
  const normalized = normalizeArtistName(name);
  if (!normalized) {
    return { status: 'missing', fromCache: false };
  }
  if (!isConnected()) {
    return { status: 'error' };
  }
  const key = artistCacheKey('spotify', normalized);
  const cached = await cache.read(key);
  if (cached && isFresh(cached, now())) {
    return cached.status === 'found'
      ? { status: 'found', artist: cached.artist, fromCache: true }
      : { status: 'missing', fromCache: true };
  }
  const stale = (): SpotifyArtistResult =>
    cached?.status === 'found' ? { status: 'found', artist: cached.artist, fromCache: true } : { status: 'error' };

  try {
    const response = await spotifyRequest(buildSpotifyArtistSearchPath(name), { signal }, requestDeps);
    if (!response.ok) {
      // 401/403/429/5xx: der Aufrufer fällt auf die nächste Quelle zurück (Hinweis nur "Infos nicht verfügbar").
      return stale();
    }
    const body = (await response.json()) as { artists?: { items?: SearchArtist[] } };
    const artist = pickSpotifyArtist(name, body?.artists?.items);
    if (!artist) {
      await cache.write(key, { status: 'missing', fetchedAt: now() });
      return { status: 'missing', fromCache: false };
    }
    await cache.write(key, { status: 'found', fetchedAt: now(), artist });
    return { status: 'found', artist, fromCache: false };
  } catch (error) {
    if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
      throw error instanceof DOMException ? error : new DOMException('Abgebrochen', 'AbortError');
    }
    // Keine Sitzung (getToken wirft), Netzfehler oder unlesbare Antwort.
    return stale();
  }
}
