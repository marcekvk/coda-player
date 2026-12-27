import { describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../test/fixtures';
import { createTidalProvider, mapTidalPlaylist } from './tidalProvider';
import { ResourceIndex } from '../tidal/api';
import { ProviderAuthError } from './types';

const setup = (fetchFn: ReturnType<typeof vi.fn>, isSessionActive = () => true) =>
  createTidalProvider({
    fetchFn: fetchFn as unknown as typeof fetch,
    getToken: async () => 'tok',
    sleep: async () => undefined,
    isSessionActive,
  });

const urlsOf = (fetchFn: ReturnType<typeof vi.fn>) =>
  (fetchFn.mock.calls as unknown as [string][]).map((call) => call[0]);

describe('mapTidalPlaylist', () => {
  it('übernimmt Name, Beschreibung, Titelzahl, Cover und erkennt eigene Playlists', () => {
    const index = new ResourceIndex([
      { id: 'art', type: 'artworks', attributes: { files: [{ href: 'https://cdn.example/p.jpg', meta: { width: 640 } }] } },
    ]);
    const mapped = mapTidalPlaylist(
      {
        id: 'p1',
        type: 'playlists',
        attributes: { name: 'Mix', description: ' Sonntag ', numberOfItems: 12 },
        relationships: {
          coverArt: { data: [{ id: 'art', type: 'artworks' }] },
          owners: { data: [{ id: '42', type: 'users' }] },
        },
      },
      index,
      '42',
    );
    expect(mapped).toEqual({
      externalId: 'p1',
      name: 'Mix',
      description: 'Sonntag',
      coverUrl: 'https://cdn.example/p.jpg',
      trackCount: 12,
      isOwn: true,
    });
  });

  it('lässt Playlists ohne Namen weg', () => {
    expect(mapTidalPlaylist({ id: 'p2', type: 'playlists', attributes: {} }, new ResourceIndex(), '1')).toBeNull();
  });
});

describe('createTidalProvider', () => {
  it('liest Benutzer-ID und alle Seiten der Mediathek-Playlists', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: '42', type: 'users' }] }))
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: 'p1', type: 'playlists' }],
          included: [{ id: 'p1', type: 'playlists', attributes: { name: 'Eigene', numberOfItems: 3 } }],
          links: { next: '/userCollectionPlaylists/me/relationships/items?page[cursor]=2' },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: 'p2', type: 'playlists' }],
          included: [{ id: 'p2', type: 'playlists', attributes: { name: 'Gefolgt' } }],
          links: { next: null },
        }),
      );
    const playlists = await setup(fetchFn).listPlaylists();
    expect(playlists.map((playlist) => [playlist.externalId, playlist.name])).toEqual([
      ['p1', 'Eigene'],
      ['p2', 'Gefolgt'],
    ]);
    expect(urlsOf(fetchFn)[1]).toContain('/userCollectionPlaylists/me/relationships/items?collectionView=FLAT&include=');
  });

  it('lädt Titel einer Playlist und zählt Videos als übersprungen', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        data: [{ id: '77', type: 'tracks' }, { id: 'v1', type: 'videos' }],
        included: [
          { id: '77', type: 'tracks', attributes: { title: 'Song', isrc: 'X1', duration: 'PT1M' } },
        ],
        links: { next: null },
      }),
    );
    const result = await setup(fetchFn).getPlaylistTracks('p1');
    expect(result.tracks.map((track) => [track.title, track.sourceId])).toEqual([['Song', '77']]);
    expect(result.skipped).toBe(1);
  });

  it('meldet ein abgelehntes Token (401) als ProviderAuthError', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({}, 401));
    await expect(setup(fetchFn).listPlaylists()).rejects.toBeInstanceOf(ProviderAuthError);
  });
});
