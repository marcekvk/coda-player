import { describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../test/fixtures';
import { FOUND_TTL_MS, MISSING_TTL_MS } from './artistCache';
import type { CachedSpotifyArtist } from './artistCache';
import { buildSpotifyArtistSearchPath, fetchSpotifyArtist, pickSpotifyArtist } from './spotifyArtist';
import type { SpotifyArtistCacheApi } from './spotifyArtist';

const memoryCache = (initial: Record<string, CachedSpotifyArtist> = {}): SpotifyArtistCacheApi & { store: Map<string, CachedSpotifyArtist> } => {
  const store = new Map(Object.entries(initial));
  return {
    store,
    read: async (key) => store.get(key) ?? null,
    write: async (key, entry) => {
      store.set(key, entry);
    },
  };
};

const bep = {
  id: 'sp-bep',
  name: 'Black Eyed Peas',
  genres: ['dance pop', 'pop'],
  popularity: 80,
  images: [
    { url: 'https://i.scdn.co/image/big', width: 640, height: 640 },
    { url: 'https://i.scdn.co/image/mid', width: 320, height: 320 },
    { url: 'https://i.scdn.co/image/small', width: 160, height: 160 },
  ],
};

const searchResponse = (items: object[]) => jsonResponse({ artists: { items } });
const okDeps = (fetchFn: typeof fetch, extra: object = {}) => ({
  fetchFn,
  getToken: async () => 'token',
  sleep: async () => undefined,
  now: () => 1_000_000,
  ...extra,
});

describe('pickSpotifyArtist (exakter Name, Score-artige Prüfung)', () => {
  it('nimmt nur exakte Namen (normalisiert: Groß-/Kleinschreibung, Akzente) und das Bild nahe 320 px', () => {
    const picked = pickSpotifyArtist('black eyed peas', [{ id: 'x', name: 'Black Eyed Peas Tribute' }, bep]);
    expect(picked).toEqual({
      id: 'sp-bep',
      name: 'Black Eyed Peas',
      genres: ['dance pop', 'pop'],
      imageUrl: 'https://i.scdn.co/image/mid',
    });
    expect(pickSpotifyArtist('Beyonce', [{ id: 'b', name: 'Beyoncé', genres: [], images: [] }])?.id).toBe('b');
  });

  it('kein unscharfer Treffer: lieber kein Bild als das eines anderen Künstlers', () => {
    expect(pickSpotifyArtist('Adele', [{ id: 'x', name: 'Adele Roberts' }])).toBeNull();
    expect(pickSpotifyArtist('Adele', [])).toBeNull();
    expect(pickSpotifyArtist('Adele', undefined)).toBeNull();
    expect(pickSpotifyArtist('', [bep])).toBeNull();
  });

  it('bei mehreren exakten Treffern gewinnt der beliebteste, bei Gleichstand der erste', () => {
    const a = { id: 'a', name: 'Lena', popularity: 10 };
    const b = { id: 'b', name: 'Lena', popularity: 60 };
    expect(pickSpotifyArtist('Lena', [a, b])?.id).toBe('b');
    expect(pickSpotifyArtist('Lena', [{ id: 'c', name: 'Lena' }, { id: 'd', name: 'Lena' }])?.id).toBe('c');
  });

  it('liest Felder defensiv: ohne Genres/Bilder/ID', () => {
    expect(pickSpotifyArtist('Lena', [{ id: 'a', name: 'Lena', genres: 'x', images: 'y' }])).toEqual({ id: 'a', name: 'Lena', genres: [] });
    expect(pickSpotifyArtist('Lena', [{ name: 'Lena' }])).toBeNull();
    // Nur https-Bilder
    expect(pickSpotifyArtist('Lena', [{ id: 'a', name: 'Lena', images: [{ url: 'http://x/y', width: 300 }] }])?.imageUrl).toBeUndefined();
  });
});

describe('buildSpotifyArtistSearchPath', () => {
  it('sucht artist:"NAME" nach Künstlern; Anführungszeichen im Namen werden entschärft', () => {
    const path = buildSpotifyArtistSearchPath('Guns "N" Roses');
    const params = new URLSearchParams(path.split('?')[1]);
    expect(path.startsWith('/search?')).toBe(true);
    expect(params.get('type')).toBe('artist');
    expect(params.get('q')).toBe('artist:"Guns  N  Roses"');
  });
});

describe('fetchSpotifyArtist', () => {
  it('Treffer: Suche, Ergebnis mit Bild und Genres, Cache-Eintrag unter spotify:<Name>', async () => {
    const fetchFn = vi.fn(async () => searchResponse([bep])) as unknown as typeof fetch;
    const cache = memoryCache();
    const result = await fetchSpotifyArtist('Black Eyed Peas', okDeps(fetchFn, { cache }));
    expect(result).toEqual({
      status: 'found',
      fromCache: false,
      artist: { id: 'sp-bep', name: 'Black Eyed Peas', genres: ['dance pop', 'pop'], imageUrl: 'https://i.scdn.co/image/mid' },
    });
    expect([...cache.store.keys()]).toEqual(['spotify:black eyed peas']);
    expect(cache.store.get('spotify:black eyed peas')?.status).toBe('found');
    const [url, init] = (fetchFn as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
    expect(url).toContain('https://api.spotify.com/v1/search?');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer token');
  });

  it('gültiger Cache: keine Anfrage; "nicht gefunden" ebenfalls', async () => {
    const fetchFn = vi.fn() as unknown as typeof fetch;
    const artist = { id: 'sp', name: 'Adele', genres: [] };
    const cache = memoryCache({
      'spotify:adele': { status: 'found', fetchedAt: 1_000_000 - 1000, artist },
      'spotify:nobody': { status: 'missing', fetchedAt: 1_000_000 - 1000 },
    });
    expect(await fetchSpotifyArtist('Adele', okDeps(fetchFn, { cache }))).toEqual({ status: 'found', artist, fromCache: true });
    expect(await fetchSpotifyArtist('Nobody', okDeps(fetchFn, { cache }))).toEqual({ status: 'missing', fromCache: true });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('abgelaufener Eintrag wird neu geladen; bei Fehler gilt der alte Treffer weiter', async () => {
    const artist = { id: 'old', name: 'Adele', genres: ['soul'] };
    const cache = memoryCache({ 'spotify:adele': { status: 'found', fetchedAt: 1_000_000 - FOUND_TTL_MS - 1, artist } });
    const failing = vi.fn(async () => jsonResponse({}, 500)) as unknown as typeof fetch;
    expect(await fetchSpotifyArtist('Adele', okDeps(failing, { cache }))).toEqual({ status: 'found', artist, fromCache: true });
    const fresh = vi.fn(async () => searchResponse([{ id: 'new', name: 'Adele', genres: [] }])) as unknown as typeof fetch;
    const result = await fetchSpotifyArtist('Adele', okDeps(fresh, { cache }));
    expect(result.status === 'found' && result.artist.id).toBe('new');
    // "nicht gefunden" läuft nach 7 Tagen ab
    const missingCache = memoryCache({ 'spotify:x': { status: 'missing', fetchedAt: 1_000_000 - MISSING_TTL_MS - 1 } });
    await fetchSpotifyArtist('X', okDeps(fresh, { cache: missingCache }));
    expect(fresh).toHaveBeenCalledTimes(2);
  });

  it('kein Treffer: "nicht gefunden" wird gespeichert', async () => {
    const fetchFn = vi.fn(async () => searchResponse([{ id: 'x', name: 'Anderer' }])) as unknown as typeof fetch;
    const cache = memoryCache();
    expect(await fetchSpotifyArtist('Adele', okDeps(fetchFn, { cache }))).toEqual({ status: 'missing', fromCache: false });
    expect(cache.store.get('spotify:adele')).toEqual({ status: 'missing', fetchedAt: 1_000_000 });
  });

  it.each([401, 403, 500, 502])('HTTP %i: Fehler, nichts zwischengespeichert (Aufrufer fällt auf die nächste Quelle zurück)', async (status) => {
    const fetchFn = vi.fn(async () => jsonResponse({ error: { message: 'x' } }, status)) as unknown as typeof fetch;
    const cache = memoryCache();
    expect(await fetchSpotifyArtist('Adele', okDeps(fetchFn, { cache }))).toEqual({ status: 'error' });
    expect(cache.store.size).toBe(0);
  });

  it('Netzfehler, unlesbare Antwort und fehlende Sitzung ergeben Fehler ohne Cache-Eintrag', async () => {
    const cache = memoryCache();
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await fetchSpotifyArtist('Adele', okDeps(offline, { cache }))).toEqual({ status: 'error' });
    const broken = vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => { throw new Error('x'); } })) as unknown as typeof fetch;
    expect(await fetchSpotifyArtist('Adele', okDeps(broken, { cache }))).toEqual({ status: 'error' });
    const noSession = vi.fn() as unknown as typeof fetch;
    expect(
      await fetchSpotifyArtist('Adele', okDeps(noSession, { cache, getToken: async () => { throw new Error('nicht verbunden'); } })),
    ).toEqual({ status: 'error' });
    expect(cache.store.size).toBe(0);
  });

  it('ohne Sitzung wird gar nichts angefragt', async () => {
    const fetchFn = vi.fn() as unknown as typeof fetch;
    const getToken = vi.fn(async () => 'token');
    expect(await fetchSpotifyArtist('Adele', okDeps(fetchFn, { isConnected: () => false, getToken, cache: memoryCache() }))).toEqual({ status: 'error' });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(getToken).not.toHaveBeenCalled();
  });

  it('leerer Name: nicht gefunden, keine Anfrage', async () => {
    const fetchFn = vi.fn() as unknown as typeof fetch;
    expect(await fetchSpotifyArtist('  ', okDeps(fetchFn, { cache: memoryCache() }))).toEqual({ status: 'missing', fromCache: false });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('Abbruch wirft AbortError', async () => {
    const controller = new AbortController();
    const fetchFn = vi.fn(async () => {
      controller.abort();
      throw new DOMException('Abgebrochen', 'AbortError');
    }) as unknown as typeof fetch;
    await expect(fetchSpotifyArtist('Adele', okDeps(fetchFn, { cache: memoryCache(), signal: controller.signal }))).rejects.toMatchObject({ name: 'AbortError' });
  });
});
