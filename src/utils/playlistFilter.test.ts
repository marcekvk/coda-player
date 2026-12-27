import { describe, expect, it } from 'vitest';
import type { CodaPlaylist, CodaSource } from '../types/music';
import {
  filterPlaylists,
  localTrackIdSet,
  matchesPlaylistFilter,
  parsePlaylistFilter,
  playlistFilterOptions,
  searchPlaylists,
} from './playlistFilter';

const base = { trackIds: [], createdAt: '2026-01-01T00:00:00.000Z' };
const own: CodaPlaylist = { ...base, id: 'pl_own', name: 'Eigene Mischung', trackIds: ['trk_loc'] };
const spotify: CodaPlaylist = {
  ...base,
  id: 'pl_sp',
  name: 'Spotify Mix',
  trackIds: ['trk_sp'],
  origin: { source: 'spotify', externalId: 'sp1', lastSyncedAt: '2026-01-02T00:00:00.000Z' },
};
const mixed: CodaPlaylist = {
  ...base,
  id: 'pl_mixed',
  name: 'Café Sommer',
  description: 'Gemischt',
  trackIds: ['trk_sp', 'trk_loc'],
  origin: { source: 'spotify', externalId: 'sp2', lastSyncedAt: '2026-01-02T00:00:00.000Z' },
};

const tracks: { id: string; sources: CodaSource[] }[] = [
  { id: 'trk_loc', sources: ['local'] },
  { id: 'trk_sp', sources: ['spotify'] },
];
const localIds = localTrackIdSet(tracks);

describe('parsePlaylistFilter', () => {
  it('akzeptiert bekannte Filter und fällt sonst auf "all" zurück', () => {
    expect(parsePlaylistFilter('local')).toBe('local');
    expect(parsePlaylistFilter('spotify')).toBe('spotify');
    expect(parsePlaylistFilter('tidal')).toBe('tidal');
    expect(parsePlaylistFilter(null)).toBe('all');
  });
});

describe('localTrackIdSet', () => {
  it('sammelt nur Titel mit lokaler Quelle', () => {
    expect([...localIds]).toEqual(['trk_loc']);
  });
});

describe('matchesPlaylistFilter / filterPlaylists', () => {
  const playlists = [own, spotify, mixed];

  it('zeigt bei "all" alles', () => {
    expect(filterPlaylists(playlists, 'all', localIds)).toHaveLength(3);
  });

  it('trennt "own" (ohne Herkunft) von gespiegelten Playlists', () => {
    expect(filterPlaylists(playlists, 'own', localIds)).toEqual([own]);
    expect(matchesPlaylistFilter(spotify, 'own', localIds)).toBe(false);
  });

  it('"local" umfasst jede Playlist mit mindestens einem lokalen Titel, auch gespiegelte', () => {
    expect(filterPlaylists(playlists, 'local', localIds)).toEqual([own, mixed]);
    expect(matchesPlaylistFilter(spotify, 'local', localIds)).toBe(false);
  });

  it('filtert gespiegelte Playlists nach Quelle', () => {
    expect(filterPlaylists(playlists, 'spotify', localIds)).toEqual([spotify, mixed]);
    expect(filterPlaylists(playlists, 'apple', localIds)).toEqual([]);
  });
});

describe('searchPlaylists', () => {
  const playlists = [own, spotify, mixed];

  it('leere Suche liefert alles', () => {
    expect(searchPlaylists(playlists, '  ')).toHaveLength(3);
  });

  it('sucht im Namen ohne Groß-/Kleinschreibung und Akzente', () => {
    expect(searchPlaylists(playlists, 'cafe')).toEqual([mixed]);
    expect(searchPlaylists(playlists, 'MIX')).toEqual([spotify]);
  });

  it('sucht auch in der Beschreibung', () => {
    expect(searchPlaylists(playlists, 'gemischt')).toEqual([mixed]);
  });
});

describe('playlistFilterOptions', () => {
  it('zeigt "Alle" immer, übrige nur bei Treffern', () => {
    expect(playlistFilterOptions([own], localIds)).toEqual([
      { filter: 'all', label: 'Alle', count: 1 },
      { filter: 'own', label: 'Eigene', count: 1 },
      { filter: 'local', label: 'Lokal', count: 1 },
    ]);
  });

  it('zählt je Filter', () => {
    expect(playlistFilterOptions([own, spotify, mixed], localIds)).toEqual([
      { filter: 'all', label: 'Alle', count: 3 },
      { filter: 'own', label: 'Eigene', count: 1 },
      { filter: 'local', label: 'Lokal', count: 2 },
      { filter: 'spotify', label: 'Spotify', count: 2 },
    ]);
  });
});
