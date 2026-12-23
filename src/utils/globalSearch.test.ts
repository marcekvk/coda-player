import { describe, expect, it } from 'vitest';
import { makeTrack } from '../test/fixtures';
import type { CodaPlaylist, CollectionRecord } from '../types/music';
import { EMPTY_GLOBAL_RESULTS, hasGlobalResults, searchEverything } from './globalSearch';

const playlist = (id: string, name: string, description?: string): CodaPlaylist => ({
  id,
  name,
  ...(description ? { description } : {}),
  trackIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
});

const tracks = [
  makeTrack('1', { title: 'Where Is The Love', artist: 'Black Eyed Peas', album: 'Elephunk' }),
  makeTrack('2', { title: 'Pump It', artist: 'Black Eyed Peas', album: 'Monkey Business' }),
  makeTrack('3', { title: 'Café del Mar', artist: 'Energy 52', album: 'Café Sampler' }),
  makeTrack('4', { title: 'Lose Yourself', artist: 'Eminem', album: '' }),
];
const playlists = [playlist('p1', 'Café Abend', 'Ruhig'), playlist('p2', 'Training', 'Peas und Reis')];

describe('searchEverything', () => {
  it('leere Suche liefert nichts', () => {
    expect(searchEverything('  ', { tracks, playlists })).toBe(EMPTY_GLOBAL_RESULTS);
    expect(hasGlobalResults(EMPTY_GLOBAL_RESULTS)).toBe(false);
  });

  it('findet Titel, Alben, Künstler und Playlists gruppiert', () => {
    const results = searchEverything('peas', { tracks, playlists });
    expect(results.tracks.map((t) => t.id)).toEqual(['1', '2']);
    expect(results.artists.map((a) => a.name)).toEqual(['Black Eyed Peas']);
    expect(results.albums.map((a) => a.title)).toEqual(['Elephunk', 'Monkey Business']); // über den Albumkünstler
    expect(results.playlists.map((p) => p.name)).toEqual(['Training']); // über die Beschreibung
    expect(hasGlobalResults(results)).toBe(true);
  });

  it('Alben treffen über Albumtitel oder Künstler, „Ohne Album“ ist keine Albumkarte', () => {
    const byAlbum = searchEverything('elephunk', { tracks, playlists });
    expect(byAlbum.albums.map((a) => a.title)).toEqual(['Elephunk']);
    const byArtist = searchEverything('eminem', { tracks, playlists });
    expect(byArtist.albums).toEqual([]);
    expect(byArtist.tracks.map((t) => t.id)).toEqual(['4']);
    expect(byArtist.artists.map((a) => a.name)).toEqual(['Eminem']);
  });

  it('vergleicht normalisiert (Akzente, Groß-/Kleinschreibung)', () => {
    const results = searchEverything('CAFE', { tracks, playlists });
    expect(results.tracks.map((t) => t.id)).toEqual(['3']);
    expect(results.albums.map((a) => a.title)).toEqual(['Café Sampler']);
    expect(results.playlists.map((p) => p.name)).toEqual(['Café Abend']);
  });

  it('begrenzt jede Gruppe', () => {
    const many = Array.from({ length: 20 }, (_, i) => makeTrack(`m${i}`, { title: `Song ${i}`, artist: `Band ${i}` }));
    const results = searchEverything('song', { tracks: many, playlists: [] });
    expect(results.tracks).toHaveLength(5);
  });
});

describe('searchEverything mit Platten', () => {
  const rec = (id: string, artist: string, album: string): CollectionRecord => ({
    id,
    artist,
    album,
    format: 'vinyl',
    addedAt: '2026-01-01T00:00:00.000Z',
  });

  it('Platten ohne Titel erscheinen als Alben (Album, Künstler); Platten mit Dateien nicht doppelt', () => {
    const records = [rec('r1', 'Abba', 'Arrival'), rec('r2', 'Black Eyed Peas', 'Elephunk')];
    const byAlbum = searchEverything('arrival', { tracks, playlists, records });
    expect(byAlbum.albums.map((a) => [a.title, a.recordOnly === true])).toEqual([['Arrival', true]]);
    const byArtist = searchEverything('abba', { tracks, playlists, records });
    expect(byArtist.albums.map((a) => a.title)).toEqual(['Arrival']);
    const linked = searchEverything('elephunk', { tracks, playlists, records });
    expect(linked.albums.map((a) => [a.title, a.recordOnly === true])).toEqual([['Elephunk', false]]);
  });

  it('ohne records: wie bisher', () => {
    expect(searchEverything('arrival', { tracks, playlists }).albums).toEqual([]);
  });
});
