import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { useCodaStore } from './store/useCodaStore';
import { makeTrack, resetStore } from './test/fixtures';

vi.mock('./enrich/artistEnrichment', () => ({
  enrichArtist: vi.fn().mockResolvedValue({ status: 'missing', fromCache: false }),
}));

const state = () => useCodaStore.getState();
const nav = () => within(screen.getByRole('navigation'));
const goTo = (name: string | RegExp) => fireEvent.click(nav().getByRole('button', { name }));
const chips = () => within(screen.getByRole('group', { name: 'Quelle filtern' }));
const scrollTo = (y: number) => {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true, writable: true });
  act(() => {
    window.dispatchEvent(new Event('scroll'));
  });
};

const tracks = [
  makeTrack('l1', { title: 'Lokaler Song', artist: 'Lokal Band', album: 'Lokales Album', sources: ['local'], activeSource: 'local' }),
  makeTrack('s1', { title: 'Spotify Song', artist: 'Pop Star', album: 'Spotify Album', sources: ['spotify'], activeSource: 'spotify' }),
  makeTrack('s2', { title: 'Spotify Song 2', artist: 'Pop Star', album: 'Spotify Album', sources: ['spotify'], activeSource: 'spotify' }),
];

beforeEach(() => {
  resetStore(tracks);
  useCodaStore.setState({
    playlists: [
      { id: 'pl-sp', name: 'Spotify Mix', trackIds: ['s1', 's2'], origin: 'spotify' },
      { id: 'pl-mixed', name: 'Gemischt', trackIds: ['l1', 's1'] },
    ] as never,
  });
  document.body.innerHTML = '';
  scrollTo(0);
});

describe('Quellenfilter beim Öffnen eines Ziels', () => {
  it('Filter Lokal, Spotify-Playlist öffnen -> Filter wird "Alle", Titel sichtbar', () => {
    render(<App />);
    goTo('Playlists');
    act(() => state().setSourceFilter('local'));
    fireEvent.click(screen.getAllByRole('button', { name: /Spotify Mix/ })[0]);
    expect(state().sourceFilter).toBe('all');
    expect(within(screen.getByRole('dialog', { name: 'Spotify Mix' })).getByText('Spotify Song')).toBeTruthy();
    expect(screen.queryByTestId('source-filter-empty')).toBeNull();
  });

  it('Filter Spotify, gemischte Playlist öffnen -> Filter bleibt; die Detailansicht zeigt wie beim Album alle Titel der Playlist', () => {
    render(<App />);
    goTo('Playlists');
    act(() => state().setSourceFilter('spotify'));
    fireEvent.click(screen.getAllByRole('button', { name: /Gemischt/ })[0]);
    expect(state().sourceFilter).toBe('spotify');
    const dialog = screen.getByRole('dialog', { name: 'Gemischt' });
    expect(within(dialog).getByText('Lokaler Song')).toBeTruthy();
    expect(within(dialog).getByText('Spotify Song')).toBeTruthy();
    expect(screen.queryByTestId('source-filter-notice')).toBeNull();
  });

  it('ein Filter, der später auf eine Quelle ohne Titel wechselt, leert die Playlist-Detailansicht nicht', () => {
    render(<App />);
    goTo('Playlists');
    fireEvent.click(screen.getAllByRole('button', { name: /Spotify Mix/ })[0]);
    act(() => state().setSourceFilter('local'));
    const dialog = screen.getByRole('dialog', { name: 'Spotify Mix' });
    expect(within(dialog).getByText('Spotify Song')).toBeTruthy();
    expect(screen.queryByTestId('source-filter-empty')).toBeNull();
  });

  it('die Playlist-Übersicht öffnet über denselben Filtercheck', () => {
    render(<App />);
    goTo('Playlists');
    act(() => state().setSourceFilter('local'));
    fireEvent.click(screen.getAllByRole('button', { name: /Spotify Mix/ })[0]);
    expect(state().sourceFilter).toBe('all');
  });

  it('Künstlerseite: stellt sich der Filter später auf eine Quelle ohne Titel, erscheint "Filter zurücksetzen"', () => {
    render(<App />);
    goTo('Künstler');
    fireEvent.click(screen.getAllByRole('button', { name: /Pop Star/ })[0]);
    act(() => state().setSourceFilter('local'));
    expect(screen.getByTestId('source-filter-empty')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    expect(state().sourceFilter).toBe('all');
    expect(screen.getByText('Spotify Song')).toBeTruthy();
  });

  it('Quellen-Chips bleiben nach dem Zurücksetzen unverändert (Alle, Lokal, Spotify)', () => {
    render(<App />);
    goTo('Kollektion');
    const names = () => chips().getAllByRole('button').map((b) => b.textContent);
    expect(names()).toEqual(['Alle', 'Lokal', 'Spotify']);
    act(() => state().setSourceFilter('local'));
    goTo('Home');
    fireEvent.click(screen.getByRole('button', { name: /Spotify Mix/ }));
    goTo('Kollektion');
    expect(names()).toEqual(['Alle', 'Lokal', 'Spotify']);
  });
});

describe('Kopfzeile: "Nach oben" statt klebendem Ansichtskopf', () => {
  it('der Knopf erscheint erst nach dem Scrollen, sitzt in der Kopfzeile und scrollt nach oben', () => {
    const spy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    render(<App />);
    goTo('Kollektion');
    expect(screen.queryByRole('button', { name: 'Nach oben' })).toBeNull();
    scrollTo(800);
    const button = screen.getByRole('button', { name: 'Nach oben' });
    expect(screen.getByTestId('app-header').contains(button)).toBe(true);
    fireEvent.click(button);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    spy.mockRestore();
  });

  it('es gibt keinen klebenden Ansichtstitel mehr (weder in der Ansicht noch in einer geöffneten Playlist)', () => {
    render(<App />);
    goTo('Playlists');
    fireEvent.click(screen.getAllByRole('button', { name: /Gemischt/ })[0]);
    scrollTo(500);
    expect(screen.queryByTestId('sticky-view-header')).toBeNull();
    expect(screen.getByRole('button', { name: 'Nach oben' })).toBeTruthy();
  });
});
