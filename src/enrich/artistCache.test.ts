import { beforeEach, describe, expect, it } from 'vitest';
import {
  FOUND_TTL_MS,
  MISSING_TTL_MS,
  clearArtistCache,
  isFresh,
  parseCachedArtist,
  parseCachedSpotifyArtist,
  readAllCachedArtistImages,
  readCachedArtist,
  readCachedSpotifyArtist,
  ttlFor,
  writeCachedArtist,
  writeCachedSpotifyArtist,
} from './artistCache';
import type { ArtistInfo } from './artistCache';

const DAY = 24 * 60 * 60 * 1000;
const info: ArtistInfo = { mbid: 'm1', name: 'Black Eyed Peas', imageFile: 'x.jpg' };

describe('TTL', () => {
  it('Treffer gelten 30 Tage, „nicht gefunden“ 7 Tage', () => {
    expect(FOUND_TTL_MS).toBe(30 * DAY);
    expect(MISSING_TTL_MS).toBe(7 * DAY);
    expect(ttlFor({ status: 'found' })).toBe(30 * DAY);
    expect(ttlFor({ status: 'missing' })).toBe(7 * DAY);
  });

  it('isFresh: knapp unter der Grenze frisch, an der Grenze abgelaufen', () => {
    const t0 = 1_000_000;
    expect(isFresh({ status: 'found', fetchedAt: t0 }, t0 + 30 * DAY - 1)).toBe(true);
    expect(isFresh({ status: 'found', fetchedAt: t0 }, t0 + 30 * DAY)).toBe(false);
    expect(isFresh({ status: 'missing', fetchedAt: t0 }, t0 + 7 * DAY - 1)).toBe(true);
    expect(isFresh({ status: 'missing', fetchedAt: t0 }, t0 + 7 * DAY)).toBe(false);
    // 8 Tage: "gefunden" noch frisch, "nicht gefunden" nicht mehr.
    expect(isFresh({ status: 'found', fetchedAt: t0 }, t0 + 8 * DAY)).toBe(true);
    expect(isFresh({ status: 'missing', fetchedAt: t0 }, t0 + 8 * DAY)).toBe(false);
  });

  it('ein Zeitstempel in der Zukunft oder ein ungültiger Wert gilt als abgelaufen', () => {
    expect(isFresh({ status: 'found', fetchedAt: 2000 }, 1000)).toBe(false);
    expect(isFresh({ status: 'found', fetchedAt: Number.NaN }, 1000)).toBe(false);
  });
});

describe('parseCachedArtist', () => {
  it('prüft die Form gelesener Einträge', () => {
    expect(parseCachedArtist({ status: 'missing', fetchedAt: 5 })).toEqual({ status: 'missing', fetchedAt: 5 });
    expect(parseCachedArtist({ status: 'found', fetchedAt: 5, info })).toEqual({ status: 'found', fetchedAt: 5, info });
    expect(parseCachedArtist({ status: 'found', fetchedAt: 5 })).toBeNull();
    expect(parseCachedArtist({ status: 'found', fetchedAt: 5, info: { mbid: 1 } })).toBeNull();
    expect(parseCachedArtist({ status: 'other', fetchedAt: 5 })).toBeNull();
    expect(parseCachedArtist({ status: 'missing' })).toBeNull();
    expect(parseCachedArtist(null)).toBeNull();
    expect(parseCachedArtist('x')).toBeNull();
  });
});

describe('parseCachedSpotifyArtist', () => {
  const artist = { id: 'sp1', name: 'Adele', genres: ['soul'], imageUrl: 'https://i.scdn.co/a' };

  it('prüft die Form gelesener Spotify-Einträge', () => {
    expect(parseCachedSpotifyArtist({ status: 'found', fetchedAt: 5, artist })).toEqual({ status: 'found', fetchedAt: 5, artist });
    expect(parseCachedSpotifyArtist({ status: 'missing', fetchedAt: 5 })).toEqual({ status: 'missing', fetchedAt: 5 });
    expect(parseCachedSpotifyArtist({ status: 'found', fetchedAt: 5, artist: { id: 1 } })).toBeNull();
    expect(parseCachedSpotifyArtist({ status: 'found', fetchedAt: 5, artist: { id: 'x', name: 'y' } })).toBeNull();
    expect(parseCachedSpotifyArtist({ status: 'found', fetchedAt: 5 })).toBeNull();
    expect(parseCachedSpotifyArtist(null)).toBeNull();
    expect(
      parseCachedSpotifyArtist({ status: 'found', fetchedAt: 1, artist: { id: 'a', name: 'b', genres: ['x', 3] } }),
    ).toEqual({ status: 'found', fetchedAt: 1, artist: { id: 'a', name: 'b', genres: ['x'] } });
  });

  it('ein Spotify-Eintrag ist kein gültiger Wikipedia-Eintrag und umgekehrt', () => {
    expect(parseCachedArtist({ status: 'found', fetchedAt: 5, artist })).toBeNull();
    expect(parseCachedSpotifyArtist({ status: 'found', fetchedAt: 5, info })).toBeNull();
  });
});

describe('IndexedDB „coda-enrich“', () => {
  beforeEach(async () => {
    await clearArtistCache();
  });

  it('schreibt und liest Einträge unter dem normalisierten Namen', async () => {
    expect(await readCachedArtist('black eyed peas')).toBeNull();
    await writeCachedArtist('black eyed peas', { status: 'found', fetchedAt: 10, info });
    await writeCachedArtist('unbekannt', { status: 'missing', fetchedAt: 20 });
    expect(await readCachedArtist('black eyed peas')).toEqual({ status: 'found', fetchedAt: 10, info });
    expect(await readCachedArtist('unbekannt')).toEqual({ status: 'missing', fetchedAt: 20 });
  });

  it('Spotify-Zuordnung und Wikipedia-Eintrag desselben Künstlers liegen unter getrennten Schlüsseln', async () => {
    const artist = { id: 'sp1', name: 'Black Eyed Peas', genres: [] };
    await writeCachedArtist('black eyed peas', { status: 'found', fetchedAt: 10, info });
    await writeCachedSpotifyArtist('spotify:black eyed peas', { status: 'found', fetchedAt: 11, artist });
    expect(await readCachedArtist('black eyed peas')).toEqual({ status: 'found', fetchedAt: 10, info });
    expect(await readCachedSpotifyArtist('spotify:black eyed peas')).toEqual({ status: 'found', fetchedAt: 11, artist });
    expect(await readCachedSpotifyArtist('black eyed peas')).toBeNull();
    expect(await readCachedArtist('spotify:black eyed peas')).toBeNull();
  });

  it('liegt in einer eigenen Datenbank, nicht im Haupt-Store', async () => {
    await writeCachedArtist('x', { status: 'missing', fetchedAt: 1 });
    const names = (await indexedDB.databases()).map((db) => db.name);
    expect(names).toContain('coda-enrich');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('coda-enrich');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect([...db.objectStoreNames]).toEqual(['artists']);
    db.close();
  });
});

describe('readAllCachedArtistImages', () => {
  beforeEach(async () => {
    await clearArtistCache();
  });

  it('liest in einem Durchlauf nur Einträge mit Bild, verkleinert auf die Bildfelder', async () => {
    const withSummary: ArtistInfo = {
      ...info,
      summary: { lang: 'de', title: 'T', extract: 'langer Text', pageUrl: 'https://x' },
    };
    await writeCachedArtist('wikipedia:black eyed peas', { status: 'found', fetchedAt: 10, info: withSummary });
    await writeCachedArtist('wikipedia:ohne bild', { status: 'found', fetchedAt: 10, info: { mbid: 'm2', name: 'Ohne Bild' } });
    await writeCachedArtist('wikipedia:fehlt', { status: 'missing', fetchedAt: 10 });
    await writeCachedSpotifyArtist('spotify:adele', {
      status: 'found',
      fetchedAt: 11,
      artist: { id: 'sp1', name: 'Adele', genres: ['soul'], imageUrl: 'https://i.scdn.co/a' },
    });
    await writeCachedSpotifyArtist('spotify:ohne', { status: 'found', fetchedAt: 11, artist: { id: 'sp2', name: 'Ohne', genres: [] } });

    const all = await readAllCachedArtistImages();
    expect([...all.keys()].sort()).toEqual(['spotify:adele', 'wikipedia:black eyed peas']);
    expect(all.get('wikipedia:black eyed peas')).toEqual({
      status: 'found',
      fetchedAt: 10,
      info: { mbid: 'm1', name: 'Black Eyed Peas', imageFile: 'x.jpg' },
    });
    expect(all.get('spotify:adele')).toMatchObject({ artist: { imageUrl: 'https://i.scdn.co/a', genres: [] } });
  });

  it('ein abgelaufener Eintrag zählt mit (ein altes Bild ist besser als ein Platzhalter)', async () => {
    await writeCachedArtist('wikipedia:alt', { status: 'found', fetchedAt: 1, info: { ...info, name: 'Alt' } });
    expect((await readAllCachedArtistImages()).has('wikipedia:alt')).toBe(true);
  });
});
