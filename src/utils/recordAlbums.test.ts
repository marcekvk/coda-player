import { beforeEach, describe, expect, it } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import type { CodaTrack, CollectionRecord } from '../types/music';
import { albumKey, groupTracksByAlbumCached } from './albums';
import {
  artistRecordAlbums,
  collectionAlbums,
  findAlbumOrRecord,
  findRecordDetail,
  linkKeyForImport,
  recordAlbumKey,
  recordArtistName,
  recordDetailGroup,
  recordFileCount,
  recordLinks,
  recordOnlyAlbums,
} from './recordAlbums';

beforeEach(() => resetStore());

const rec = (id: string, overrides: Partial<CollectionRecord> = {}): CollectionRecord => ({
  id,
  artist: `Artist ${id}`,
  album: `Album ${id}`,
  format: 'vinyl',
  addedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});
const track = (id: string, overrides: Partial<CodaTrack> = {}): CodaTrack =>
  makeTrack(id, { artist: 'Lena Marrow', albumArtist: 'Lena Marrow', album: 'Nachtfahrt', ...overrides });

describe('Dateien einer Platte über den Album-Schlüssel', () => {
  it('Titel mit gleichem Künstler + Album (normalisiert) gehören zur Platte; nur lokale Titel zählen als Dateien', () => {
    const tracks = [track('a'), track('b'), track('c', { sources: ['spotify'], activeSource: 'spotify' })];
    const records = [rec('r1', { artist: 'LENA  marrow', album: 'nachtfahrt' })];
    const link = recordLinks(records, tracks).get('r1');
    expect(link?.group?.tracks).toHaveLength(3);
    expect(link?.files.map((t) => t.id)).toEqual(['a', 'b']);
    expect(recordFileCount(recordLinks(records, tracks), 'r1')).toBe(2);
  });

  it('Platte ohne passendes Album: keine Dateien, kein Album', () => {
    const link = recordLinks([rec('r1')], [track('a')]).get('r1');
    expect(link?.group).toBeUndefined();
    expect(link?.files).toEqual([]);
  });

  it('ein Album nur aus Spotify-Titeln ist verknüpft, hat aber keine Dateien', () => {
    const tracks = [track('a', { sources: ['spotify'], activeSource: 'spotify' })];
    const link = recordLinks([rec('r1', { artist: 'Lena Marrow', album: 'Nachtfahrt' })], tracks).get('r1');
    expect(link?.group).toBeDefined();
    expect(link?.files).toHaveLength(0);
  });

  it('linkedAlbumKey hat Vorrang (die Tags nennen ein anderes Album als die Platte)', () => {
    const tracks = [track('a', { artist: 'L. Marrow', albumArtist: 'L. Marrow', album: 'Night Drive' })];
    const key = albumKey(tracks[0]);
    const records = [rec('r1', { artist: 'Lena Marrow', album: 'Nachtfahrt' }), rec('r2', { artist: 'Lena Marrow', album: 'Nachtfahrt', linkedAlbumKey: key })];
    const links = recordLinks(records, tracks);
    expect(links.get('r1')?.files).toHaveLength(0);
    expect(links.get('r2')?.files.map((t) => t.id)).toEqual(['a']);
  });

  it('wird je records- und tracks-Array gemerkt', () => {
    const tracks = [track('a')];
    const records = [rec('r1')];
    expect(recordLinks(records, tracks)).toBe(recordLinks(records, tracks));
    expect(recordLinks(records, [...tracks])).not.toBe(recordLinks(records, tracks));
  });

  it('der Album-Schlüssel der Platte hat dasselbe Format wie der der Titel', () => {
    expect(recordAlbumKey({ artist: 'Lena Marrow', album: 'Nachtfahrt' })).toBe(albumKey(track('a')));
  });
});

describe('Platten ohne Titel als Alben der Kollektion', () => {
  const tracks = [track('a'), track('b', { artist: 'Zappa', albumArtist: 'Zappa', album: 'Joe' })];

  it('nur Platten ohne passendes Album sind "Nur Platte"; ohne Titel, mit Cover und Jahr der Platte', () => {
    const records = [
      rec('r1', { artist: 'Lena Marrow', album: 'Nachtfahrt' }),
      rec('r2', { artist: 'Nur auf Platte', album: 'Ohne MP3', year: 1984, coverUrl: 'coda-cover:r2#v1', format: 'cd' }),
    ];
    const only = recordOnlyAlbums(records, tracks);
    expect(only).toHaveLength(1);
    expect(only[0]).toMatchObject({
      title: 'Ohne MP3',
      artist: 'Nur auf Platte',
      year: 1984,
      coverUrl: 'coda-cover:r2#v1',
      tracks: [],
      recordOnly: true,
      recordId: 'r2',
      isNoAlbum: false,
    });
  });

  it('doppelte Platten (gleicher Künstler + Album) ergeben ein Album', () => {
    expect(recordOnlyAlbums([rec('r1', { artist: 'A', album: 'B' }), rec('r2', { artist: 'a', album: 'b' })], [])).toHaveLength(1);
  });

  it('collectionAlbums: Alben aus Titeln plus Platten, sortiert; Quellenfilter "Lokal"/"Spotify" zeigt sie nicht', () => {
    const records = [rec('r2', { artist: 'Kate Bush', album: 'Hounds of Love' })];
    const groups = groupTracksByAlbumCached(tracks);
    const all = collectionAlbums({ groups, records, allTracks: tracks, searchQuery: '', allSources: true });
    // Einsortiert nach Künstler: Kate Bush, Lena Marrow, Zappa.
    expect(all.map((g) => g.title)).toEqual(['Hounds of Love', 'Nachtfahrt', 'Joe']);
    const filtered = collectionAlbums({ groups, records, allTracks: tracks, searchQuery: '', allSources: false });
    expect(filtered).toBe(groups);
  });

  it('collectionAlbums: Suche über Künstler, Album, Label, LP-Nr, Genre und Stil', () => {
    const records = [rec('r2', { artist: 'Kate Bush', album: 'Hounds of Love', label: 'EMI', lpNumber: 'A-07', genres: ['Art Pop'], styles: ['Synth'] })];
    const search = (q: string) => collectionAlbums({ groups: [], records, allTracks: [], searchQuery: q, allSources: true }).length;
    for (const hit of ['kate', 'hounds', 'emi', 'a-07', 'art pop', 'synth']) {
      expect(search(hit), hit).toBe(1);
    }
    expect(search('zzz')).toBe(0);
  });

  it('findAlbumOrRecord: Album aus Titeln, sonst das Platten-Album; unbekannt = undefined', () => {
    const records = [rec('r2', { artist: 'Kate Bush', album: 'Hounds of Love' })];
    expect(findAlbumOrRecord(tracks, records, albumKey(tracks[0]))?.tracks).toHaveLength(1);
    const only = findAlbumOrRecord(tracks, records, recordAlbumKey(records[0]));
    expect(only).toMatchObject({ recordOnly: true, tracks: [] });
    expect(findAlbumOrRecord(tracks, records, 'gibt-es-nicht')).toBeUndefined();
  });

  it('sobald Titel zum Album kommen, ist die Platte kein "Nur Platte" mehr', () => {
    const records = [rec('r2', { artist: 'Kate Bush', album: 'Hounds of Love' })];
    expect(recordOnlyAlbums(records, tracks)).toHaveLength(1);
    const more = [...tracks, track('c', { artist: 'Kate Bush', albumArtist: 'Kate Bush', album: 'Hounds of Love' })];
    expect(recordOnlyAlbums(records, more)).toHaveLength(0);
    expect(recordLinks(records, more).get('r2')?.files).toHaveLength(1);
  });
});

describe('linkKeyForImport (Tags gewinnen, die Platte bleibt verknüpft)', () => {
  const record = { artist: 'Lena Marrow', album: 'Nachtfahrt' };

  it('Tags passen zur Platte: kein extra Schlüssel nötig', () => {
    expect(linkKeyForImport(record, [track('a'), track('b')])).toBeNull();
  });

  it('Tags nennen ein anderes Album: dessen Schlüssel (das häufigste Album) wird zurückgegeben', () => {
    const other = (id: string) => track(id, { album: 'Night Drive' });
    const key = linkKeyForImport(record, [other('a'), other('b'), track('c')]);
    expect(key).toBe(albumKey(other('x')));
  });

  it('Titel ohne Album ergeben keinen Schlüssel', () => {
    expect(linkKeyForImport(record, [track('a', { album: '' })])).toBeNull();
    expect(linkKeyForImport(record, [])).toBeNull();
  });

  it('Schreibweise abweichend, aber gleiche Platte (Akzente, Apostroph): kein Schlüssel nötig', () => {
    expect(linkKeyForImport({ artist: 'Guns N’ Roses', album: 'Appetite' }, [track('a', { artist: "Guns N' Roses", albumArtist: "Guns N' Roses", album: 'Appetite' })])).toBeNull();
  });
});

describe('Platten-Detailansicht: Gruppe, Auflösung, Künstler', () => {
  it('Platte ohne Titel: das Platten-Album ohne Titel (Schlüssel aus Künstler + Album, Cover der Platte)', () => {
    const record = rec('r1', { artist: 'Abba', album: 'Arrival', year: 1976, coverUrl: 'https://example.test/c.jpg' });
    const group = recordDetailGroup(record, recordLinks([record], []).get('r1'));
    expect(group).toMatchObject({ key: recordAlbumKey(record), title: 'Arrival', artist: 'Abba', year: 1976, recordOnly: true, tracks: [] });
    expect(group.coverUrl).toBe('https://example.test/c.jpg');
  });

  it('Platte mit Dateien: Schlüssel des Albums, Titel = nur die Dateien, Angaben und Cover der Platte haben Vorrang', () => {
    const tracks = [
      track('a', { coverUrl: 'https://example.test/t.jpg', year: 2000 }),
      track('b', { sources: ['spotify'], activeSource: 'spotify' }),
    ];
    const withCover = rec('r1', { artist: 'Lena Marrow', album: 'Nachtfahrt', coverUrl: 'https://example.test/r.jpg' });
    const noCover = rec('r2', { artist: 'Lena Marrow', album: 'Nachtfahrt', year: 1999 });
    const group = recordDetailGroup(withCover, recordLinks([withCover], tracks).get('r1'));
    expect(group.key).toBe(albumKey(tracks[0]));
    expect(group.tracks.map((t) => t.id)).toEqual(['a']);
    expect(group.recordOnly).toBeUndefined();
    expect(group.coverUrl).toBe('https://example.test/r.jpg');
    expect(group.year).toBe(2000);
    const other = recordDetailGroup(noCover, recordLinks([noCover], tracks).get('r2'));
    expect(other.coverUrl).toBe('https://example.test/t.jpg');
    expect(other.year).toBe(1999);
  });

  it('findRecordDetail: die Platte samt Gruppe; unbekannte ID = undefined', () => {
    const record = rec('r1');
    expect(findRecordDetail([], [record], 'r1')?.group.title).toBe('Album r1');
    expect(findRecordDetail([], [record], 'nope')).toBeUndefined();
  });

  it('artistRecordAlbums: nur Platten ohne Titel des Künstlers (normalisiert); Platten mit Dateien sind schon Alben', () => {
    const records = [
      rec('r1', { artist: 'ABBA', album: 'Arrival' }),
      rec('r2', { artist: 'Abba', album: 'Waterloo' }),
      rec('r3', { artist: 'Lena Marrow', album: 'Nachtfahrt' }),
      rec('r4', { artist: 'Zappa', album: 'Joe' }),
    ];
    const tracks = [track('a')];
    expect(artistRecordAlbums(records, tracks, 'abba').map((g) => g.title)).toEqual(['Arrival', 'Waterloo']);
    expect(artistRecordAlbums(records, tracks, 'lena marrow')).toEqual([]);
    expect(recordArtistName(records, 'abba')).toBe('ABBA');
    expect(recordArtistName(records, 'niemand')).toBeUndefined();
  });
});
