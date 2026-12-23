import { beforeEach, describe, expect, it } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import { applyMetadataPatch, missingAlbumFields, useCodaStore } from './useCodaStore';

const state = () => useCodaStore.getState();

describe('applyMetadataPatch', () => {
  it('liefert null ohne Änderung und trimmt Texte', () => {
    const track = makeTrack('a', { title: 'Lied' });
    expect(applyMetadataPatch(track, { title: ' Lied ' })).toBeNull();
    expect(applyMetadataPatch(track, {})).toBeNull();
    expect(applyMetadataPatch(track, { title: ' Neu ' })?.title).toBe('Neu');
  });

  it('entfernt optionale Felder per null', () => {
    const track = makeTrack('a', { albumArtist: 'AA', year: 2020 });
    const next = applyMetadataPatch(track, { albumArtist: null, year: null, trackNumber: null });
    expect(next).not.toBeNull();
    expect(next).not.toHaveProperty('albumArtist');
    expect(next).not.toHaveProperty('year');
    expect(applyMetadataPatch(makeTrack('b'), { year: null })).toBeNull();
  });

  it('vermerkt nur wirklich geänderte Felder als bearbeitet, nur bei Nutzeränderung', () => {
    const track = makeTrack('a', { title: 'Lied', artist: 'Ich' });
    const edited = applyMetadataPatch(track, { title: 'Lied', artist: 'Du', year: 2000 }, { userEdit: true });
    expect(edited?.editedFields).toEqual(['artist', 'year']);
    const again = applyMetadataPatch(edited!, { album: 'X' }, { userEdit: true });
    expect(again?.editedFields).toEqual(['artist', 'album', 'year']);
    expect(applyMetadataPatch(track, { artist: 'Du' })?.editedFields).toBeUndefined();
  });

  it('vermerkt ISRC und Dauer nicht als bearbeitet', () => {
    const next = applyMetadataPatch(makeTrack('a'), { isrc: 'de-abc-24-00001', durationSec: 9 }, { userEdit: true });
    expect(next?.isrc).toBe('DEABC2400001');
    expect(next?.editedFields).toBeUndefined();
  });
});

describe('updateTracksMetadata', () => {
  beforeEach(() => resetStore([makeTrack('a'), makeTrack('b', { album: 'Gleich' }), makeTrack('c')]));

  it('ändert mehrere Titel in einem set()-Aufruf und zählt geänderte Titel', () => {
    let notifications = 0;
    const unsubscribe = useCodaStore.subscribe(() => (notifications += 1));
    const changed = state().updateTracksMetadata(['a', 'b', 'c'], { album: 'Gleich' }, { userEdit: true });
    unsubscribe();
    expect(changed).toBe(2);
    expect(notifications).toBe(1);
    expect(state().tracks.map((t) => t.album)).toEqual(['Gleich', 'Gleich', 'Gleich']);
    expect(state().tracks[0].editedFields).toEqual(['album']);
    expect(state().tracks[1].editedFields).toBeUndefined();
  });

  it('lässt nicht genannte Titel und Felder unverändert und löst bei keiner Änderung nichts aus', () => {
    const before = state().tracks;
    expect(state().updateTracksMetadata(['a'], { artist: 'Neu' })).toBe(1);
    expect(state().tracks[1]).toBe(before[1]);
    expect(state().tracks[0].album).toBe('Album a');
    const after = state().tracks;
    expect(state().updateTracksMetadata(['a', 'zzz'], { artist: 'Neu' })).toBe(0);
    expect(state().tracks).toBe(after);
  });

  it('aktualisiert den laufenden Titel mit', () => {
    state().play(state().tracks[0]);
    state().updateTracksMetadata(['a'], { title: 'Umbenannt' });
    expect(state().currentTrack?.title).toBe('Umbenannt');
  });

  it('updateTrackMetadata erhält Nutzeränderungen über userEdit', () => {
    expect(state().updateTrackMetadata('a', { year: 1990 }, { userEdit: true })).toBe(true);
    expect(state().tracks[0].editedFields).toEqual(['year']);
  });
});

describe('Quellen überschreiben bearbeitete Felder nicht', () => {
  it('missingAlbumFields füllt ein vom Nutzer geleertes Album und Jahr nicht wieder auf', () => {
    const existing = makeTrack('a', { album: '', editedFields: ['album', 'year'], sources: ['spotify'], activeSource: 'spotify' });
    expect(missingAlbumFields(existing, { album: 'Spotify-Album', year: 2020 })).toEqual({});
    const plain = { ...existing, editedFields: undefined };
    expect(missingAlbumFields(plain, { album: 'Spotify-Album', year: 2020 })).toEqual({ album: 'Spotify-Album', year: 2020 });
  });

  it('addTrackToCoda (Sync) lässt Titel, Künstler und bearbeitetes Cover eines bekannten Titels unberührt', () => {
    resetStore([
      makeTrack('a', {
        isrc: 'DEABC2400001',
        title: 'Mein Titel',
        artist: 'Mein Künstler',
        album: '',
        coverUrl: '',
        editedFields: ['title', 'artist', 'album', 'coverUrl'],
        sources: ['spotify'],
        activeSource: 'spotify',
        sourceIds: { spotify: 'sp1' },
      }),
    ]);
    const result = state().addTrackToCoda({
      isrc: 'DEABC2400001',
      title: 'Spotify-Titel',
      artist: 'Spotify-Künstler',
      album: 'Spotify-Album',
      year: 2020,
      durationSec: 100,
      coverUrl: 'https://example.test/c.jpg',
      source: 'spotify',
      sourceId: 'sp1',
    });
    expect(result.status).toBe('merged');
    expect(state().tracks[0]).toMatchObject({ title: 'Mein Titel', artist: 'Mein Künstler', album: '', coverUrl: '' });
  });
});

describe('Playlist-Sammelaktionen', () => {
  let playlistId: string;
  beforeEach(() => {
    resetStore(['a', 'b', 'c', 'd'].map((id) => makeTrack(id)));
    playlistId = state().createPlaylist('Mix');
  });
  const ids = () => state().playlists[0].trackIds;

  it('addTracksToPlaylist hängt neue Titel an, ohne Dubletten und unbekannte IDs, in einem Schritt', () => {
    state().addTrackToPlaylist(playlistId, 'b');
    let notifications = 0;
    const unsubscribe = useCodaStore.subscribe(() => (notifications += 1));
    expect(state().addTracksToPlaylist(playlistId, ['a', 'b', 'c', 'a', 'unbekannt'])).toBe(2);
    unsubscribe();
    expect(notifications).toBe(1);
    expect(ids()).toEqual(['b', 'a', 'c']);
    expect(state().addTracksToPlaylist(playlistId, ['a'])).toBe(0);
    expect(state().addTracksToPlaylist('gibts-nicht', ['a'])).toBe(0);
  });

  it('removeTracksFromPlaylist entfernt mehrere Titel', () => {
    state().addTracksToPlaylist(playlistId, ['a', 'b', 'c', 'd']);
    state().removeTracksFromPlaylist(playlistId, ['b', 'd', 'unbekannt']);
    expect(ids()).toEqual(['a', 'c']);
  });

  it('moveTrackInPlaylist setzt den Titel an den Zielindex', () => {
    state().addTracksToPlaylist(playlistId, ['a', 'b', 'c', 'd']);
    state().moveTrackInPlaylist(playlistId, 'a', 2);
    expect(ids()).toEqual(['b', 'c', 'a', 'd']);
    state().moveTrackInPlaylist(playlistId, 'd', 0);
    expect(ids()).toEqual(['d', 'b', 'c', 'a']);
    state().moveTrackInPlaylist(playlistId, 'zzz', 0);
    expect(ids()).toEqual(['d', 'b', 'c', 'a']);
  });

  it('moveTracksInPlaylist verschiebt mehrere Titel an die Einfügemarke, andere Playlists bleiben', () => {
    const other = state().createPlaylist('Andere');
    state().addTracksToPlaylist(playlistId, ['a', 'b', 'c', 'd']);
    state().addTracksToPlaylist(other, ['a', 'b']);
    state().moveTracksInPlaylist(playlistId, ['d', 'b'], 0);
    expect(ids()).toEqual(['b', 'd', 'a', 'c']);
    expect(state().playlists[1].trackIds).toEqual(['a', 'b']);
  });
});
