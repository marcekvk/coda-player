import { t } from '../i18n';
import { SpotifyApiError, mapSavedTrack, pickCover, spotifyRequest, toApiError } from '../spotify/api';
import type { RequestDeps, SpotifyImage, SpotifyTrackObject } from '../spotify/api';
import { isLoggedIn } from '../spotify/auth';
import { ProviderAuthError } from './types';
import type { AddTrackInput } from '../store/useCodaStore';
import type { ExternalPlaylist, ExternalPlaylistTracks, MusicProvider, ProviderCallOptions } from './types';

const PLAYLISTS_PAGE_SIZE = 50;
const ITEMS_PAGE_SIZE = 100;

/** Spotify nennt die Titelzahl je nach API-Stand `tracks` oder (seit 2026) `items`. */
interface SpotifyCountRef {
  total?: number;
}

export interface SpotifyPlaylistObject {
  id: string;
  name: string;
  description?: string | null;
  collaborative?: boolean;
  snapshot_id?: string;
  owner?: { id?: string; display_name?: string | null };
  images?: SpotifyImage[] | null;
  tracks?: SpotifyCountRef;
  items?: SpotifyCountRef;
}

/** Eintrag einer Playlist; das Titelobjekt heißt `track` (alt) bzw. `item` (seit 2026). */
export interface SpotifyPlaylistItem {
  track?: SpotifyTrackObject | null;
  item?: SpotifyTrackObject | null;
}

interface Page<T> {
  items: T[];
  next: string | null;
  total?: number;
}

export interface SpotifyProviderDeps extends RequestDeps {
  /** Ob noch eine Sitzung besteht; nach einem Fehler entscheidet das über "Sitzung abgelaufen". */
  isSessionActive?: () => boolean;
}

const HTML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
  '&#39;': "'",
};

/** Spotify liefert Beschreibungen HTML-escaped. */
function decodeEntities(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#x27|#39);/g, (entity) => HTML_ENTITIES[entity] ?? entity);
}

/** Die Detailansicht zeigt das Cover groß: ein Bild nahe 640 px (Spotify liefert für Playlists meist 640 px, bei Mosaiken 300 px). */
const PLAYLIST_COVER_WIDTH = 640;

export function mapSpotifyPlaylist(playlist: SpotifyPlaylistObject, currentUserId: string | null): ExternalPlaylist {
  const description = playlist.description ? decodeEntities(playlist.description).trim() : '';
  const ownerId = playlist.owner?.id;
  const picked = pickCover(playlist.images ?? undefined, PLAYLIST_COVER_WIDTH);
  const coverUrl = picked.startsWith('https://') ? picked : '';
  return {
    externalId: playlist.id,
    name: playlist.name,
    ...(description ? { description } : {}),
    ...(coverUrl ? { coverUrl } : {}),
    trackCount: playlist.items?.total ?? playlist.tracks?.total ?? null,
    ...(playlist.owner?.display_name ? { ownerName: playlist.owner.display_name } : {}),
    isOwn: currentUserId !== null && ownerId === currentUserId,
    ...(playlist.snapshot_id ? { snapshotId: playlist.snapshot_id } : {}),
  };
}

export function mapPlaylistItem(item: SpotifyPlaylistItem): AddTrackInput | null {
  return mapSavedTrack({ track: item.item ?? item.track ?? null });
}

function playlistAccessError(status: number): SpotifyApiError | null {
  if (status === 403) {
    return new SpotifyApiError(403, t('api.playlistForbidden'));
  }
  if (status === 404) {
    return new SpotifyApiError(404, t('api.playlistNotFound'));
  }
  return null;
}

/** Bestehende Sitzungen kennen die Playlist-Scopes noch nicht; Spotify antwortet dann mit 403. */
function listAccessError(status: number): SpotifyApiError | null {
  if (status === 403) {
    return new SpotifyApiError(403, t('api.listForbidden'));
  }
  return null;
}

/**
 * Spotify als Playlist-Quelle. Titel kommen über `/playlists/{id}/items`; ältere API-Stände
 * kennen nur `/playlists/{id}/tracks` und werden bei 404 als Rückfall versucht.
 */
export function createSpotifyProvider(deps: SpotifyProviderDeps = {}): MusicProvider {
  const { isSessionActive = isLoggedIn, ...requestDeps } = deps;

  /** Fehler der Anfrage einordnen: eine verlorene Sitzung beendet den ganzen Sync. */
  const wrap = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      if (error instanceof ProviderAuthError) {
        throw error;
      }
      if (error instanceof SpotifyApiError ? error.status === 401 : !isSessionActive()) {
        throw new ProviderAuthError(
          error instanceof Error ? error.message : t('auth.expired'),
        );
      }
      throw error;
    }
  };

  const getJson = async <T>(path: string, mapError?: (status: number) => Error | null): Promise<T> => {
    const response = await spotifyRequest(path, {}, requestDeps);
    if (!response.ok) {
      throw mapError?.(response.status) ?? (await toApiError(response));
    }
    return (await response.json()) as T;
  };

  /** Eine Seite Playlist-Einträge; fehlt `items`, gibt Spotify den Inhalt nicht frei (kein "leer"). */
  const getItemsPage = async (path: string): Promise<Page<SpotifyPlaylistItem>> => {
    const page = await getJson<Page<SpotifyPlaylistItem>>(path, playlistAccessError);
    if (!Array.isArray(page.items)) {
      throw playlistAccessError(403) as SpotifyApiError;
    }
    return page;
  };

  async function fetchCurrentUserId(): Promise<string | null> {
    const me = await getJson<{ id?: string }>('/me', listAccessError);
    return me.id ?? null;
  }

  async function fetchItemsFirstPage(externalId: string): Promise<Page<SpotifyPlaylistItem>> {
    const id = encodeURIComponent(externalId);
    try {
      return await getItemsPage(`/playlists/${id}/items?limit=${ITEMS_PAGE_SIZE}`);
    } catch (error) {
      if (!(error instanceof SpotifyApiError) || error.status !== 404) {
        throw error;
      }
      // Rückfall auf den früheren Endpunktnamen; scheitert auch er, bleibt es bei der 404.
      return getItemsPage(`/playlists/${id}/tracks?limit=${ITEMS_PAGE_SIZE}`);
    }
  }

  return {
    source: 'spotify',

    listPlaylists: ({ onProgress }: ProviderCallOptions = {}) =>
      wrap(async () => {
        const currentUserId = await fetchCurrentUserId();
        const playlists: ExternalPlaylist[] = [];
        let next: string | null = `/me/playlists?limit=${PLAYLISTS_PAGE_SIZE}`;
        while (next) {
          const page: Page<SpotifyPlaylistObject | null> = await getJson(next, listAccessError);
          // Gelöschte oder gesperrte Einträge kommen vereinzelt als null.
          for (const playlist of page.items) {
            if (playlist?.id) {
              playlists.push(mapSpotifyPlaylist(playlist, currentUserId));
            }
          }
          onProgress?.(playlists.length, page.total ?? playlists.length);
          next = page.next;
        }
        return playlists;
      }),

    getPlaylistTracks: (externalId, { onProgress }: ProviderCallOptions = {}) =>
      wrap(async (): Promise<ExternalPlaylistTracks> => {
        const tracks: AddTrackInput[] = [];
        let skipped = 0;
        let loaded = 0;
        let page = await fetchItemsFirstPage(externalId);
        for (;;) {
          for (const item of page.items) {
            const input = mapPlaylistItem(item);
            if (input) {
              tracks.push(input);
            } else {
              skipped += 1;
            }
          }
          loaded += page.items.length;
          onProgress?.(loaded, page.total ?? loaded);
          if (!page.next) {
            break;
          }
          page = await getItemsPage(page.next);
        }
        return { tracks, skipped };
      }),
  };
}
