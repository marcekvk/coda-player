import { describe, expect, it, vi } from 'vitest';
import { musicBrainzThrottle } from '../adapters/musicBrainz';
import { jsonResponse } from '../test/fixtures';
import { FOUND_TTL_MS, MISSING_TTL_MS } from './artistCache';
import type { CachedArtist } from './artistCache';
import { enrichArtist } from './artistEnrichment';
import type { ArtistCacheApi } from './artistEnrichment';

const MBID = 'd5be5333-4171-427e-8e12-732087c6b78e';

/** Antworten je URL-Teil; nicht belegte URLs sind ein Fehler im Test (kein echtes Netz). */
function makeFetch(routes: Record<string, () => Response | Promise<Response>>) {
  const calls: string[] = [];
  const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const key = Object.keys(routes).find((part) => url.includes(part));
    if (!key) {
      throw new Error(`Unerwartete Anfrage: ${url}`);
    }
    return routes[key]();
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

const memoryCache = (initial: Record<string, CachedArtist> = {}): ArtistCacheApi & { store: Map<string, CachedArtist> } => {
  const store = new Map(Object.entries(initial));
  return {
    store,
    read: async (key) => store.get(key) ?? null,
    write: async (key, entry) => {
      store.set(key, entry);
    },
  };
};

const passThrough = async <T>(task: () => Promise<T>) => task();

const happyRoutes = (): Record<string, () => Response | Promise<Response>> => ({
  'musicbrainz.org/ws/2/artist/?query': () =>
    jsonResponse({ artists: [{ id: MBID, name: 'Black Eyed Peas', score: 100 }] }),
  [`musicbrainz.org/ws/2/artist/${MBID}`]: () =>
    jsonResponse({ relations: [{ type: 'wikidata', url: { resource: 'https://www.wikidata.org/wiki/Q11036' } }] }),
  'wikidata.org/wiki/Special:EntityData/Q11036.json': () =>
    jsonResponse({
      entities: {
        Q11036: {
          sitelinks: { dewiki: { title: 'Black Eyed Peas' }, enwiki: { title: 'Black Eyed Peas (band)' } },
          claims: { P18: [{ rank: 'normal', mainsnak: { datavalue: { value: 'Black Eyed Peas 2011.jpg' } } }] },
        },
      },
    }),
  'de.wikipedia.org/api/rest_v1/page/summary/Black_Eyed_Peas': () =>
    jsonResponse({
      type: 'standard',
      title: 'Black Eyed Peas',
      extract: 'Die Black Eyed Peas sind eine US-amerikanische Band.',
      content_urls: { desktop: { page: 'https://de.wikipedia.org/wiki/Black_Eyed_Peas' } },
    }),
});

const deps = (overrides: object = {}) => ({
  mbThrottle: passThrough,
  wikiThrottle: passThrough,
  isOnline: () => true,
  now: () => 1_000_000,
  ...overrides,
});

describe('enrichArtist', () => {
  it('Treffer: MusicBrainz -> Wikidata -> Wikipedia, Ergebnis wird zwischengespeichert', async () => {
    const { fetchFn, calls } = makeFetch(happyRoutes());
    const cache = memoryCache();
    const result = await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache }));

    expect(result).toEqual({
      status: 'found',
      fromCache: false,
      info: {
        mbid: MBID,
        name: 'Black Eyed Peas',
        wikidataId: 'Q11036',
        summary: {
          lang: 'de',
          title: 'Black Eyed Peas',
          extract: 'Die Black Eyed Peas sind eine US-amerikanische Band.',
          pageUrl: 'https://de.wikipedia.org/wiki/Black_Eyed_Peas',
        },
        imageFile: 'Black Eyed Peas 2011.jpg',
      },
    });
    // Reihenfolge der Anfragen und nur öffentliche Dienste, nur der Künstlername im Query.
    expect(calls).toHaveLength(4);
    expect(calls[0]).toContain('musicbrainz.org/ws/2/artist/?query=');
    expect(decodeURIComponent(calls[0])).toContain('artist:"Black Eyed Peas"');
    expect(calls[1]).toContain(`/artist/${MBID}?inc=url-rels&fmt=json`);
    expect(calls[2]).toContain('Special:EntityData/Q11036.json');
    expect(calls[3]).toContain('de.wikipedia.org/api/rest_v1/page/summary/Black_Eyed_Peas');
    expect(cache.store.get('wikipedia:black eyed peas')).toMatchObject({ status: 'found', fetchedAt: 1_000_000 });
  });

  it('Cache-Treffer: keine Anfrage, auch nicht bei „nicht gefunden“', async () => {
    const { fetchFn } = makeFetch({});
    const found: CachedArtist = { status: 'found', fetchedAt: 1_000_000 - FOUND_TTL_MS + 1000, info: { mbid: 'm', name: 'X' } };
    const missing: CachedArtist = { status: 'missing', fetchedAt: 1_000_000 - MISSING_TTL_MS + 1000 };
    const cache = memoryCache({ 'wikipedia:x': found, 'wikipedia:y': missing });
    expect(await enrichArtist('X', 'de', deps({ fetchFn, cache }))).toEqual({ status: 'found', info: found.info, fromCache: true });
    expect(await enrichArtist('Y', 'de', deps({ fetchFn, cache }))).toEqual({ status: 'missing', fromCache: true });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('ein abgelaufener Eintrag wird neu geholt', async () => {
    const { fetchFn } = makeFetch(happyRoutes());
    const expired: CachedArtist = { status: 'missing', fetchedAt: 1_000_000 - MISSING_TTL_MS };
    const cache = memoryCache({ 'wikipedia:black eyed peas': expired });
    const result = await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache }));
    expect(result.status).toBe('found');
    expect(fetchFn).toHaveBeenCalled();
  });

  it('kein Treffer (Score unter 90 oder anderer Name): „nicht gefunden“, nur eine Anfrage, wird gespeichert', async () => {
    const { fetchFn, calls } = makeFetch({
      'artist/?query': () => jsonResponse({ artists: [{ id: 'a', name: 'Black Eyed Peas', score: 80 }, { id: 'b', name: 'Peas Black', score: 100 }] }),
    });
    const cache = memoryCache();
    expect(await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache }))).toEqual({ status: 'missing', fromCache: false });
    expect(calls).toHaveLength(1);
    expect(cache.store.get('wikipedia:black eyed peas')).toEqual({ status: 'missing', fetchedAt: 1_000_000 });
  });

  it('Treffer ohne Wikidata-Link: „nicht gefunden“', async () => {
    const routes = happyRoutes();
    routes[`musicbrainz.org/ws/2/artist/${MBID}`] = () => jsonResponse({ relations: [] });
    const { fetchFn, calls } = makeFetch(routes);
    const cache = memoryCache();
    expect(await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache }))).toEqual({ status: 'missing', fromCache: false });
    expect(calls).toHaveLength(2);
    expect(cache.store.get('wikipedia:black eyed peas')?.status).toBe('missing');
  });

  it('Netzfehler: Status „error“ (offline), nichts wird zwischengespeichert', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const cache = memoryCache();
    expect(await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache }))).toEqual({ status: 'error', reason: 'offline' });
    expect(cache.store.size).toBe(0);
  });

  it('ohne Verbindung (navigator.onLine = false) wird gar nicht erst angefragt', async () => {
    const { fetchFn } = makeFetch({});
    const cache = memoryCache();
    expect(await enrichArtist('X', 'de', deps({ fetchFn, cache, isOnline: () => false }))).toEqual({ status: 'error', reason: 'offline' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('Limit (429/503) und HTTP-Fehler werden unterschieden und nicht gespeichert', async () => {
    for (const [status, reason] of [
      [429, 'busy'],
      [503, 'busy'],
      [500, 'http'],
    ] as const) {
      const { fetchFn } = makeFetch({ 'artist/?query': () => jsonResponse({}, status) });
      const cache = memoryCache();
      expect(await enrichArtist('X', 'de', deps({ fetchFn, cache }))).toEqual({ status: 'error', reason });
      expect(cache.store.size).toBe(0);
    }
  });

  it('eine unlesbare Antwort ist ein Fehler („response“)', async () => {
    const broken = { ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } } as unknown as Response;
    const { fetchFn } = makeFetch({ 'artist/?query': () => broken });
    expect(await enrichArtist('X', 'de', deps({ fetchFn, cache: memoryCache() }))).toEqual({ status: 'error', reason: 'response' });
  });

  it('Fehler in einem späteren Schritt (Wikipedia) liefert „error“ und speichert nichts', async () => {
    const routes = happyRoutes();
    routes['de.wikipedia.org/api/rest_v1/page/summary/Black_Eyed_Peas'] = () => jsonResponse({}, 500);
    const { fetchFn } = makeFetch(routes);
    const cache = memoryCache();
    expect(await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache }))).toEqual({ status: 'error', reason: 'http' });
    expect(cache.store.size).toBe(0);
  });

  it('bei Netzfehler gilt ein abgelaufener Treffer weiter', async () => {
    const stale: CachedArtist = { status: 'found', fetchedAt: 1_000_000 - FOUND_TTL_MS - 1, info: { mbid: 'm', name: 'Black Eyed Peas' } };
    const fetchFn = vi.fn(async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    const cache = memoryCache({ 'wikipedia:black eyed peas': stale });
    expect(await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache }))).toEqual({ status: 'found', info: stale.info, fromCache: true });
  });

  it('Fallback englisch, wenn es keinen Artikel in der Sprache der App gibt (oder er leer ist)', async () => {
    const routes = happyRoutes();
    routes['de.wikipedia.org/api/rest_v1/page/summary/Black_Eyed_Peas'] = () => jsonResponse({ title: 'x' }, 404);
    routes['en.wikipedia.org/api/rest_v1/page/summary/Black_Eyed_Peas_(band)'] = () =>
      jsonResponse({ type: 'standard', title: 'Black Eyed Peas', extract: 'An American band.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Black_Eyed_Peas' } } });
    const { fetchFn, calls } = makeFetch(routes);
    const result = await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache: memoryCache() }));
    expect(result.status).toBe('found');
    if (result.status === 'found') {
      expect(result.info.summary).toMatchObject({ lang: 'en', extract: 'An American band.' });
    }
    expect(calls.some((url) => url.includes('de.wikipedia.org'))).toBe(true);
  });

  it('Sprache der App Englisch: nur englische Wikipedia', async () => {
    const { fetchFn, calls } = makeFetch({
      ...happyRoutes(),
      'en.wikipedia.org': () => jsonResponse({ title: 'Black Eyed Peas', extract: 'An American band.' }),
    });
    const result = await enrichArtist('Black Eyed Peas', 'en', deps({ fetchFn, cache: memoryCache() }));
    expect(result.status).toBe('found');
    expect(calls.some((url) => url.includes('de.wikipedia.org'))).toBe(false);
  });

  it('ohne Wikipedia-Artikel bleibt das Bild; ohne beides nur der Treffer', async () => {
    const routes = happyRoutes();
    routes['wikidata.org/wiki/Special:EntityData/Q11036.json'] = () => jsonResponse({ entities: { Q11036: { claims: { P18: [{ mainsnak: { datavalue: { value: 'b.jpg' } } }] } } } });
    const { fetchFn } = makeFetch(routes);
    const result = await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache: memoryCache() }));
    expect(result).toMatchObject({ status: 'found', info: { imageFile: 'b.jpg' } });
    if (result.status === 'found') {
      expect(result.info.summary).toBeUndefined();
    }
  });

  it('MusicBrainz läuft durch die gemeinsame Drosselung, Wikidata/Wikipedia durch die eigene', async () => {
    const { fetchFn } = makeFetch(happyRoutes());
    const mb = vi.fn(passThrough);
    const wiki = vi.fn(passThrough);
    await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache: memoryCache(), mbThrottle: mb, wikiThrottle: wiki }));
    expect(mb).toHaveBeenCalledTimes(2);
    expect(wiki).toHaveBeenCalledTimes(2);
    expect(typeof musicBrainzThrottle).toBe('function'); // die Standard-Drosselung der Recording-Suche wird geteilt
  });

  it('ein leerer Name wird nicht nachgeschlagen', async () => {
    const { fetchFn } = makeFetch({});
    expect(await enrichArtist('   ', 'de', deps({ fetchFn, cache: memoryCache() }))).toEqual({ status: 'missing', fromCache: false });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('ein Abbruch wird weitergereicht und nichts gespeichert', async () => {
    const controller = new AbortController();
    controller.abort();
    const { fetchFn } = makeFetch(happyRoutes());
    const cache = memoryCache();
    await expect(enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache, signal: controller.signal }))).rejects.toMatchObject({ name: 'AbortError' });
    expect(cache.store.size).toBe(0);
  });
});

describe('enrichArtist: Provider-Kette (Spotify für Bild/Genres, Wikipedia für Text)', () => {
  const spotifyArtist = { id: 'sp1', name: 'Black Eyed Peas', genres: ['dance pop'], imageUrl: 'https://i.scdn.co/image/x' };
  const spotifyOk = () => vi.fn(async () => ({ status: 'found' as const, artist: spotifyArtist, fromCache: false }));
  const chainDeps = (overrides: object = {}) => ({
    ...deps({ fetchFn: makeFetch(happyRoutes()).fetchFn, cache: memoryCache() }),
    isSpotifyConnected: () => true,
    ...overrides,
  });

  it('allow.spotify = false (Profil): Spotify wird nicht abgefragt, der Text kommt weiter aus der Textquelle', async () => {
    const fetchSpotify = spotifyOk();
    const result = await enrichArtist(
      'Black Eyed Peas',
      'de',
      chainDeps({ sources: ['spotify'], fetchSpotify, allow: { spotify: false } }),
    );
    expect(fetchSpotify).not.toHaveBeenCalled();
    expect(result.status === 'found' && result.info.summary?.extract).toContain('US-amerikanische Band');
    expect(result.status === 'found' && result.info.spotify).toBeFalsy();
  });

  it('Spotify-Künstler (verbunden): Spotify-Bild und -Genres kommen zum Wikipedia-Text', async () => {
    const fetchSpotify = spotifyOk();
    const result = await enrichArtist('Black Eyed Peas', 'de', chainDeps({ sources: ['spotify'], fetchSpotify }));
    expect(fetchSpotify).toHaveBeenCalledWith('Black Eyed Peas', expect.objectContaining({ now: expect.any(Function) }));
    expect(result.status).toBe('found');
    if (result.status !== 'found') {
      return;
    }
    expect(result.info.spotify).toEqual(spotifyArtist);
    expect(result.info.summary?.extract).toContain('US-amerikanische Band');
    expect(result.info.imageFile).toBe('Black Eyed Peas 2011.jpg'); // Rückfall-Bild bleibt erhalten
    expect(result.bioUnavailable).toBeUndefined();
  });

  it('der Wikipedia-Cache-Eintrag enthält keine Spotify-Daten (eigener Schlüssel je Provider)', async () => {
    const cache = memoryCache();
    await enrichArtist('Black Eyed Peas', 'de', chainDeps({ cache, sources: ['spotify'], fetchSpotify: spotifyOk() }));
    const stored = cache.store.get('wikipedia:black eyed peas');
    expect(stored?.status === 'found' && 'spotify' in stored.info).toBe(false);
  });

  it('nur lokale Titel: Spotify wird nie abgefragt, Wikipedia liefert alles', async () => {
    const fetchSpotify = spotifyOk();
    const result = await enrichArtist('Black Eyed Peas', 'de', chainDeps({ sources: ['local'], fetchSpotify }));
    expect(fetchSpotify).not.toHaveBeenCalled();
    expect(result.status === 'found' && result.info.spotify).toBeFalsy();
    expect(result.status).toBe('found');
  });

  it('Spotify-Künstler ohne verbundene Sitzung: keine Spotify-Anfrage, Wikipedia-Text bleibt', async () => {
    const fetchSpotify = spotifyOk();
    const result = await enrichArtist(
      'Black Eyed Peas',
      'de',
      chainDeps({ sources: ['spotify'], fetchSpotify, isSpotifyConnected: () => false }),
    );
    expect(fetchSpotify).not.toHaveBeenCalled();
    expect(result.status).toBe('found');
  });

  it('gemischte Quellen (Spotify + lokal): Spotify wird abgefragt', async () => {
    const fetchSpotify = spotifyOk();
    await enrichArtist('Black Eyed Peas', 'de', chainDeps({ sources: ['local', 'spotify'], fetchSpotify }));
    expect(fetchSpotify).toHaveBeenCalledTimes(1);
  });

  it('Fallback: Spotify antwortet nicht, Wikipedia-Ergebnis gilt unverändert', async () => {
    const fetchSpotify = vi.fn(async () => ({ status: 'error' as const }));
    const withSpotify = await enrichArtist('Black Eyed Peas', 'de', chainDeps({ sources: ['spotify'], fetchSpotify }));
    const plain = await enrichArtist('Black Eyed Peas', 'de', chainDeps({ sources: ['local'] }));
    expect(fetchSpotify).toHaveBeenCalled();
    expect(withSpotify).toEqual(plain);
  });

  it('Fallback: Wikipedia antwortet nicht, Spotify schon: Bild/Genres da, Text als "nicht verfügbar" markiert', async () => {
    const offlineWiki = vi.fn(async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    const result = await enrichArtist(
      'Black Eyed Peas',
      'de',
      chainDeps({ fetchFn: offlineWiki, sources: ['spotify'], fetchSpotify: spotifyOk() }),
    );
    expect(result).toEqual({
      status: 'found',
      fromCache: false,
      bioUnavailable: true,
      info: { name: 'Black Eyed Peas', spotify: spotifyArtist },
    });
  });

  it('beide Quellen ohne Antwort: Fehler (nur "Infos nicht verfügbar")', async () => {
    const offlineWiki = vi.fn(async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    const result = await enrichArtist(
      'Black Eyed Peas',
      'de',
      chainDeps({ fetchFn: offlineWiki, sources: ['spotify'], fetchSpotify: vi.fn(async () => ({ status: 'error' as const })) }),
    );
    expect(result).toEqual({ status: 'error', reason: 'offline' });
  });

  it('Wikipedia ohne Treffer, Spotify mit Treffer: gefunden (Bild und Genres), ohne Text und ohne Fehlerhinweis', async () => {
    const { fetchFn } = makeFetch({ 'musicbrainz.org/ws/2/artist/?query': () => jsonResponse({ artists: [] }) });
    const result = await enrichArtist(
      'Black Eyed Peas',
      'de',
      chainDeps({ fetchFn, sources: ['spotify'], fetchSpotify: spotifyOk() }),
    );
    expect(result).toEqual({ status: 'found', fromCache: false, info: { name: 'Black Eyed Peas', spotify: spotifyArtist } });
  });

  it('Abbruch wird weitergereicht', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      enrichArtist(
        'Black Eyed Peas',
        'de',
        chainDeps({
          signal: controller.signal,
          sources: ['spotify'],
          fetchSpotify: vi.fn(async () => {
            throw new DOMException('Abgebrochen', 'AbortError');
          }),
        }),
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('enrichArtist: Textquelle und Cache je Quelle', () => {
  const sourceRoutes = (): Record<string, () => Response | Promise<Response>> => {
    const routes = happyRoutes();
    routes['musicbrainz.org/ws/2/artist/?query'] = () =>
      jsonResponse({
        artists: [{ id: MBID, name: 'Black Eyed Peas', score: 100, disambiguation: 'US hip hop group' }],
      });
    routes['wikidata.org/wiki/Special:EntityData/Q11036.json'] = () =>
      jsonResponse({
        entities: {
          Q11036: {
            sitelinks: { dewiki: { title: 'Black Eyed Peas' } },
            descriptions: { de: { value: 'US-amerikanische Band' }, en: { value: 'American group' } },
            claims: { P18: [{ rank: 'normal', mainsnak: { datavalue: { value: 'Black Eyed Peas 2011.jpg' } } }] },
          },
        },
      });
    return routes;
  };

  it('MusicBrainz-Notiz: eine einzige Anfrage, Cache-Schlüssel musicbrainz:<Name>', async () => {
    const { fetchFn, calls } = makeFetch(sourceRoutes());
    const cache = memoryCache();
    const result = await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache, textSource: 'musicbrainz' }));
    expect(result).toEqual({
      status: 'found',
      fromCache: false,
      info: { mbid: MBID, name: 'Black Eyed Peas', disambiguation: 'US hip hop group' },
    });
    expect(calls).toHaveLength(1);
    expect([...cache.store.keys()]).toEqual(['musicbrainz:black eyed peas']);
  });

  it('Wikidata-Kurzbeschreibung: MusicBrainz + Wikidata, kein Wikipedia-Abruf, beide Sprachen im Ergebnis', async () => {
    const { fetchFn, calls } = makeFetch(sourceRoutes());
    const cache = memoryCache();
    const result = await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache, textSource: 'wikidata' }));
    expect(calls).toHaveLength(3);
    expect(calls.some((url) => url.includes('wikipedia.org'))).toBe(false);
    expect(result).toMatchObject({
      status: 'found',
      info: {
        wikidataId: 'Q11036',
        descriptions: { de: 'US-amerikanische Band', en: 'American group' },
        disambiguation: 'US hip hop group',
        imageFile: 'Black Eyed Peas 2011.jpg',
      },
    });
    expect(result.status === 'found' && result.info.summary).toBeUndefined();
    expect([...cache.store.keys()]).toEqual(['wikidata:black eyed peas']);
  });

  it('Wikipedia legt Beschreibung und Notiz mit ab (Ersatz-Weg ohne weitere Anfragen)', async () => {
    const { fetchFn, calls } = makeFetch(sourceRoutes());
    const result = await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache: memoryCache() }));
    expect(calls).toHaveLength(4);
    expect(result).toMatchObject({
      info: { disambiguation: 'US hip hop group', descriptions: { de: 'US-amerikanische Band' }, summary: { lang: 'de' } },
    });
  });

  it('"none": keine Abfrage bei MusicBrainz, Wikidata oder Wikipedia', async () => {
    const { fetchFn } = makeFetch({});
    const cache = memoryCache();
    expect(await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache, textSource: 'none' }))).toEqual({
      status: 'missing',
      fromCache: true,
    });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(cache.store.size).toBe(0);
  });

  it('"none" mit Spotify: nur Spotify wird abgefragt (Bild und Genres), ohne Text und ohne Fehlerhinweis', async () => {
    const { fetchFn } = makeFetch({});
    const artist = { id: 'sp1', name: 'Black Eyed Peas', genres: ['pop'] };
    const result = await enrichArtist(
      'Black Eyed Peas',
      'de',
      deps({
        fetchFn,
        cache: memoryCache(),
        textSource: 'none',
        sources: ['spotify'],
        isSpotifyConnected: () => true,
        fetchSpotify: vi.fn(async () => ({ status: 'found', artist, fromCache: false })),
      }),
    );
    expect(fetchFn).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'found', info: { spotify: artist } });
    expect(result.status === 'found' && result.bioUnavailable).toBeFalsy();
  });

  it('Quellenwechsel überschreibt nichts: jede Quelle hat ihren Eintrag und wird aus dem eigenen Cache bedient', async () => {
    const { fetchFn, calls } = makeFetch(sourceRoutes());
    const cache = memoryCache();
    for (const textSource of ['wikipedia', 'wikidata', 'musicbrainz'] as const) {
      await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache, textSource }));
    }
    expect([...cache.store.keys()].sort()).toEqual([
      'musicbrainz:black eyed peas',
      'wikidata:black eyed peas',
      'wikipedia:black eyed peas',
    ]);
    const requests = calls.length;
    // Zurückwechseln: alle drei kommen aus dem Cache, ohne neue Anfrage und mit dem jeweils eigenen Inhalt.
    const wiki = await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache, textSource: 'wikipedia' }));
    const wd = await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache, textSource: 'wikidata' }));
    const mb = await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache, textSource: 'musicbrainz' }));
    expect(calls).toHaveLength(requests);
    expect(wiki.status === 'found' && wiki.info.summary?.extract).toContain('Black Eyed Peas');
    expect(wd.status === 'found' && wd.info.summary).toBeUndefined();
    expect(mb.status === 'found' && mb.info.imageFile).toBeUndefined();
  });

  it('ein Eintrag ohne Quellenpräfix (früherer Stand) wird nicht mehr gelesen', async () => {
    const { fetchFn, calls } = makeFetch(sourceRoutes());
    const legacy: CachedArtist = { status: 'found', fetchedAt: 1_000_000, info: { mbid: 'old', name: 'Alt' } };
    const cache = memoryCache({ 'black eyed peas': legacy });
    const result = await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache }));
    expect(calls.length).toBeGreaterThan(0);
    expect(result.status === 'found' && result.info.mbid).toBe(MBID);
  });

  it('Treffer ohne Wikidata-Link, aber mit MusicBrainz-Notiz: gefunden (ohne Text aus Wikipedia/Wikidata)', async () => {
    const routes = sourceRoutes();
    routes[`musicbrainz.org/ws/2/artist/${MBID}`] = () => jsonResponse({ relations: [] });
    const { fetchFn } = makeFetch(routes);
    const result = await enrichArtist('Black Eyed Peas', 'de', deps({ fetchFn, cache: memoryCache() }));
    expect(result).toEqual({
      status: 'found',
      fromCache: false,
      info: { mbid: MBID, name: 'Black Eyed Peas', disambiguation: 'US hip hop group' },
    });
  });

  it('MusicBrainz-Quelle: kein Treffer wird als "nicht gefunden" unter ihrem Schlüssel gespeichert', async () => {
    const { fetchFn } = makeFetch({ 'artist/?query': () => jsonResponse({ artists: [] }) });
    const cache = memoryCache();
    expect(await enrichArtist('X', 'de', deps({ fetchFn, cache, textSource: 'musicbrainz' }))).toEqual({
      status: 'missing',
      fromCache: false,
    });
    expect(cache.store.get('musicbrainz:x')).toEqual({ status: 'missing', fetchedAt: 1_000_000 });
  });

  it('MusicBrainz läuft durch die gemeinsame Drosselung, Wikidata durch den 250-ms-Abstand', async () => {
    const mb = vi.fn(passThrough) as unknown as typeof passThrough;
    const wiki = vi.fn(passThrough) as unknown as typeof passThrough;
    const { fetchFn } = makeFetch(sourceRoutes());
    await enrichArtist(
      'Black Eyed Peas',
      'de',
      deps({ fetchFn, cache: memoryCache(), textSource: 'wikidata', mbThrottle: mb, wikiThrottle: wiki }),
    );
    expect(mb).toHaveBeenCalledTimes(2);
    expect(wiki).toHaveBeenCalledTimes(1);
  });
});
