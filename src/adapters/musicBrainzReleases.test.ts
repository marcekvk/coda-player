import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveLocale } from '../i18n';
import { jsonResponse } from '../test/fixtures';
import { MusicBrainzError, createThrottle } from './musicBrainz';
import type { Throttle } from './musicBrainz';
import {
  buildReleaseGroupLookupUrl,
  buildReleaseLookupUrl,
  buildReleaseSearchUrl,
  clearReleaseCache,
  fetchReleaseTags,
  parseReleaseTags,
  pickReleaseMatches,
  searchReleases,
} from './musicBrainzReleases';

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';

const release = (id: string, title: string, artist: string, extra: Record<string, unknown> = {}) => ({
  id,
  title,
  score: '100',
  status: 'Official',
  date: '1973-03-01',
  'artist-credit': [{ name: artist }],
  ...extra,
});

beforeEach(() => clearReleaseCache());
afterEach(() => {
  setActiveLocale('de');
  vi.restoreAllMocks();
});

describe('URLs', () => {
  it('Release-Suche: Album und Künstler als Phrase, Lucene-Zeichen maskiert', () => {
    const url = decodeURIComponent(buildReleaseSearchUrl('Guns "N" Roses', 'Appetite\\x'));
    expect(url).toContain('https://musicbrainz.org/ws/2/release?query=');
    expect(url).toContain('release:"Appetite\\\\x" AND artist:"Guns \\"N\\" Roses"');
    expect(url).toContain('fmt=json');
  });

  it('Release- und Release-Group-Abfrage mit Genres und Tags', () => {
    expect(buildReleaseLookupUrl(ID1)).toBe(`https://musicbrainz.org/ws/2/release/${ID1}?inc=genres+tags&fmt=json`);
    expect(buildReleaseGroupLookupUrl(ID2)).toBe(`https://musicbrainz.org/ws/2/release-group/${ID2}?inc=genres+tags&fmt=json`);
  });
});

describe('pickReleaseMatches (Score-Schwelle wie bei Künstlern: 90, gleicher Name)', () => {
  it('nimmt nur Treffer mit Score >= 90, gleichem Künstler (ohne "The", Groß-/Kleinschreibung, Akzente) und gleichem Titel', () => {
    const candidates = [
      release(ID1, 'The Wall', 'Pink Floyd', { score: '89' }), // zu niedrig
      release(ID2, 'The Wall', 'Roger Waters'), // anderer Künstler
      release('3', 'The Wall (Live)', 'Pink Floyd'), // anderer Titel
      release('4', 'THE WALL', 'pink floyd', { score: 95 }),
    ];
    expect(pickReleaseMatches('Pink Floyd', 'The Wall', candidates)).toEqual([
      { releaseId: '4', title: 'THE WALL', artist: 'pink floyd', score: 95, year: 1973 },
    ]);
    expect(pickReleaseMatches('The Beatles', 'Abbey Road', [release('5', 'Abbey Road', 'Beatles')])).toHaveLength(1);
  });

  it('bei mehreren Treffern: offiziell zuerst, dann früher; höchstens drei', () => {
    const candidates = [
      release('late', 'A', 'B', { date: '2001' }),
      release('promo', 'A', 'B', { status: 'Promotion', date: '1970' }),
      release('early', 'A', 'B', { date: '1999' }),
      release('x', 'A', 'B', { date: '2005' }),
    ];
    expect(pickReleaseMatches('B', 'A', candidates).map((m) => m.releaseId)).toEqual(['early', 'late', 'x']);
  });

  it('leere Eingabe oder keine Liste: keine Treffer', () => {
    expect(pickReleaseMatches('', 'A', [release('1', 'A', 'B')])).toEqual([]);
    expect(pickReleaseMatches('B', 'A', undefined)).toEqual([]);
  });
});

describe('searchReleases: Drosselung, Cache, Fehler (gemockte Netzantworten)', () => {
  const ok = (releases: unknown[]) => jsonResponse({ releases });

  it('läuft durch die Drosselung, fragt MusicBrainz mit JSON an und gibt die Treffer zurück', async () => {
    const fetchFn = vi.fn(async () => ok([release(ID1, 'The Wall', 'Pink Floyd')]));
    const throttleCalls = vi.fn();
    const throttle: Throttle = (task) => {
      throttleCalls();
      return task();
    };
    const matches = await searchReleases({ artist: 'Pink Floyd', album: 'The Wall' }, { fetchFn: fetchFn as unknown as typeof fetch, throttle, cache: new Map() });
    expect(matches).toHaveLength(1);
    expect(throttleCalls).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('musicbrainz.org/ws/2/release?query=');
    expect((init.headers as Record<string, string>).Accept).toBe('application/json');
  });

  it('die echte Drosselung hält mindestens 1,1 s Abstand zwischen zwei Anfragen', async () => {
    let now = 0;
    const waits: number[] = [];
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      waits.push(ms ?? 0);
      now += ms ?? 0;
      fn();
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout);
    const throttle = createThrottle(1100, () => now);
    const fetchFn = vi.fn(async () => ok([]));
    const deps = { fetchFn: fetchFn as unknown as typeof fetch, throttle, cache: new Map() };
    await searchReleases({ artist: 'A', album: 'B' }, deps);
    await searchReleases({ artist: 'C', album: 'D' }, deps);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(waits.some((ms) => ms >= 1100)).toBe(true);
  });

  it('der Cache beantwortet dieselbe Anfrage ohne Netz und ohne Drosselung', async () => {
    const fetchFn = vi.fn(async () => ok([release(ID1, 'The Wall', 'Pink Floyd')]));
    const throttleCalls = vi.fn();
    const throttle: Throttle = (task) => {
      throttleCalls();
      return task();
    };
    const deps = { fetchFn: fetchFn as unknown as typeof fetch, throttle, cache: new Map() };
    await searchReleases({ artist: 'Pink Floyd', album: 'The Wall' }, deps);
    const again = await searchReleases({ artist: 'Pink Floyd', album: 'The Wall' }, deps);
    expect(again).toHaveLength(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(throttleCalls).toHaveBeenCalledTimes(1);
  });

  it('ohne Künstler oder Album keine Anfrage', async () => {
    const fetchFn = vi.fn();
    expect(await searchReleases({ artist: ' ', album: 'B' }, { fetchFn: fetchFn as unknown as typeof fetch })).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('Fehlerfälle: offline (Netzfehler), überlastet (503/429), HTTP-Fehler, kaputte Antwort', async () => {
    const run = (fetchFn: () => Promise<Response>) =>
      searchReleases({ artist: 'A', album: 'B' }, { fetchFn: fetchFn as unknown as typeof fetch, throttle: (task) => task(), cache: new Map() });
    await expect(run(async () => Promise.reject(new TypeError('network')))).rejects.toMatchObject({ kind: 'offline' });
    await expect(run(async () => jsonResponse({}, 503))).rejects.toMatchObject({ kind: 'busy' });
    await expect(run(async () => jsonResponse({}, 429))).rejects.toMatchObject({ kind: 'busy' });
    await expect(run(async () => jsonResponse({}, 500))).rejects.toMatchObject({ kind: 'http' });
    await expect(
      run(async () => ({ ok: true, status: 200, json: async () => Promise.reject(new Error('x')) }) as unknown as Response),
    ).rejects.toMatchObject({ kind: 'response' });
    await expect(run(async () => jsonResponse({}, 500))).rejects.toBeInstanceOf(MusicBrainzError);
  });

  it('offline laut Browser: Fehler ohne Anfrage', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fetchFn = vi.fn();
    await expect(searchReleases({ artist: 'A', album: 'B' }, { fetchFn: fetchFn as unknown as typeof fetch, cache: new Map() })).rejects.toMatchObject({ kind: 'offline' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('Fehler werden nicht zwischengespeichert', async () => {
    const cache = new Map();
    const fetchFn = vi.fn().mockResolvedValueOnce(jsonResponse({}, 500)).mockResolvedValueOnce(ok([]));
    const deps = { fetchFn: fetchFn as unknown as typeof fetch, throttle: <T,>(task: () => Promise<T>) => task(), cache };
    await expect(searchReleases({ artist: 'A', album: 'B' }, deps)).rejects.toBeDefined();
    await expect(searchReleases({ artist: 'A', album: 'B' }, deps)).resolves.toEqual([]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});

describe('Genre- und Tag-Vorschläge', () => {
  it('parseReleaseTags: Genres zuerst, nach Häufigkeit, ohne Doppelte, großer Anfangsbuchstabe, höchstens 10', () => {
    const json = {
      genres: [{ name: 'rock', count: 2 }, { name: 'progressive rock', count: 5 }],
      tags: [{ name: 'Rock', count: 9 }, { name: 'concept album', count: 1 }, { count: 3 }, { name: ' ', count: 1 }],
    };
    expect(parseReleaseTags(json)).toEqual(['Progressive rock', 'Rock', 'Concept album']);
    expect(parseReleaseTags({ tags: Array.from({ length: 20 }, (_, i) => ({ name: `t${i}`, count: i })) })).toHaveLength(10);
    expect(parseReleaseTags(null)).toEqual([]);
    expect(parseReleaseTags({ genres: 'x' })).toEqual([]);
  });

  it('fetchReleaseTags: die Tags des Releases genügen, eine zweite Anfrage entfällt', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ genres: [{ name: 'jazz', count: 1 }], 'release-group': { id: ID2 } }));
    const tags = await fetchReleaseTags(ID1, { fetchFn: fetchFn as unknown as typeof fetch, throttle: (task) => task(), cache: new Map() });
    expect(tags).toEqual(['Jazz']);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect((fetchFn.mock.calls[0] as unknown as [string])[0]).toBe(buildReleaseLookupUrl(ID1));
  });

  it('fetchReleaseTags: ohne Tags am Release folgt die Release-Group; ohne ID bleibt es leer', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ 'release-group': { id: ID2 } }))
      .mockResolvedValueOnce(jsonResponse({ tags: [{ name: 'krautrock', count: 4 }] }));
    const deps = { fetchFn: fetchFn as unknown as typeof fetch, throttle: <T,>(task: () => Promise<T>) => task(), cache: new Map() };
    expect(await fetchReleaseTags(ID1, deps)).toEqual(['Krautrock']);
    expect((fetchFn.mock.calls[1] as unknown as [string])[0]).toBe(buildReleaseGroupLookupUrl(ID2));

    const none = vi.fn(async () => jsonResponse({}));
    expect(await fetchReleaseTags(ID1, { fetchFn: none as unknown as typeof fetch, throttle: (task) => task(), cache: new Map() })).toEqual([]);
    expect(none).toHaveBeenCalledTimes(1);
  });

  it('Netzfehler beim Holen der Vorschläge: Fehler an den Aufrufer (zeigt einen leisen Hinweis)', async () => {
    const fetchFn = vi.fn(async () => Promise.reject(new TypeError('net')));
    await expect(
      fetchReleaseTags(ID1, { fetchFn: fetchFn as unknown as typeof fetch, throttle: (task) => task(), cache: new Map() }),
    ).rejects.toMatchObject({ kind: 'offline' });
  });
});
