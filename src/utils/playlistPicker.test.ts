import { describe, expect, it } from 'vitest';
import type { CodaPlaylist } from '../types/music';
import { groupPlaylistsForPicker } from './playlistPicker';

const pl = (id: string, name: string, origin?: CodaPlaylist['origin']): CodaPlaylist =>
  ({ id, name, trackIds: [], createdAt: '2026-01-01T00:00:00.000Z', ...(origin ? { origin } : {}) }) as CodaPlaylist;
const sp = (source: 'spotify' | 'apple') => ({ source, externalId: 'x', lastSyncedAt: '2026-01-01T00:00:00.000Z' });

describe('groupPlaylistsForPicker', () => {
  const playlists = [
    pl('s2', 'Zeta', sp('spotify')),
    pl('own2', 'Mix 10'),
    pl('fav', 'Lieblingslieder'),
    pl('own1', 'Mix 2'),
    pl('s1', 'Alpha', sp('spotify')),
    pl('a1', 'Apple Liste', sp('apple')),
  ];

  it('eigene Playlists zuerst (Lieblingslieder oben, dann alphabetisch mit Zahlen), dann je Quelle', () => {
    const groups = groupPlaylistsForPicker(playlists, 'fav', '');
    expect(groups.map((g) => g.key)).toEqual(['own', 'source:spotify', 'source:apple']);
    expect(groups[0].playlists.map((p) => p.id)).toEqual(['fav', 'own1', 'own2']);
    expect(groups[1].playlists.map((p) => p.id)).toEqual(['s1', 's2']);
  });

  it('die Suche filtert über alle Gruppen und lässt leere Gruppen weg', () => {
    const groups = groupPlaylistsForPicker(playlists, null, 'mix');
    expect(groups).toEqual([{ key: 'own', playlists: [playlists[3], playlists[1]] }]);
  });
});
