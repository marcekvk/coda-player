import { isTidalLoggedIn } from '../tidal/auth';
import {
  ResourceIndex,
  TIDAL_ME,
  TidalApiError,
  collectPages,
  fetchTidalUserId,
  listOf,
  mapTrackListPage,
  pickArtworkUrl,
  resolveEntry,
} from '../tidal/api';
import type { JsonApiResource, TidalRequestDeps } from '../tidal/api';
import { t } from '../i18n';
import { ProviderAuthError } from './types';
import type { ExternalPlaylist, ExternalPlaylistTracks, MusicProvider, ProviderCallOptions } from './types';
import type { AddTrackInput } from '../store/useCodaStore';

const PLAYLIST_COVER_WIDTH = 640;
const PLAYLIST_INCLUDE = 'items,items.coverArt';
const PLAYLIST_TRACK_INCLUDE = 'items,items.artists,items.albums,items.albums.artists,items.albums.coverArt';

export interface TidalProviderDeps extends TidalRequestDeps {
  /** Ob die Sitzung noch besteht; ohne sie gilt jeder 401 bzw. Token-Fehler als verlorene Sitzung. */
  isSessionActive?: () => boolean;
}

/** Playlist-Metadaten aus einer Ressource vom Typ `playlists`. */
export function mapTidalPlaylist(
  resource: JsonApiResource,
  index: ResourceIndex,
  userId: string,
): ExternalPlaylist | null {
  const name = typeof resource.attributes?.name === 'string' ? resource.attributes.name.trim() : '';
  if (resource.type !== 'playlists' || !resource.id || !name) {
    return null;
  }
  const description = typeof resource.attributes?.description === 'string' ? resource.attributes.description.trim() : '';
  const count = resource.attributes?.numberOfItems;
  const coverUrl = pickArtworkUrl(index.related(resource, 'coverArt')[0], PLAYLIST_COVER_WIDTH);
  const owners = resource.relationships?.owners?.data;
  const ownerRefs = Array.isArray(owners) ? owners : owners ? [owners] : [];
  return {
    externalId: resource.id,
    name,
    ...(description ? { description } : {}),
    ...(coverUrl ? { coverUrl } : {}),
    trackCount: typeof count === 'number' ? count : null,
    isOwn: ownerRefs.some((ref) => ref.id === userId),
  };
}

/**
 * Tidal als Playlist-Quelle (nur lesend). Gefolgte und eigene Playlists stehen in der Mediathek unter
 * `userCollectionPlaylists`; Titel kommen über `/playlists/{id}/relationships/items`.
 */
export function createTidalProvider(deps: TidalProviderDeps = {}): MusicProvider {
  const { isSessionActive = isTidalLoggedIn, ...requestDeps } = deps;

  const wrap = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      if (error instanceof ProviderAuthError) {
        throw error;
      }
      if (error instanceof TidalApiError ? error.status === 401 : !isSessionActive()) {
        throw new ProviderAuthError(error instanceof Error ? error.message : t('tidal.msg.expired'));
      }
      throw error;
    }
  };

  return {
    source: 'tidal',

    listPlaylists: ({ onProgress }: ProviderCallOptions = {}) =>
      wrap(async () => {
        const userId = await fetchTidalUserId(requestDeps);
        const playlists: ExternalPlaylist[] = [];
        await collectPages(
          `/userCollectionPlaylists/${TIDAL_ME}/relationships/items?collectionView=FLAT&include=${PLAYLIST_INCLUDE}`,
          requestDeps,
          (document) => {
            const index = new ResourceIndex(document.included ?? []);
            for (const entry of listOf(document)) {
              const resource = resolveEntry(entry, index);
              const mapped = resource ? mapTidalPlaylist(resource, index, userId) : null;
              if (mapped) {
                playlists.push(mapped);
              }
            }
            onProgress?.(playlists.length, playlists.length);
          },
        );
        return playlists;
      }),

    getPlaylistTracks: (externalId, { onProgress }: ProviderCallOptions = {}) =>
      wrap(async (): Promise<ExternalPlaylistTracks> => {
        const tracks: AddTrackInput[] = [];
        let skipped = 0;
        await collectPages(
          `/playlists/${encodeURIComponent(externalId)}/relationships/items?include=${PLAYLIST_TRACK_INCLUDE}`,
          requestDeps,
          (document) => {
            skipped += mapTrackListPage(document, tracks);
            onProgress?.(tracks.length + skipped, tracks.length + skipped);
          },
        );
        return { tracks, skipped };
      }),
  };
}
