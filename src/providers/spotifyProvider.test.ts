import { describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../test/fixtures';
import { SpotifyApiError } from '../spotify/api';
import type { SpotifyTrackObject } from '../spotify/api';
import { createSpotifyProvider, mapPlaylistItem, mapSpotifyPlaylist } from './spotifyProvider';
import { ProviderAuthError } from './types';

function track(id: string, overrides: Partial<SpotifyTrackObject> = {}): SpotifyTrackObject {
  return {
    id,
    name: `Song ${id}`,
    type: 'track',
    duration_ms: 180_000,
    external_ids: { isrc: `ISRC${id}` },
    artists: [{ name: 'Band' }],
    album: { name: 'Album', images: [{ url: 'cover.jpg', width: 300, height: 300 }] },
    ...overrides,
  };
}

function setup(fetchFn: ReturnType<typeof vi.fn>, isSessionActive = () => true) {
  return createSpotifyProvider({
    fetchFn: fetchFn as unknown as typeof fetch,
    getToken: async () => 'tok',
    sleep: async () => undefined,
    isSessionActive,
  });
}

const urlsOf = (fetchFn: ReturnType<typeof vi.fn>) =>
  (fetchFn.mock.calls as unknown as [string][]).map((call) => call[0]);

describe('mapSpotifyPlaylist', () => {
  it('übernimmt Metadaten und erkennt eigene Playlists', () => {
    const playlist = {
      id: 'p1',
      name: 'Mix',
      description: 'Rock &amp; Roll &#x27;n&#x27; more',
      snapshot_id: 'snap',
      owner: { id: 'me', display_name: 'Ich' },
      items: { total: 7 },
    };
    expect(mapSpotifyPlaylist(playlist, 'me')).toEqual({
      externalId: 'p1',
      name: 'Mix',
      description: "Rock & Roll 'n' more",
      trackCount: 7,
      ownerName: 'Ich',
      isOwn: true,
      snapshotId: 'snap',
    });
  });

  it('markiert gefolgte Playlists, liest die alte Titelzahl und verträgt fehlende Felder', () => {
    const mapped = mapSpotifyPlaylist(
      { id: 'p2', name: 'Fremd', description: '', owner: { id: 'other' }, tracks: { total: 3 } },
      'me',
    );
    expect(mapped).toEqual({ externalId: 'p2', name: 'Fremd', trackCount: 3, isOwn: false });
    expect(mapSpotifyPlaylist({ id: 'p3', name: 'x' }, null)).toMatchObject({ trackCount: null, isOwn: false });
  });
});

describe('mapSpotifyPlaylist: Cover', () => {
  const base = { id: 'p1', name: 'Mix' };

  it('nimmt das Bild nahe 640 px (Detailansicht), nur als https-Adresse', () => {
    const images = [
      { url: 'https://i.scdn.co/klein', width: 60, height: 60 },
      { url: 'https://i.scdn.co/gross', width: 640, height: 640 },
      { url: 'https://i.scdn.co/mittel', width: 300, height: 300 },
    ];
    expect(mapSpotifyPlaylist({ ...base, images }, 'me').coverUrl).toBe('https://i.scdn.co/gross');
    expect(mapSpotifyPlaylist({ ...base, images: [{ url: 'http://x/a.jpg', width: 640, height: 640 }] }, 'me')).not.toHaveProperty('coverUrl');
  });

  it('ohne Bilder (null, leer, fehlt) gibt es kein coverUrl', () => {
    expect(mapSpotifyPlaylist({ ...base, images: null }, 'me')).not.toHaveProperty('coverUrl');
    expect(mapSpotifyPlaylist({ ...base, images: [] }, 'me')).not.toHaveProperty('coverUrl');
    expect(mapSpotifyPlaylist(base, 'me')).not.toHaveProperty('coverUrl');
  });
});

describe('mapPlaylistItem', () => {
  it('liest das Titelobjekt aus `item` (neu) und `track` (alt)', () => {
    expect(mapPlaylistItem({ item: track('a') })?.sourceId).toBe('a');
    expect(mapPlaylistItem({ track: track('b') })?.sourceId).toBe('b');
  });

  it('überspringt lokale Dateien, Episoden und gelöschte Titel', () => {
    expect(mapPlaylistItem({ item: track('a', { is_local: true }) })).toBeNull();
    expect(mapPlaylistItem({ item: track('a', { type: 'episode' }) })).toBeNull();
    expect(mapPlaylistItem({ item: null })).toBeNull();
    expect(mapPlaylistItem({})).toBeNull();
  });
});

describe('listPlaylists', () => {
  it('lädt alle Seiten (eigene und gefolgte), überspringt null-Einträge und meldet Fortschritt', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ id: 'me' }))
      .mockResolvedValueOnce(
        jsonResponse({
          items: [{ id: 'p1', name: 'Eigene', owner: { id: 'me' } }, null],
          next: 'https://api.spotify.com/v1/me/playlists?offset=2&limit=50',
          total: 3,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ items: [{ id: 'p2', name: 'Gefolgt', owner: { id: 'x' } }], next: null, total: 3 }),
      );
    const progress: number[] = [];
    const playlists = await setup(fetchFn).listPlaylists({ onProgress: (loaded) => progress.push(loaded) });
    expect(playlists.map((p) => [p.externalId, p.isOwn])).toEqual([
      ['p1', true],
      ['p2', false],
    ]);
    expect(progress).toEqual([1, 2]);
    expect(urlsOf(fetchFn)).toEqual([
      'https://api.spotify.com/v1/me',
      'https://api.spotify.com/v1/me/playlists?limit=50',
      'https://api.spotify.com/v1/me/playlists?offset=2&limit=50',
    ]);
  });

  it('empfiehlt bei 403 das erneute Verbinden (fehlende Playlist-Scopes)', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({}, 403));
    await expect(setup(fetchFn).listPlaylists()).rejects.toThrow(/erneut/);
  });

  it('meldet eine ungültige Sitzung (401) als ProviderAuthError', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({}, 401));
    await expect(setup(fetchFn).listPlaylists()).rejects.toBeInstanceOf(ProviderAuthError);
  });

  it('meldet fehlgeschlagene Token-Erneuerung (Sitzung weg) als ProviderAuthError', async () => {
    const provider = createSpotifyProvider({
      fetchFn: vi.fn() as unknown as typeof fetch,
      getToken: async () => {
        throw new Error('Die Spotify-Sitzung ist abgelaufen. Bitte erneut verbinden.');
      },
      isSessionActive: () => false,
    });
    await expect(provider.listPlaylists()).rejects.toBeInstanceOf(ProviderAuthError);
  });

  it('wiederholt bei HTTP 429 über spotifyRequest', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, 429, { 'Retry-After': '1' }))
      .mockResolvedValueOnce(jsonResponse({ id: 'me' }))
      .mockResolvedValueOnce(jsonResponse({ items: [], next: null }));
    await expect(setup(fetchFn).listPlaylists()).resolves.toEqual([]);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });
});

describe('getPlaylistTracks', () => {
  it('liest /items seitenweise, behält die Reihenfolge und zählt Übersprungene', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          items: [{ item: track('a') }, { item: track('b', { is_local: true }) }],
          next: 'https://api.spotify.com/v1/playlists/p1/items?offset=2&limit=100',
          total: 4,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ items: [{ item: track('c') }, { item: null }], next: null, total: 4 }),
      );
    const result = await setup(fetchFn).getPlaylistTracks('p1');
    expect(result.tracks.map((t) => t.sourceId)).toEqual(['a', 'c']);
    expect(result.skipped).toBe(2);
    expect(result.tracks[0]).toMatchObject({ source: 'spotify', isrc: 'ISRCa', coverUrl: 'cover.jpg' });
    expect(urlsOf(fetchFn)[0]).toBe('https://api.spotify.com/v1/playlists/p1/items?limit=100');
    expect(urlsOf(fetchFn)[1]).toContain('offset=2');
  });

  it('fällt bei 404 auf /tracks zurück', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, 404))
      .mockResolvedValueOnce(jsonResponse({ items: [{ track: track('a') }], next: null }));
    const result = await setup(fetchFn).getPlaylistTracks('p1');
    expect(result.tracks).toHaveLength(1);
    expect(urlsOf(fetchFn)[1]).toBe('https://api.spotify.com/v1/playlists/p1/tracks?limit=100');
  });

  it('meldet eine gelöschte Playlist verständlich, wenn auch /tracks 404 liefert', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({}, 404));
    const error = await setup(fetchFn).getPlaylistTracks('weg').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SpotifyApiError);
    expect((error as Error).message).toMatch(/nicht gefunden/);
  });

  it('meldet fehlenden Zugriff (403) pro Playlist, nicht als Sitzungsfehler', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({}, 403));
    const error = await setup(fetchFn).getPlaylistTracks('fremd').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SpotifyApiError);
    expect(error).not.toBeInstanceOf(ProviderAuthError);
    expect((error as Error).message).toMatch(/eigene oder gemeinsam bearbeitete/);
  });

  it('behandelt eine Antwort ohne `items` als verweigerten Zugriff statt als leere Playlist', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ href: 'x' }));
    await expect(setup(fetchFn).getPlaylistTracks('fremd')).rejects.toThrow(/nicht frei/);
  });

  it('liefert für eine leere Playlist eine leere Liste', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ items: [], next: null, total: 0 }));
    expect(await setup(fetchFn).getPlaylistTracks('leer')).toEqual({ tracks: [], skipped: 0 });
  });

  it('maskiert die Playlist-ID in der URL', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ items: [], next: null }));
    await setup(fetchFn).getPlaylistTracks('a/b');
    expect(urlsOf(fetchFn)[0]).toContain('/playlists/a%2Fb/items');
  });
});
