import { beforeEach, describe, expect, it } from 'vitest';
import { albumKey } from '../utils/albums';
import { makeTrack, resetStore } from '../test/fixtures';
import { applyFilterForAlbum, applyFilterForArtist, applyFilterForPlaylist } from './openTargetFilter';
import { useCodaStore } from './useCodaStore';

const filter = () => useCodaStore.getState().sourceFilter;

const tracks = [
  makeTrack('l1', { artist: 'Lokal Band', album: 'Lokales Album', sources: ['local'], activeSource: 'local' }),
  makeTrack('s1', { artist: 'Pop Star', album: 'Spotify Album', sources: ['spotify'], activeSource: 'spotify' }),
  makeTrack('s2', { artist: 'Pop Star', album: 'Spotify Album', sources: ['spotify'], activeSource: 'spotify' }),
  makeTrack('m1', { artist: 'Mix Band', album: 'Mix Album', sources: ['local', 'spotify'], activeSource: 'local' }),
];

beforeEach(() => {
  resetStore(tracks);
  useCodaStore.setState({
    playlists: [
      { id: 'pl-spotify', name: 'Spotify only', trackIds: ['s1', 's2'] },
      { id: 'pl-mixed', name: 'Mixed', trackIds: ['l1', 's1'] },
      { id: 'pl-empty', name: 'Leer', trackIds: [] },
    ] as never,
  });
});

describe('applyFilterForPlaylist', () => {
  it('Filter Lokal, Ziel Spotify-Playlist -> Filter wird "Alle"', () => {
    useCodaStore.setState({ sourceFilter: 'local' });
    expect(applyFilterForPlaylist('pl-spotify')).toBe('all');
    expect(filter()).toBe('all');
  });

  it('Filter Spotify, gemischte Playlist -> Filter bleibt', () => {
    useCodaStore.setState({ sourceFilter: 'spotify' });
    expect(applyFilterForPlaylist('pl-mixed')).toBe('spotify');
    expect(filter()).toBe('spotify');
  });

  it('eine leere Playlist setzt einen aktiven Filter zurück', () => {
    useCodaStore.setState({ sourceFilter: 'local' });
    applyFilterForPlaylist('pl-empty');
    expect(filter()).toBe('all');
  });

  it('"Alle" bleibt "Alle"', () => {
    applyFilterForPlaylist('pl-spotify');
    expect(filter()).toBe('all');
  });
});

describe('applyFilterForAlbum / applyFilterForArtist', () => {
  it('Filter Spotify, rein lokales Album -> "Alle"', () => {
    useCodaStore.setState({ sourceFilter: 'spotify' });
    applyFilterForAlbum(albumKey(tracks[0]));
    expect(filter()).toBe('all');
  });

  it('Filter Spotify bleibt bei einem Album mit Spotify-Titeln', () => {
    useCodaStore.setState({ sourceFilter: 'spotify' });
    applyFilterForAlbum(albumKey(tracks[1]));
    expect(filter()).toBe('spotify');
  });

  it('Filter Spotify bleibt, wenn der Künstler Spotify-Titel hat', () => {
    useCodaStore.setState({ sourceFilter: 'spotify' });
    applyFilterForArtist('pop star');
    expect(filter()).toBe('spotify');
  });

  it('Filter Lokal wird "Alle", wenn der Künstler nur Spotify-Titel hat', () => {
    useCodaStore.setState({ sourceFilter: 'local' });
    applyFilterForArtist('pop star');
    expect(filter()).toBe('all');
  });
});
