import { describe, expect, it } from 'vitest';
import { makeTrack } from '../test/fixtures';
import type { CodaPlaylist } from '../types/music';
import { tidalAlbumTarget, tidalPlayAllTarget, tidalPlaylistTarget, tidalTrackTarget } from './openInTidal';

const tidal = (id: string, extra = {}) =>
  makeTrack(id, { sources: ['tidal'], activeSource: 'tidal', sourceIds: { tidal: `t-${id}` }, tidalAlbumId: 'alb', ...extra });
const local = (id: string) => makeTrack(id, { sources: ['local'], activeSource: 'local' });
const playlist = (source: 'tidal' | 'spotify'): CodaPlaylist => ({
  id: 'p',
  name: 'P',
  trackIds: [],
  createdAt: '',
  origin: { source, externalId: 'uuid-1', lastSyncedAt: '' },
});

describe('Ziele in Tidal', () => {
  it('Titel, Album und gespiegelte Playlist', () => {
    expect(tidalTrackTarget(tidal('1'))).toEqual({ kind: 'track', id: 't-1' });
    expect(tidalTrackTarget(local('1'))).toBeNull();
    expect(tidalAlbumTarget([local('1'), tidal('2')])).toEqual({ kind: 'album', id: 'alb' });
    expect(tidalPlaylistTarget(playlist('tidal'))).toEqual({ kind: 'playlist', id: 'uuid-1' });
    expect(tidalPlaylistTarget(playlist('spotify'))).toBeNull();
  });

  it('„Abspielen“ geht nur dann als Ganzes an Tidal, wenn jeder Titel dort läuft', () => {
    expect(tidalPlayAllTarget([tidal('1'), tidal('2')])).toEqual({ kind: 'album', id: 'alb' });
    expect(tidalPlayAllTarget([tidal('1'), tidal('2')], playlist('tidal'))).toEqual({ kind: 'playlist', id: 'uuid-1' });
    expect(tidalPlayAllTarget([tidal('1'), local('2')])).toBeNull();
    expect(tidalPlayAllTarget([])).toBeNull();
  });
});
