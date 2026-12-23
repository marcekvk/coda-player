import { beforeEach, describe, expect, it } from 'vitest';
import { parseProfile } from '../profile/profile';
import { useCodaStore } from './useCodaStore';
import { resetStore } from '../test/fixtures';

beforeEach(() => resetStore([]));

describe('Regal und Künstlerangaben im Store', () => {
  it('legt Alben ohne Duplikate ins Regal und nimmt sie wieder heraus', () => {
    const { addToShelf, removeFromShelf } = useCodaStore.getState();
    addToShelf('a');
    addToShelf('a');
    addToShelf('b');
    expect(useCodaStore.getState().shelfAlbumKeys).toEqual(['a', 'b']);
    removeFromShelf('a');
    expect(useCodaStore.getState().shelfAlbumKeys).toEqual(['b']);
  });

  it('speichert eigene Künstlerangaben und entfernt sie mit null', () => {
    const { setArtistEdit } = useCodaStore.getState();
    setArtistEdit('band', { bio: 'Mein Text' });
    expect(useCodaStore.getState().artistEdits).toEqual({ band: { bio: 'Mein Text' } });
    setArtistEdit('band', null);
    expect(useCodaStore.getState().artistEdits).toEqual({});
  });
});

describe('Künstlerinfos und Künstler-Ansicht im Profil', () => {
  it('Standard: Infos an, Spotify an, Quelle Wikipedia, Kacheln; nur Abweichungen werden gespeichert', () => {
    expect(parseProfile(null)).toEqual({ displayName: '' });
    const stored = parseProfile(
      JSON.stringify({ displayName: '', artistInfo: false, artistInfoSpotify: false, artistInfoSource: 'wikidata', artistLayout: 'list' }),
    );
    expect(stored).toEqual({
      displayName: '',
      artistInfo: false,
      artistInfoSpotify: false,
      artistInfoSource: 'wikidata',
      artistLayout: 'list',
    });
  });

  it('der frühere Schalter "Wikipedia aus" (artistInfoWikipedia: false) wird zur Standardquelle "keine"', () => {
    expect(parseProfile(JSON.stringify({ displayName: '', artistInfoWikipedia: false }))).toEqual({
      displayName: '',
      artistInfoSource: 'none',
    });
    // eine ausdrückliche Wahl hat Vorrang vor dem alten Schalter
    expect(parseProfile(JSON.stringify({ displayName: '', artistInfoWikipedia: false, artistInfoSource: 'musicbrainz' }))).toEqual({
      displayName: '',
      artistInfoSource: 'musicbrainz',
    });
    // "Wikipedia an" war der Standard und bleibt es
    expect(parseProfile(JSON.stringify({ displayName: '', artistInfoWikipedia: true }))).toEqual({ displayName: '' });
  });

  it('unbekannte Werte fallen auf den Standard zurück', () => {
    expect(parseProfile(JSON.stringify({ artistLayout: 'wild', artistInfo: 'nein' }))).toEqual({ displayName: '' });
  });
});
