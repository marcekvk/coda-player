import { describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../test/fixtures';
import {
  ResourceIndex,
  TidalApiError,
  fetchTidalLibrary,
  mapTidalTrack,
  parseIsoDuration,
  pickArtworkUrl,
  tidalGet,
  yearOf,
} from './api';
import type { JsonApiResource } from './api';

const noSleep = async () => undefined;
const getToken = async () => 'tok';

const trackResource: JsonApiResource = {
  id: '77',
  type: 'tracks',
  attributes: { title: 'Alegria', isrc: 'GBXXX2600001', duration: 'PT4M3S', trackNumber: 2, volumeNumber: 1 },
  relationships: {
    artists: { data: [{ id: '5', type: 'artists' }] },
    albums: { data: [{ id: '9', type: 'albums' }] },
  },
};

const included: JsonApiResource[] = [
  { id: '5', type: 'artists', attributes: { name: 'Elia y Elizabeth' } },
  {
    id: '9',
    type: 'albums',
    attributes: { title: 'The Original Recordings', releaseDate: '2019-04-12' },
    relationships: {
      artists: { data: [{ id: '5', type: 'artists' }] },
      coverArt: { data: [{ id: 'a1', type: 'artworks' }] },
    },
  },
  {
    id: 'a1',
    type: 'artworks',
    attributes: {
      files: [
        { href: 'https://cdn.example/640.jpg', meta: { width: 640 } },
        { href: 'https://cdn.example/320.jpg', meta: { width: 320 } },
        { href: 'http://insecure.example/x.jpg', meta: { width: 320 } },
      ],
    },
  },
];

describe('parseIsoDuration', () => {
  it('liest Minuten, Sekunden und Stunden; ungültige Werte ergeben 0', () => {
    expect(parseIsoDuration('PT4M3S')).toBe(243);
    expect(parseIsoDuration('PT1H2M')).toBe(3720);
    expect(parseIsoDuration('PT3M20.6S')).toBe(201);
    expect(parseIsoDuration('3:20')).toBe(0);
    expect(parseIsoDuration(undefined)).toBe(0);
  });
});

describe('yearOf / pickArtworkUrl', () => {
  it('nimmt das Jahr aus dem Veröffentlichungsdatum', () => {
    expect(yearOf('2019-04-12')).toBe(2019);
    expect(yearOf('2019')).toBe(2019);
    expect(yearOf(undefined)).toBeUndefined();
  });

  it('wählt die Breite nahe am Ziel und nur https-Adressen', () => {
    const artwork = included[2];
    expect(pickArtworkUrl(artwork, 320)).toBe('https://cdn.example/320.jpg');
    expect(pickArtworkUrl(artwork, 640)).toBe('https://cdn.example/640.jpg');
    expect(pickArtworkUrl(undefined, 320)).toBe('');
  });
});

describe('mapTidalTrack', () => {
  it('übernimmt Titel, Künstler, Album, Album-Künstler, Jahr, Nummern, Dauer, Cover und ISRC', () => {
    const index = new ResourceIndex(included);
    expect(mapTidalTrack(trackResource, index)).toEqual({
      isrc: 'GBXXX2600001',
      title: 'Alegria',
      artist: 'Elia y Elizabeth',
      album: 'The Original Recordings',
      albumArtist: 'Elia y Elizabeth',
      trackNumber: 2,
      discNumber: 1,
      year: 2019,
      durationSec: 243,
      coverUrl: 'https://cdn.example/320.jpg',
      source: 'tidal',
      sourceId: '77',
      tidalAlbumId: expect.any(String),
    });
  });

  it('hängt die Version an den Titel, wenn sie dort noch nicht steht', () => {
    const named = (title: string, version: string) =>
      mapTidalTrack({ id: '1', type: 'tracks', attributes: { title, version } }, new ResourceIndex([]))?.title;
    expect(named('Heroes', '2017 Remaster')).toBe('Heroes (2017 Remaster)');
    expect(named('Heroes (2017 Remaster)', '2017 Remaster')).toBe('Heroes (2017 Remaster)');
  });

  it('verträgt fehlende Beziehungen und überspringt Einträge ohne Titel oder fremden Typ', () => {
    const index = new ResourceIndex([]);
    expect(mapTidalTrack({ id: '1', type: 'tracks', attributes: { title: 'Solo' } }, index)).toMatchObject({
      title: 'Solo',
      artist: '',
      album: '',
      isrc: '',
      durationSec: 0,
      coverUrl: '',
      sourceId: '1',
    });
    expect(mapTidalTrack({ id: '2', type: 'tracks', attributes: {} }, index)).toBeNull();
    expect(mapTidalTrack({ id: '3', type: 'videos', attributes: { title: 'Clip' } }, index)).toBeNull();
  });
});

describe('tidalGet', () => {
  it('sendet Bearer-Token und JSON:API-Accept-Header an den Basispfad', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ data: [] }));
    await tidalGet('/users/me', { fetchFn: fetchFn as unknown as typeof fetch, getToken });
    const [url, init] = (fetchFn.mock.calls as unknown as [string, RequestInit][])[0];
    expect(url).toBe('https://openapi.tidal.com/v2/users/me');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect((init.headers as Record<string, string>).Accept).toBe('application/vnd.api+json');
  });

  it('wiederholt bei 429 nach Retry-After', async () => {
    const sleep = vi.fn(async () => undefined);
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 429, headers: { 'Retry-After': '2' } }))
      .mockResolvedValueOnce(jsonResponse({ data: [] }));
    await tidalGet('/users/me', { fetchFn: fetchFn as unknown as typeof fetch, getToken, sleep });
    expect(sleep).toHaveBeenCalledWith(2000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('meldet Fehler mit HTTP-Status und der Detailmeldung', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ errors: [{ detail: 'Nicht erlaubt' }] }, 403));
    const error = await tidalGet('/x', { fetchFn: fetchFn as unknown as typeof fetch, getToken, sleep: noSleep }).catch(
      (cause: unknown) => cause,
    );
    expect(error).toBeInstanceOf(TidalApiError);
    expect((error as TidalApiError).status).toBe(403);
    expect((error as Error).message).toBe('Nicht erlaubt');
  });

  it('lehnt Adressen außerhalb der Tidal-API ab', async () => {
    await expect(tidalGet('https://evil.example/x', { getToken })).rejects.toBeInstanceOf(TidalApiError);
  });
});

describe('fetchTidalLibrary', () => {
  const run = (routes: Record<string, () => Response>) => {
    const fetchFn = vi.fn(async (url: string) => {
      const key = Object.keys(routes).find((path) => url.startsWith(`https://openapi.tidal.com/v2${path}`));
      if (!key) {
        throw new Error(`Unerwartete Anfrage: ${url}`);
      }
      return routes[key]();
    });
    const progress: number[] = [];
    return {
      progress,
      result: fetchTidalLibrary({
        fetchFn: fetchFn as unknown as typeof fetch,
        getToken,
        sleep: noSleep,
        onProgress: (loaded) => progress.push(loaded),
      }),
    };
  };
  const track = (id: string) => ({ id, type: 'tracks', attributes: { title: `Titel ${id}` } });

  it('liest gespeicherte Titel (alle Seiten) und Alben; doppelte Titel zählen einmal', async () => {
    const { result, progress } = run({
      '/userCollectionTracks/me/relationships/items?page': () => jsonResponse({ data: [track('2')], links: {} }),
      '/userCollectionTracks/me/relationships/items?include=': () =>
        jsonResponse({
          data: [track('1'), { id: '99', type: 'videos' }],
          links: { next: '/userCollectionTracks/me/relationships/items?page[cursor]=abc' },
        }),
      '/userCollectionAlbums/me/relationships/items': () => jsonResponse({ data: [{ id: 'a1', type: 'albums' }] }),
      '/albums/a1/relationships/items?include=': () => jsonResponse({ data: [track('2'), track('3')] }),
    });
    const library = await result;
    expect(library.tracks.map((entry) => entry.sourceId)).toEqual(['1', '2', '3']);
    expect(library.skipped).toBe(1);
    expect(progress).toEqual([1, 2, 3]);
  });

  it('überspringt ein nicht mehr verfügbares Album, bricht aber bei anderen Fehlern ab', async () => {
    const routes = (status: number) => ({
      '/userCollectionTracks/me': () => jsonResponse({ data: [track('1')] }),
      '/userCollectionAlbums/me': () => jsonResponse({ data: [{ id: 'weg', type: 'albums' }] }),
      '/albums/weg': () => jsonResponse({}, status),
    });
    await expect(run(routes(404)).result).resolves.toMatchObject({ skipped: 1, tracks: [{ sourceId: '1' }] });
    await expect(run(routes(500)).result).rejects.toBeInstanceOf(TidalApiError);
  });
});
