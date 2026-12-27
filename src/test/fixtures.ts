import { useCodaStore } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';

export function makeTrack(id: string, overrides: Partial<CodaTrack> = {}): CodaTrack {
  return {
    id,
    isrc: `ISRC${id.toUpperCase().padEnd(8, '0')}`,
    title: `Titel ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    durationSec: 2,
    coverUrl: '',
    sources: ['local'],
    activeSource: 'local',
    addedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** Setzt den Store auf einen leeren, definierten Ausgangszustand zurück. */
export function resetStore(tracks: CodaTrack[] = []): void {
  localStorage.clear();
  useCodaStore.setState({
    currentTrack: null,
    isPlaying: false,
    progressSec: 0,
    volume: 0.8,
    tracks,
    playlists: [],
    folders: [],
    localSources: [],
    searchQuery: '',
    sourceFilter: 'all',
    shelfAlbumKeys: [],
    artistEdits: {},
    artistInfo: {},
    favoritesPlaylistId: null,
    records: [],
    wishlist: [],
    librarySnapshots: {},
    favoriteAlbumKeys: [],
    playHistory: [],
    playbackError: null,
    queue: [],
    contextIds: [],
    anchorId: null,
    shuffle: false,
    repeat: 'off',
    history: [],
  });
}

/** Minimale `Response`-Attrappe für fetch-Mocks. */
export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name] ?? null },
    json: async () => body,
  } as unknown as Response;
}
