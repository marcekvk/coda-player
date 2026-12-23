import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../test/fixtures';
import {
  MIN_REQUEST_INTERVAL_MS,
  MusicBrainzError,
  buildRecordingQuery,
  buildSearchUrl,
  clearSuggestionCache,
  coverArtUrl,
  createThrottle,
  escapeLucenePhrase,
  fetchCoverImage,
  formatArtistCredit,
  mapRecordings,
  searchRecordings,
} from './musicBrainz';
import type { MusicBrainzSuggestion } from './musicBrainz';

const RECORDINGS = {
  recordings: [
    {
      id: 'rec-1',
      title: 'Nachtfahrt',
      length: 215000,
      'artist-credit': [
        { name: 'Lena Marrow', joinphrase: ' feat. ' },
        { name: 'Tom', joinphrase: '' },
      ],
      releases: [
        { id: 'rel-b', title: 'Best of', date: '2023-05-01', status: 'Official' },
        {
          id: 'rel-a',
          title: 'Nachtfahrt',
          date: '2021-03-12',
          status: 'Official',
          'artist-credit': [{ name: 'Lena Marrow' }],
          media: [{ position: 2, track: [{ number: '7' }] }],
        },
        { id: 'rel-p', title: 'Promo', date: '2020', status: 'Promotion' },
        { id: 'rel-x', title: 'Vierte', date: '2024', status: 'Official' },
      ],
    },
    { id: 'rec-2', title: 'Ohne Release', length: 0, 'artist-credit': [{ name: 'Solo' }] },
    { id: 'rec-3', title: '   ' },
    { title: 'Ohne ID' },
  ],
};

describe('Query-Bau', () => {
  it('maskiert Anführungszeichen und Backslashes in Phrasen', () => {
    expect(escapeLucenePhrase('Say "Hi" \\ now')).toBe('Say \\"Hi\\" \\\\ now');
    expect(escapeLucenePhrase('  viel   Platz ')).toBe('viel Platz');
  });

  it('baut die Lucene-Query aus Titel, Künstler und optional Album', () => {
    expect(buildRecordingQuery({ title: 'Nachtfahrt', artist: 'Lena Marrow', album: 'Nachtfahrt' })).toBe(
      'recording:"Nachtfahrt" AND artist:"Lena Marrow" AND release:"Nachtfahrt"',
    );
    expect(buildRecordingQuery({ title: 'Nachtfahrt', artist: 'Lena Marrow' })).toBe(
      'recording:"Nachtfahrt" AND artist:"Lena Marrow"',
    );
    expect(buildRecordingQuery({ title: 'Nachtfahrt', artist: ' ', album: '' })).toBe('recording:"Nachtfahrt"');
    expect(buildRecordingQuery({ title: 'A "B"', artist: 'C' })).toBe('recording:"A \\"B\\"" AND artist:"C"');
  });

  it('liefert ohne Titel keine Query', () => {
    expect(buildRecordingQuery({ title: '  ', artist: 'X' })).toBe('');
  });

  it('baut die Such-URL mit kodierter Query, JSON und Limit', () => {
    const url = new URL(buildSearchUrl('recording:"A B"', 5));
    expect(url.origin + url.pathname).toBe('https://musicbrainz.org/ws/2/recording');
    expect(url.searchParams.get('query')).toBe('recording:"A B"');
    expect(url.searchParams.get('fmt')).toBe('json');
    expect(url.searchParams.get('limit')).toBe('5');
  });

  it('baut Cover-URLs', () => {
    expect(coverArtUrl('abc')).toBe('https://coverartarchive.org/release/abc/front-500');
    expect(coverArtUrl('abc', 'front')).toBe('https://coverartarchive.org/release/abc/front');
  });
});

describe('Ergebnis-Mapping', () => {
  it('fügt Künstlerangaben mit Verbindungstext zusammen', () => {
    expect(formatArtistCredit([{ name: 'A', joinphrase: ' & ' }, { name: 'B' }])).toBe('A & B');
    expect(formatArtistCredit([{ artist: { name: 'X' } }])).toBe('X');
    expect(formatArtistCredit(undefined)).toBe('');
  });

  it('bildet je Aufnahme und Release einen Vorschlag, offizielle und frühe Releases zuerst, höchstens drei', () => {
    const items = mapRecordings(RECORDINGS);
    const forRec1 = items.filter((i) => i.recordingId === 'rec-1');
    expect(forRec1.map((i) => i.album)).toEqual(['Nachtfahrt', 'Best of', 'Vierte']);
    expect(forRec1[0]).toEqual({
      id: 'rec-1:rel-a',
      recordingId: 'rec-1',
      releaseId: 'rel-a',
      title: 'Nachtfahrt',
      artist: 'Lena Marrow feat. Tom',
      album: 'Nachtfahrt',
      albumArtist: 'Lena Marrow',
      year: 2021,
      durationSec: 215,
      trackNumber: 7,
      discNumber: 2,
    });
  });

  it('übernimmt Aufnahmen ohne Release mit leerem Album, überspringt unbrauchbare Einträge', () => {
    const items = mapRecordings(RECORDINGS);
    const solo = items.find((i) => i.recordingId === 'rec-2');
    expect(solo).toEqual({ id: 'rec-2', recordingId: 'rec-2', title: 'Ohne Release', artist: 'Solo', album: '' });
    expect(items.map((i) => i.recordingId)).not.toContain('rec-3');
    expect(items).toHaveLength(4);
  });

  it('ignoriert nicht numerische Titelnummern (Vinyl) und entfernt Dubletten', () => {
    const items = mapRecordings({
      recordings: [
        {
          id: 'r',
          title: 'T',
          'artist-credit': [{ name: 'A' }],
          releases: [
            { id: '1', title: 'Album', date: '2000-01-01', media: [{ position: 1, track: [{ number: 'A1' }] }] },
            { id: '2', title: 'album', date: '2000-06-01' },
          ],
        },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0].trackNumber).toBeUndefined();
    expect(items[0].discNumber).toBe(1);
  });

  it('verträgt unerwartete Antworten', () => {
    expect(mapRecordings(null)).toEqual([]);
    expect(mapRecordings({})).toEqual([]);
    expect(mapRecordings({ recordings: 'x' })).toEqual([]);
  });
});

describe('Drosselung', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('startet die erste Aufgabe sofort und hält danach den Mindestabstand', async () => {
    const throttle = createThrottle(1000);
    const starts: number[] = [];
    const task = async () => {
      starts.push(Date.now());
    };
    const t0 = Date.now();
    const all = Promise.all([throttle(task), throttle(task), throttle(task)]);
    await vi.advanceTimersByTimeAsync(0);
    expect(starts).toEqual([t0]);
    await vi.advanceTimersByTimeAsync(999);
    expect(starts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(starts).toEqual([t0, t0 + 1000]);
    await vi.advanceTimersByTimeAsync(1000);
    await all;
    expect(starts).toEqual([t0, t0 + 1000, t0 + 2000]);
  });

  it('wartet nicht, wenn seit dem letzten Start genug Zeit vergangen ist', async () => {
    const throttle = createThrottle(1000);
    const task = vi.fn(async () => 'ok');
    await throttle(task);
    await vi.advanceTimersByTimeAsync(5000);
    const second = throttle(task);
    await vi.advanceTimersByTimeAsync(0);
    await expect(second).resolves.toBe('ok');
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('führt Aufgaben nacheinander aus und gibt Ergebnisse und Fehler an den jeweiligen Aufrufer', async () => {
    const throttle = createThrottle(100);
    const order: string[] = [];
    const first = throttle(async () => {
      order.push('a');
      throw new Error('kaputt');
    });
    const firstResult = first.catch((e: Error) => e.message);
    const second = throttle(async () => {
      order.push('b');
      return 2;
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(await firstResult).toBe('kaputt');
    expect(await second).toBe(2);
    expect(order).toEqual(['a', 'b']);
  });
});

describe('searchRecordings', () => {
  const noThrottle = <T>(task: () => Promise<T>) => task();
  const input = { title: 'Nachtfahrt', artist: 'Lena Marrow' };
  let cache: Map<string, MusicBrainzSuggestion[]>;
  beforeEach(() => {
    cache = new Map();
    clearSuggestionCache();
  });

  it('ruft die richtige URL auf, mappt das Ergebnis und cached es', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(RECORDINGS));
    const first = await searchRecordings(input, { fetchFn, throttle: noThrottle, cache });
    expect(first.length).toBeGreaterThan(0);
    const [url] = fetchFn.mock.calls[0] as unknown as [string];
    expect(new URL(url).searchParams.get('query')).toBe('recording:"Nachtfahrt" AND artist:"Lena Marrow"');
    const second = await searchRecordings(input, { fetchFn, throttle: noThrottle, cache });
    expect(second).toBe(first);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('läuft über die Drosselung', async () => {
    let runs = 0;
    const throttle = <T,>(task: () => Promise<T>) => {
      runs += 1;
      return task();
    };
    await searchRecordings(input, { fetchFn: async () => jsonResponse({ recordings: [] }), throttle, cache });
    expect(runs).toBe(1);
  });

  it('fragt ohne Titel nicht an', async () => {
    const fetchFn = vi.fn();
    expect(await searchRecordings({ title: ' ' }, { fetchFn, throttle: noThrottle, cache })).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('meldet 503 und 429 als ausgelastet', async () => {
    for (const status of [503, 429]) {
      const fetchFn = vi.fn(async () => jsonResponse({}, status));
      await expect(searchRecordings(input, { fetchFn, throttle: noThrottle, cache })).rejects.toMatchObject({
        kind: 'busy',
        message: expect.stringContaining('ausgelastet'),
      });
    }
    expect(cache.size).toBe(0);
  });

  it('meldet sonstige HTTP-Fehler, Netzfehler und ungültige Antworten verständlich', async () => {
    await expect(
      searchRecordings(input, { fetchFn: async () => jsonResponse({}, 400), throttle: noThrottle, cache }),
    ).rejects.toMatchObject({ kind: 'http', message: expect.stringContaining('400') });

    const offline = searchRecordings(input, {
      fetchFn: async () => {
        throw new TypeError('Failed to fetch');
      },
      throttle: noThrottle,
      cache,
    });
    await expect(offline).rejects.toBeInstanceOf(MusicBrainzError);
    await expect(offline).rejects.toMatchObject({ kind: 'offline', message: expect.stringContaining('Verbindung') });

    const broken = { ...jsonResponse({}), json: async () => Promise.reject(new SyntaxError('x')) } as Response;
    await expect(
      searchRecordings(input, { fetchFn: async () => broken, throttle: noThrottle, cache }),
    ).rejects.toMatchObject({ kind: 'response' });
  });

  it('meldet offline, ohne eine Anfrage zu stellen', async () => {
    const fetchFn = vi.fn();
    const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      await expect(searchRecordings(input, { fetchFn, throttle: noThrottle, cache })).rejects.toMatchObject({
        kind: 'offline',
      });
      expect(fetchFn).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('nutzt als Standard ein Mindestintervall über 1 s', () => {
    expect(MIN_REQUEST_INTERVAL_MS).toBeGreaterThanOrEqual(1000);
  });
});

describe('fetchCoverImage', () => {
  const imageResponse = (type = 'image/jpeg', size = 4): Response =>
    ({ ok: true, status: 200, blob: async () => new Blob(['x'.repeat(size)], { type }) }) as unknown as Response;
  const notFound = { ok: false, status: 404 } as Response;

  it('lädt front-500', async () => {
    const fetchFn = vi.fn(async (_url: RequestInfo | URL) => imageResponse());
    const blob = await fetchCoverImage('rel-1', { fetchFn });
    expect(blob?.type).toBe('image/jpeg');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0][0]).toBe('https://coverartarchive.org/release/rel-1/front-500');
  });

  it('fällt bei 404 auf front zurück', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(notFound).mockResolvedValueOnce(imageResponse('image/png'));
    const blob = await fetchCoverImage('rel-1', { fetchFn });
    expect(blob?.type).toBe('image/png');
    expect(fetchFn.mock.calls[1][0]).toBe('https://coverartarchive.org/release/rel-1/front');
  });

  it('liefert still null bei 404, Netzfehler oder Nicht-Bild', async () => {
    expect(await fetchCoverImage('r', { fetchFn: async () => notFound })).toBeNull();
    const failing = vi.fn(async () => {
      throw new TypeError('offline');
    });
    expect(await fetchCoverImage('r', { fetchFn: failing })).toBeNull();
    expect(failing).toHaveBeenCalledTimes(1);
    expect(await fetchCoverImage('r', { fetchFn: async () => imageResponse('text/html') })).toBeNull();
    expect(await fetchCoverImage('r', { fetchFn: async () => imageResponse('image/png', 0) })).toBeNull();
  });
});
