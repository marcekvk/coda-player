import { afterEach, describe, expect, it } from 'vitest';
import { setActiveLocale } from '../i18n';
import type { CodaPlaylist } from '../types/music';
import { favoritesFirst, homePlaylists, isFavoritesPlaylist, playlistDisplayName } from './playlistFavorites';

const pl = (id: string, name = id): CodaPlaylist => ({ id, name, trackIds: [], createdAt: '2026-01-01T00:00:00.000Z' });
const ids = (list: readonly CodaPlaylist[]) => list.map((p) => p.id);

afterEach(() => setActiveLocale('de'));

describe('favoritesFirst', () => {
  it('stellt die Lieblingslieder-Playlist nach vorn; die übrigen behalten ihre Reihenfolge', () => {
    const list = [pl('a'), pl('b'), pl('fav'), pl('c')];
    expect(ids(favoritesFirst(list, 'fav'))).toEqual(['fav', 'a', 'b', 'c']);
  });

  it('ohne Favoriten-ID, unbekannte ID oder schon vorn: unverändert (gleiche Referenz)', () => {
    const list = [pl('fav'), pl('a')];
    expect(favoritesFirst(list, 'fav')).toBe(list);
    expect(favoritesFirst(list, null)).toBe(list);
    expect(favoritesFirst(list, 'nope')).toBe(list);
  });

  it('verändert das Eingabe-Array nicht', () => {
    const list = [pl('a'), pl('fav')];
    favoritesFirst(list, 'fav');
    expect(ids(list)).toEqual(['a', 'fav']);
  });
});

describe('homePlaylists', () => {
  const list = Array.from({ length: 30 }, (_, i) => pl(`p${i}`)).concat(pl('fav'));

  it('ohne Seed: die ersten N, Favoriten vorn (auch wenn sie in der Liste hinten stehen)', () => {
    const shown = homePlaylists(list, 'fav', 12, null);
    expect(shown).toHaveLength(12);
    expect(shown[0]?.id).toBe('fav');
    expect(ids(shown).slice(1)).toEqual(ids(list).slice(0, 11));
  });

  it('mit Seed: Favoriten immer vorn und dabei, höchstens N Einträge, keine Doppelten', () => {
    for (const seed of [1, 2, 3, 99]) {
      const shown = homePlaylists(list, 'fav', 12, seed);
      expect(shown).toHaveLength(12);
      expect(shown[0]?.id).toBe('fav');
      expect(new Set(ids(shown)).size).toBe(12);
    }
  });

  it('ohne Favoriten-Playlist wie bisher', () => {
    expect(ids(homePlaylists(list.slice(0, 5), null, 3, null))).toEqual(['p0', 'p1', 'p2']);
    expect(homePlaylists(list, null, 4, 7)).toHaveLength(4);
  });
});

describe('Anzeigename', () => {
  it('isFavoritesPlaylist', () => {
    expect(isFavoritesPlaylist(pl('fav'), 'fav')).toBe(true);
    expect(isFavoritesPlaylist(pl('a'), 'fav')).toBe(false);
    expect(isFavoritesPlaylist(pl('a'), null)).toBe(false);
  });

  it('die Lieblingslieder tragen den Namen der aktiven Sprache, solange der Standardname gilt', () => {
    const favorite = pl('fav', 'Lieblingslieder');
    expect(playlistDisplayName(favorite, 'fav')).toBe('Lieblingslieder');
    setActiveLocale('en');
    expect(playlistDisplayName(favorite, 'fav')).toBe('Favorite songs');
    expect(playlistDisplayName(pl('fav', 'Favorite songs'), 'fav')).toBe('Favorite songs');
    setActiveLocale('de');
    expect(playlistDisplayName(pl('fav', 'Favorite songs'), 'fav')).toBe('Lieblingslieder');
  });

  it('ein eigener Name und andere Playlists bleiben unverändert', () => {
    setActiveLocale('en');
    expect(playlistDisplayName(pl('fav', 'Meine Herzen'), 'fav')).toBe('Meine Herzen');
    expect(playlistDisplayName(pl('a', 'Lieblingslieder'), 'fav')).toBe('Lieblingslieder');
  });
});
