import { describe, expect, it } from 'vitest';
import { viewTitle } from './viewTitle';
import type { ViewTitleLabels } from './viewTitle';

const labels: ViewTitleLabels = {
  discover: 'Home',
  library: 'Kollektion',
  artists: 'Künstler',
  playlists: 'Playlists',
  records: 'Plattensammlung',
  wishlist: 'Wunschliste',
  queue: 'Warteschlange',
};

describe('viewTitle', () => {
  it('nutzt die Beschriftung der Ansicht', () => {
    expect(viewTitle({ view: 'discover', labels })).toBe('Home');
    expect(viewTitle({ view: 'library', labels })).toBe('Kollektion');
    expect(viewTitle({ view: 'queue', labels })).toBe('Warteschlange');
    expect(viewTitle({ view: 'records', labels })).toBe('Plattensammlung');
    expect(viewTitle({ view: 'artists', labels })).toBe('Künstler');
    expect(viewTitle({ view: 'playlists', labels })).toBe('Playlists');
  });

  it('zeigt den Künstlernamen auf der Künstlerseite', () => {
    expect(viewTitle({ view: 'artists', labels, artistName: 'Adele' })).toBe('Adele');
    expect(viewTitle({ view: 'artists', labels, artistName: '  ' })).toBe('Künstler');
  });

  it('zeigt den Playlist-Namen, sonst den Ordnernamen, sonst "Playlists"', () => {
    expect(viewTitle({ view: 'playlists', labels, playlistName: 'Sommer', folderName: 'Urlaub' })).toBe('Sommer');
    expect(viewTitle({ view: 'playlists', labels, playlistName: null, folderName: 'Urlaub' })).toBe('Urlaub');
    expect(viewTitle({ view: 'playlists', labels, playlistName: null, folderName: null })).toBe('Playlists');
  });

  it('ignoriert Playlist-, Ordner- und Künstlernamen in fremden Ansichten', () => {
    expect(viewTitle({ view: 'library', labels, playlistName: 'Sommer', artistName: 'Adele' })).toBe('Kollektion');
    expect(viewTitle({ view: 'discover', labels, folderName: 'Urlaub' })).toBe('Home');
  });
});
