import { afterEach, describe, expect, it } from 'vitest';
import { setActiveLocale } from '../i18n';
import { makeTrack } from '../test/fixtures';
import {
  UNKNOWN_ARTIST_KEY,
  artistAlbums,
  artistKey,
  filterArtists,
  groupTracksByArtist,
  groupTracksByArtistCached,
  normalizeArtistName,
  topArtists,
} from './artists';

afterEach(() => setActiveLocale('de'));

const by = (id: string, artist: string, album = `Album ${id}`) => makeTrack(id, { artist, album });

describe('Normalisierung', () => {
  it('Kleinschreibung, Akzente und Leerraum werden vereinheitlicht', () => {
    expect(normalizeArtistName('  Beyoncé   Knowles ')).toBe('beyonce knowles');
    expect(artistKey({ artist: 'BEYONCE KNOWLES' })).toBe('beyonce knowles');
  });

  it('ein leerer Künstler hat den Schlüssel der Sammelgruppe', () => {
    expect(artistKey({ artist: '' })).toBe(UNKNOWN_ARTIST_KEY);
    expect(artistKey({ artist: '   ' })).toBe(UNKNOWN_ARTIST_KEY);
  });
});

describe('Gruppierung', () => {
  it('nimmt das artist-Feld als Ganzes: kein Splitten bei ", ", "&" oder "feat."', () => {
    const groups = groupTracksByArtist([
      by('1', 'Earth, Wind & Fire'),
      by('2', 'Tyler, The Creator'),
      by('3', 'Black Eyed Peas feat. Shakira'),
      by('4', 'Black Eyed Peas'),
    ]);
    expect(groups.map((g) => g.name)).toEqual([
      'Black Eyed Peas',
      'Black Eyed Peas feat. Shakira',
      'Earth, Wind & Fire',
      'Tyler, The Creator',
    ]);
  });

  it('fasst Schreibweisen (Groß-/Kleinschreibung, Akzente) zusammen und behält die erste Schreibweise', () => {
    const groups = groupTracksByArtist([by('1', 'Beyoncé'), by('2', 'beyonce'), by('3', 'BEYONCÉ ')]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ name: 'Beyoncé', trackCount: 3, key: 'beyonce' });
  });

  it('zählt Titel und verschiedene Alben (Titel ohne Album zählen nicht als Album)', () => {
    const [group] = groupTracksByArtist([
      by('1', 'Mia', 'Eins'),
      by('2', 'Mia', 'Eins'),
      by('3', 'Mia', 'Zwei'),
      by('4', 'Mia', ''),
    ]);
    expect(group.trackCount).toBe(4);
    expect(group.albumCount).toBe(2);
  });

  it('sortiert alphabetisch nach den Regeln der Sprache (ä bei a, ohne Groß-/Kleinschreibung)', () => {
    const names = groupTracksByArtist([by('1', 'Zoe'), by('2', 'Ärzte'), by('3', 'bob'), by('4', 'Anna')]).map(
      (g) => g.name,
    );
    expect(names).toEqual(['Anna', 'Ärzte', 'bob', 'Zoe']);
  });

  it('sortiert Zahlen im Namen numerisch', () => {
    const names = groupTracksByArtist([by('1', 'Band 10'), by('2', 'Band 9')]).map((g) => g.name);
    expect(names).toEqual(['Band 9', 'Band 10']);
  });

  it('Titel ohne Künstler bilden „Unbekannter Künstler“ am Ende, in der aktiven Sprache', () => {
    const tracks = [by('1', ''), by('2', 'Zed'), by('3', '  ')];
    const de = groupTracksByArtist(tracks);
    expect(de.map((g) => g.name)).toEqual(['Zed', 'Unbekannter Künstler']);
    expect(de[1]).toMatchObject({ isUnknown: true, key: UNKNOWN_ARTIST_KEY, trackCount: 2 });
    setActiveLocale('en');
    expect(groupTracksByArtist(tracks).map((g) => g.name)).toEqual(['Zed', 'Unknown artist']);
  });

  it('der Cache liefert je Titel-Array dasselbe Ergebnis und rechnet bei Sprachwechsel neu', () => {
    const tracks = [by('1', ''), by('2', 'Zed')];
    const first = groupTracksByArtistCached(tracks);
    expect(groupTracksByArtistCached(tracks)).toBe(first);
    setActiveLocale('en');
    const second = groupTracksByArtistCached(tracks);
    expect(second).not.toBe(first);
    expect(second[1].name).toBe('Unknown artist');
  });
});

describe('Suche und Alben', () => {
  const groups = groupTracksByArtist([by('1', 'Beyoncé'), by('2', 'Björk'), by('3', 'Adele')]);

  it('filterArtists vergleicht normalisiert (Akzente, Groß-/Kleinschreibung); leere Suche = alle', () => {
    expect(filterArtists(groups, 'BEYONCE').map((g) => g.name)).toEqual(['Beyoncé']);
    expect(filterArtists(groups, 'bj').map((g) => g.name)).toEqual(['Björk']);
    expect(filterArtists(groups, '  ')).toHaveLength(3);
    expect(filterArtists(groups, 'zzz')).toEqual([]);
  });

  it('artistAlbums liefert nur die Alben der Titel dieses Künstlers, ohne „Ohne Album“', () => {
    const [group] = groupTracksByArtist([
      by('1', 'Mia', 'Eins'),
      by('2', 'Mia', 'Eins'),
      by('3', 'Mia', 'Zwei'),
      by('4', 'Mia', ''),
    ]);
    const albums = artistAlbums(group);
    expect(albums.map((a) => [a.title, a.tracks.length])).toEqual([
      ['Eins', 2],
      ['Zwei', 1],
    ]);
  });
});

describe('topArtists', () => {
  const tracks = [
    by('1', 'Zed'),
    by('2', 'Zed'),
    by('3', 'Amy'),
    by('4', 'Bob'),
    by('5', ''),
    by('6', ''),
    by('7', ''),
  ];
  const groups = groupTracksByArtist(tracks);

  it('sortiert nach Zahl der Titel, bei Gleichstand alphabetisch', () => {
    expect(topArtists(groups, 10).map((g) => g.name)).toEqual(['Zed', 'Amy', 'Bob']);
  });

  it('lässt "Unbekannter Künstler" aus, auch wenn er die meisten Titel hat', () => {
    expect(topArtists(groups, 10).some((g) => g.isUnknown)).toBe(false);
  });

  it('begrenzt die Zahl; Grenzwerte 0 und negativ liefern nichts', () => {
    expect(topArtists(groups, 2).map((g) => g.name)).toEqual(['Zed', 'Amy']);
    expect(topArtists(groups, 0)).toEqual([]);
    expect(topArtists(groups, -1)).toEqual([]);
    expect(topArtists([], 5)).toEqual([]);
  });
});
