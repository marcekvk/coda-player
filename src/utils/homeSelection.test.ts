import { describe, expect, it } from 'vitest';
import { makeTrack } from '../test/fixtures';
import { groupTracksByAlbum } from './albums';
import {
  addHomeAlbumId,
  dropTargetIndex,
  homeSelectionAlbums,
  moveHomeAlbumId,
  removeHomeAlbumId,
  sanitizeHomeAlbumIds,
} from './homeSelection';

describe('Auswahl ändern', () => {
  it('hängt neue Alben hinten an und ignoriert Dubletten und leere Schlüssel', () => {
    const ids = ['a', 'b'];
    expect(addHomeAlbumId(ids, 'c')).toEqual(['a', 'b', 'c']);
    expect(addHomeAlbumId(ids, 'a')).toBe(ids);
    expect(addHomeAlbumId(ids, '')).toBe(ids);
    expect(ids).toEqual(['a', 'b']);
  });

  it('entfernt ein Album; ein unbekanntes ändert nichts', () => {
    const ids = ['a', 'b', 'c'];
    expect(removeHomeAlbumId(ids, 'b')).toEqual(['a', 'c']);
    expect(removeHomeAlbumId(ids, 'x')).toBe(ids);
  });

  it('verschiebt auf einen Zielindex (nach dem Verschieben), begrenzt auf die Liste', () => {
    const ids = ['a', 'b', 'c', 'd'];
    expect(moveHomeAlbumId(ids, 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveHomeAlbumId(ids, 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveHomeAlbumId(ids, 'b', 99)).toEqual(['a', 'c', 'd', 'b']);
    expect(moveHomeAlbumId(ids, 'c', -5)).toEqual(['c', 'a', 'b', 'd']);
    expect(moveHomeAlbumId(ids, 'b', 1)).toBe(ids); // schon dort
    expect(moveHomeAlbumId(ids, 'x', 0)).toBe(ids);
  });

  it('Zielindex beim Ziehen: vor/nach einer Karte, vor und hinter der Ausgangsposition', () => {
    // [a b c d]: a auf "nach c" -> hinter c, also Index 2 nach dem Entfernen
    expect(dropTargetIndex(0, 2, 'after')).toBe(2);
    expect(dropTargetIndex(0, 2, 'before')).toBe(1);
    // d auf "vor a" -> Index 0; d auf "nach a" -> Index 1
    expect(dropTargetIndex(3, 0, 'before')).toBe(0);
    expect(dropTargetIndex(3, 0, 'after')).toBe(1);
    // Ablegen unmittelbar neben sich selbst ändert nichts
    expect(dropTargetIndex(1, 0, 'after')).toBe(1);
    expect(dropTargetIndex(1, 2, 'before')).toBe(1);
  });
});

describe('sanitizeHomeAlbumIds', () => {
  it('übernimmt nur Zeichenketten, ohne Dubletten und leere Einträge', () => {
    expect(sanitizeHomeAlbumIds(['a', 'a', '', 3, null, 'b', {}])).toEqual(['a', 'b']);
    expect(sanitizeHomeAlbumIds(undefined)).toEqual([]);
    expect(sanitizeHomeAlbumIds('abc')).toEqual([]);
  });
});

describe('homeSelectionAlbums', () => {
  const tracks = [
    makeTrack('1', { artist: 'A', album: 'Eins' }),
    makeTrack('2', { artist: 'B', album: 'Zwei' }),
    makeTrack('3', { artist: 'C', album: '' }),
  ];
  const albums = groupTracksByAlbum(tracks);
  const keyOf = (title: string) => albums.find((a) => a.title === title)?.key as string;

  it('liefert die Alben in gespeicherter Reihenfolge', () => {
    expect(homeSelectionAlbums(albums, [keyOf('Zwei'), keyOf('Eins')]).map((a) => a.title)).toEqual(['Zwei', 'Eins']);
  });

  it('überspringt Schlüssel verschwundener Alben und "Ohne Album"', () => {
    const noAlbum = albums.find((a) => a.isNoAlbum)?.key as string;
    expect(homeSelectionAlbums(albums, ['weg', keyOf('Eins'), noAlbum]).map((a) => a.title)).toEqual(['Eins']);
    expect(homeSelectionAlbums(albums, [])).toEqual([]);
  });
});
