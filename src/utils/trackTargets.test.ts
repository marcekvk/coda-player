import { describe, expect, it } from 'vitest';
import { makeTrack } from '../test/fixtures';
import { NO_ALBUM_KEY, albumKey, findAlbum } from './albums';
import { UNKNOWN_ARTIST_KEY, artistKey, groupTracksByArtist } from './artists';
import { trackNavigationTargets } from './trackTargets';

const t = (overrides: Parameters<typeof makeTrack>[1] = {}) => makeTrack('x', { artist: 'Lena Marrow', album: 'Nachtfahrt', ...overrides });

describe('trackNavigationTargets', () => {
  it('liefert Album- und Künstlerschlüssel genau wie die Album- und Künstlerliste', () => {
    const track = t();
    const targets = trackNavigationTargets(track);
    expect(targets).toEqual({ albumKey: albumKey(track), artistKey: artistKey(track) });
    // Die Schlüssel treffen die Gruppen, in denen der Titel tatsächlich liegt.
    expect(findAlbum([track], targets.albumKey as string)?.tracks).toEqual([track]);
    expect(groupTracksByArtist([track]).map((g) => g.key)).toEqual([targets.artistKey]);
  });

  it('der Albumschlüssel folgt dem Album-Künstler, der Künstlerschlüssel dem Titel-Künstler', () => {
    const track = t({ artist: 'Gast', albumArtist: 'Lena Marrow' });
    expect(trackNavigationTargets(track).albumKey).toBe(albumKey({ album: 'Nachtfahrt', albumArtist: 'Lena Marrow', artist: 'x' }));
    expect(trackNavigationTargets(track).artistKey).toBe('gast');
  });

  it('Schreibweisen (Groß-/Kleinschreibung, Akzente, Leerraum) führen zum selben Ziel', () => {
    expect(trackNavigationTargets(t({ artist: '  LENA   marrow ' })).artistKey).toBe(
      trackNavigationTargets(t({ artist: 'Léna Marrow' })).artistKey,
    );
  });

  it('ohne Album: kein Albumziel ("Ohne Album" ist keine Albumkarte), der Künstler bleibt', () => {
    expect(trackNavigationTargets(t({ album: '' }))).toEqual({ albumKey: null, artistKey: 'lena marrow' });
    expect(trackNavigationTargets(t({ album: '   ' })).albumKey).toBeNull();
    expect(albumKey(t({ album: '' }))).toBe(NO_ALBUM_KEY);
  });

  it('ohne Künstler: kein Künstlerziel (Sammelgruppe "Unbekannter Künstler"), das Album bleibt', () => {
    const targets = trackNavigationTargets(t({ artist: '' }));
    expect(targets.artistKey).toBeNull();
    expect(targets.albumKey).not.toBeNull();
    expect(artistKey(t({ artist: '' }))).toBe(UNKNOWN_ARTIST_KEY);
  });

  it('ohne Album und Künstler gibt es gar kein Ziel', () => {
    expect(trackNavigationTargets(t({ album: '', artist: '' }))).toEqual({ albumKey: null, artistKey: null });
  });

  it('hideAlbum blendet das Albumziel aus (in der Albumansicht selbst), der Künstler bleibt', () => {
    expect(trackNavigationTargets(t(), { hideAlbum: true })).toEqual({ albumKey: null, artistKey: 'lena marrow' });
  });
});
