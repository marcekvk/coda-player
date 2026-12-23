import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../test/fixtures';
import { clearReleaseCache } from './musicBrainzReleases';
import {
  COVER_MAX_PX,
  MAX_COVER_BYTES,
  checkCoverFile,
  deleteRecordCover,
  resizeCoverImage,
  saveRecordCover,
  searchRecordCover,
} from './recordCovers';
import type { DecodedImage } from './recordCovers';
import { loadLocalCover } from './localFileStore';

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const release = (id: string, date: string) => ({
  id,
  title: 'The Wall',
  score: '100',
  status: 'Official',
  date,
  'artist-credit': [{ name: 'Pink Floyd' }],
});

beforeEach(() => clearReleaseCache());
afterEach(() => vi.restoreAllMocks());

describe('checkCoverFile', () => {
  it('nur JPEG und PNG, höchstens 5 MB', () => {
    expect(checkCoverFile({ type: 'image/jpeg', size: 1000 })).toBeNull();
    expect(checkCoverFile({ type: 'image/png', size: MAX_COVER_BYTES })).toBeNull();
    expect(checkCoverFile({ type: 'image/png', size: MAX_COVER_BYTES + 1 })).toBe('size');
    for (const type of ['image/gif', 'image/webp', 'application/pdf', '']) {
      expect(checkCoverFile({ type, size: 10 })).toBe('type');
    }
  });
});

describe('resizeCoverImage: auf höchstens 600 px', () => {
  const image = (width: number, height: number, rendered = new Blob(['klein'])): DecodedImage & { render: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> } => ({
    width,
    height,
    render: vi.fn(async () => rendered),
    close: vi.fn(),
  });

  it('verkleinert große Bilder unter Beibehaltung des Seitenverhältnisses', async () => {
    const rendered = new Blob(['klein']);
    const decoded = image(1800, 1200, rendered);
    const result = await resizeCoverImage(new Blob(['groß']), COVER_MAX_PX, async () => decoded);
    expect(decoded.render).toHaveBeenCalledWith(600, 400);
    expect(result).toBe(rendered);
    expect(decoded.close).toHaveBeenCalled();
  });

  it('hochformatig: die längere Kante ist 600', async () => {
    const decoded = image(500, 1500);
    await resizeCoverImage(new Blob(['x']), 600, async () => decoded);
    expect(decoded.render).toHaveBeenCalledWith(200, 600);
  });

  it('kleine Bilder bleiben unverändert', async () => {
    const original = new Blob(['orig']);
    const decoded = image(600, 400);
    expect(await resizeCoverImage(original, 600, async () => decoded)).toBe(original);
    expect(decoded.render).not.toHaveBeenCalled();
    expect(decoded.close).toHaveBeenCalled();
  });

  it('nicht lesbare Bilder: Fehler', async () => {
    await expect(resizeCoverImage(new Blob(['x']), 600, async () => image(0, 0))).rejects.toThrow();
    await expect(resizeCoverImage(new Blob(['x']), 600, async () => Promise.reject(new Error('decode')))).rejects.toThrow();
  });
});

describe('Speicherort: IndexedDB, Schlüssel = Platten-ID, im Store nur ein Verweis', () => {
  it('saveRecordCover liefert coda-cover:<Platten-ID>#<Version> und legt den Blob unter der Platten-ID ab; deleteRecordCover räumt auf', async () => {
    const ref = await saveRecordCover('rec_cover1', new Blob(['bild'], { type: 'image/png' }));
    expect(ref).toMatch(/^coda-cover:rec_cover1#.+/);
    expect(ref.startsWith('data:')).toBe(false);
    expect(await loadLocalCover('rec_cover1')).not.toBeNull();
    await deleteRecordCover('rec_cover1');
    expect(await loadLocalCover('rec_cover1')).toBeNull();
  });
});

describe('searchRecordCover (gemockte Netzantworten)', () => {
  const image = () => ({ ok: true, status: 200, blob: async () => new Blob(['img'], { type: 'image/jpeg' }) }) as unknown as Response;
  const missing = () => ({ ok: false, status: 404, blob: async () => new Blob() }) as unknown as Response;

  const run = (handler: (url: string) => Response | Promise<Response>) => {
    const fetchFn = vi.fn(async (url: string) => handler(url));
    const result = searchRecordCover(
      { artist: 'Pink Floyd', album: 'The Wall' },
      { fetchFn: fetchFn as unknown as typeof fetch, throttle: (task) => task(), cache: new Map() },
    );
    return { result, fetchFn };
  };

  it('Treffer: Titelbild front-500 aus dem Cover Art Archive; mit Release-ID, Titel und Künstler für die Vorschau', async () => {
    const { result, fetchFn } = run((url) =>
      url.includes('musicbrainz.org') ? jsonResponse({ releases: [release(ID1, '1979')] }) : image(),
    );
    const found = await result;
    expect(found).toMatchObject({ status: 'found', releaseId: ID1, title: 'The Wall', artist: 'Pink Floyd', year: 1979 });
    const urls = fetchFn.mock.calls.map((call) => call[0] as string);
    expect(urls[1]).toBe(`https://coverartarchive.org/release/${ID1}/front-500`);
    expect(urls).toHaveLength(2);
  });

  it('404 beim Bild ist still: das nächste passende Release wird versucht; am Ende "no-cover" mit der Zuordnung', async () => {
    const { result, fetchFn } = run((url) =>
      url.includes('musicbrainz.org') ? jsonResponse({ releases: [release(ID1, '1979'), release(ID2, '1980')] }) : missing(),
    );
    expect(await result).toEqual({ status: 'no-cover', releaseId: ID1 });
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('das zweite Release hat ein Cover: dieses gilt', async () => {
    const { result } = run((url) => {
      if (url.includes('musicbrainz.org')) {
        return jsonResponse({ releases: [release(ID1, '1979'), release(ID2, '1980')] });
      }
      return url.includes(ID2) ? image() : missing();
    });
    expect(await result).toMatchObject({ status: 'found', releaseId: ID2 });
  });

  it('kein passendes Release (Score oder Name): "none", kein Bildabruf', async () => {
    const { result, fetchFn } = run(() => jsonResponse({ releases: [{ ...release(ID1, '1979'), score: '60' }] }));
    expect(await result).toEqual({ status: 'none' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('Netzfehler beim Bild: still "no-cover"; Fehler der MusicBrainz-Suche: Fehler (leiser Hinweis in der Maske)', async () => {
    const { result } = run((url) => (url.includes('musicbrainz.org') ? jsonResponse({ releases: [release(ID1, '1979')] }) : (Promise.reject(new TypeError('net')) as never)));
    expect(await result).toEqual({ status: 'no-cover', releaseId: ID1 });
    const { result: failing } = run(() => jsonResponse({}, 503));
    await expect(failing).rejects.toMatchObject({ kind: 'busy' });
  });

  it('eine Antwort, die kein Bild ist, zählt als kein Cover', async () => {
    const { result } = run((url) =>
      url.includes('musicbrainz.org')
        ? jsonResponse({ releases: [release(ID1, '1979')] })
        : ({ ok: true, status: 200, blob: async () => new Blob(['<html>'], { type: 'text/html' }) } as unknown as Response),
    );
    expect(await result).toEqual({ status: 'no-cover', releaseId: ID1 });
  });
});
