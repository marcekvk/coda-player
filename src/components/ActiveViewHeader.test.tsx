import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { ActiveViewHeader } from './ActiveViewHeader';

const scrollDown = () => {
  Object.defineProperty(window, 'scrollY', { value: 1000, configurable: true, writable: true });
  act(() => {
    window.dispatchEvent(new Event('scroll'));
  });
};

beforeEach(() => {
  resetStore([makeTrack('1', { artist: 'Adele', album: '25' })]);
  useCodaStore.setState({
    playlists: [{ id: 'pl1', name: 'Sommer', trackIds: ['1'] }] as never,
    folders: [{ id: 'f1', name: 'Urlaub' }] as never,
  });
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true, writable: true });
});

const base = { selectedPlaylistId: null, openFolderId: null, selectedArtistKey: null } as const;

describe('ActiveViewHeader (Titel je Ansicht)', () => {
  it.each([
    ['library', 'Kollektion'],
    ['queue', 'Warteschlange'],
    ['discover', 'Home'],
    ['artists', 'Künstler'],
    ['playlists', 'Playlists'],
  ] as const)('zeigt in %s den Titel "%s"', (view, title) => {
    render(<ActiveViewHeader view={view} {...base} />);
    scrollDown();
    expect(screen.getByTestId('sticky-view-header').textContent).toContain(title);
  });

  it('zeigt Playlist-Name, Ordnername und Künstlername', () => {
    const { rerender } = render(<ActiveViewHeader view="playlists" {...base} selectedPlaylistId="pl1" />);
    scrollDown();
    expect(screen.getByTestId('sticky-view-header').textContent).toContain('Sommer');
    rerender(<ActiveViewHeader view="playlists" {...base} openFolderId="f1" />);
    expect(screen.getByTestId('sticky-view-header').textContent).toContain('Urlaub');
    rerender(<ActiveViewHeader view="artists" {...base} selectedArtistKey="adele" />);
    expect(screen.getByTestId('sticky-view-header').textContent).toContain('Adele');
  });
});
