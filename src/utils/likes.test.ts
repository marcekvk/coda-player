import { describe, expect, it } from 'vitest';
import type { CodaPlaylist } from '../types/music';
import { NO_ALBUM_KEY } from './albums';
import type { AlbumGroup } from './albums';
import {
  favoriteAlbumSet,
  favoriteAlbums,
  favoriteTrackIds,
  findFavoritesPlaylist,
  NO_ALBUM,
  likedSet,
  sanitizeFavoriteAlbumKeys,
  toggleFavoriteAlbumKey,
} from './likes';

const playlist = (id: string, trackIds: string[]): CodaPlaylist => ({
  id,
  name: id,
  trackIds,
  createdAt: '2026-01-01T00:00:00.000Z',
});

describe('findFavoritesPlaylist / favoriteTrackIds', () => {
  const lists = [playlist('a', ['1']), playlist('fav', ['2', '3'])];
  it('findet die Playlist über die ID, nicht über den Namen', () => {
    expect(findFavoritesPlaylist(lists, 'fav')?.id).toBe('fav');
    expect(favoriteTrackIds(lists, 'fav')).toEqual(['2', '3']);
  });
  it('ohne ID oder mit unbekannter ID (gelöscht) gibt es keine', () => {
    expect(findFavoritesPlaylist(lists, null)).toBeNull();
    expect(findFavoritesPlaylist(lists, undefined)).toBeNull();
    expect(findFavoritesPlaylist(lists, 'weg')).toBeNull();
    expect(favoriteTrackIds(lists, 'weg')).toEqual([]);
  });
  it('liefert für "keine" immer dieselbe leere Referenz (stabil für Selektoren)', () => {
    expect(favoriteTrackIds([], null)).toBe(favoriteTrackIds(lists, 'weg'));
  });
});

describe('likedSet', () => {
  it('merkt sich die Menge je Array', () => {
    const ids = ['1', '2'];
    expect(likedSet(ids)).toBe(likedSet(ids));
    expect(likedSet(ids).has('2')).toBe(true);
    expect(likedSet(['1', '2'])).not.toBe(likedSet(ids));
    expect(favoriteAlbumSet(ids)).toBe(likedSet(ids));
  });
});

describe('Lieblingsalben', () => {
  it('der nachgebaute Schlüssel für "Ohne Album" stimmt mit albums.ts überein', () => {
    expect(NO_ALBUM).toBe(NO_ALBUM_KEY);
  });

  it('toggleFavoriteAlbumKey: hängt hinten an, entfernt beim zweiten Mal, ändert das Eingabe-Array nicht', () => {
    const start = ['a'];
    const added = toggleFavoriteAlbumKey(start, 'b');
    expect(added).toEqual({ keys: ['a', 'b'], liked: true });
    expect(start).toEqual(['a']);
    expect(toggleFavoriteAlbumKey(added.keys, 'a')).toEqual({ keys: ['b'], liked: false });
  });

  it('"Ohne Album" und leere Schlüssel lassen sich nicht merken', () => {
    expect(toggleFavoriteAlbumKey(['a'], 'no-album')).toEqual({ keys: ['a'], liked: false });
    expect(toggleFavoriteAlbumKey(['a'], '')).toEqual({ keys: ['a'], liked: false });
  });

  it('sanitizeFavoriteAlbumKeys: nur Zeichenketten, ohne Dubletten, leere Einträge und "Ohne Album"', () => {
    expect(sanitizeFavoriteAlbumKeys(['a', 'a', '', 3, null, 'no-album', 'b'])).toEqual(['a', 'b']);
    expect(sanitizeFavoriteAlbumKeys(undefined)).toEqual([]);
    expect(sanitizeFavoriteAlbumKeys('a')).toEqual([]);
  });

  it('favoriteAlbums: in Reihenfolge der Liste, unbekannte Schlüssel werden übersprungen', () => {
    const group = (key: string): AlbumGroup => ({ key, title: key, artist: 'x', coverUrl: '', tracks: [], isNoAlbum: false });
    const albums = [group('a'), group('b'), group('c')];
    expect(favoriteAlbums(albums, ['c', 'weg', 'a']).map((album) => album.key)).toEqual(['c', 'a']);
    expect(favoriteAlbums(albums, [])).toEqual([]);
  });
});
