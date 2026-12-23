import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { albumKey } from '../utils/albums';

const state = () => useCodaStore.getState();
const a1 = makeTrack('a1', { title: 'Lied A', artist: 'Lena', album: 'Nachtfahrt', albumArtist: 'Lena' });
const b1 = makeTrack('b1', { title: 'Lied B', artist: 'Tom', album: 'Morgenrot', albumArtist: 'Tom' });
const c1 = makeTrack('c1', { title: 'Lied C', artist: 'Eva', album: 'Mittag', albumArtist: 'Eva' });
const KEY_A = albumKey(a1);
const KEY_B = albumKey(b1);

const goTo = (name: string) => fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name }));
const albumCards = () => screen.getAllByRole('listitem').filter((li) => li.hasAttribute('data-album-card'));
const toolbarFilters = () => screen.getByTestId('page-toolbar-filters');

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore([a1, b1, c1]);
  document.body.innerHTML = '';
});

describe('Like am Album', () => {
  it('Herz am Album: Lieblingsalben statt Lieblingslieder; Toggle entfernt es wieder', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^Album Nachtfahrt/ }));
    const dialog = screen.getByRole('dialog', { name: 'Nachtfahrt' });
    const heart = () =>
      within(dialog.querySelector('[data-face="front"]') as HTMLElement).getByRole('button', { name: /^Album Nachtfahrt (zu|aus) Lieblingsalben/ });
    expect(heart().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(heart());
    expect(state().favoriteAlbumKeys).toEqual([KEY_A]);
    expect(state().playlists).toEqual([]); // keine Playlist, keine Lieblingslieder
    expect(heart().getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(heart());
    expect(state().favoriteAlbumKeys).toEqual([]);
    expect(heart().getAttribute('aria-pressed')).toBe('false');
  });

  it('der Titel-Like bleibt wie bisher: Lieblingslieder-Playlist', () => {
    render(<App />);
    goTo('Kollektion');
    fireEvent.click(within(screen.getByRole('group', { name: 'Ansicht der Kollektion' })).getByRole('button', { name: 'Titel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lied A zu Lieblingsliedern hinzufügen' }));
    expect(state().playlists[0]).toMatchObject({ name: 'Lieblingslieder', trackIds: ['a1'] });
    expect(state().favoriteAlbumKeys).toEqual([]);
  });
});

describe('Home: Reihe "Lieblingsalben"', () => {
  it('ohne Lieblingsalben gibt es die Reihe nicht', () => {
    render(<App />);
    goTo('Home');
    expect(screen.queryByRole('heading', { name: 'Lieblingsalben' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Im Regal' })).toBeTruthy();
  });

  it('mit Lieblingsalben: Reihe ganz unten (nach Playlists), mit genau diesen Alben in Reihenfolge der Liste', () => {
    useCodaStore.setState({ favoriteAlbumKeys: [KEY_B, KEY_A], shelfAlbumKeys: [albumKey(c1)] });
    render(<App />);
    goTo('Home');
    const favorites = screen.getByRole('heading', { name: 'Lieblingsalben' });
    const shelf = screen.getByRole('heading', { name: 'Im Regal' });
    expect(shelf.compareDocumentPosition(favorites) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Lieblingsalben' });
    expect(within(list).getAllByRole('button', { name: /^Album / }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Album Morgenrot von Tom öffnen',
      'Album Nachtfahrt von Lena öffnen',
    ]);
  });

  it('Schlüssel von Alben, die es nicht mehr gibt, bleiben gespeichert, die Reihe zeigt sie nicht (leer = keine Reihe)', () => {
    useCodaStore.setState({ favoriteAlbumKeys: ['weg\u0000album'] });
    render(<App />);
    goTo('Home');
    expect(screen.queryByRole('heading', { name: 'Lieblingsalben' })).toBeNull();
    expect(state().favoriteAlbumKeys).toEqual(['weg\u0000album']);
  });

  it('Englisch: "Favorite albums"', () => {
    useProfileStore.getState().setLocale('en');
    useCodaStore.setState({ favoriteAlbumKeys: [KEY_A] });
    render(<App />);
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Home' }));
    expect(screen.getByRole('heading', { name: 'Favorite albums' })).toBeTruthy();
  });
});

describe('Kollektion (Alben): Filter-Chip "Lieblingsalben"', () => {
  it('ohne Lieblingsalben gibt es keinen Chip', () => {
    render(<App />);
    expect(within(toolbarFilters()).queryByRole('button', { name: 'Lieblingsalben' })).toBeNull();
    expect(albumCards()).toHaveLength(3);
  });

  it('der Chip steht bei den Quellen-Chips, filtert auf Lieblingsalben und schaltet wieder zurück', () => {
    useCodaStore.setState({ favoriteAlbumKeys: [KEY_B] });
    render(<App />);
    const filters = within(toolbarFilters());
    expect(filters.getByRole('button', { name: 'Alle' })).toBeTruthy();
    const chip = filters.getByRole('button', { name: 'Lieblingsalben' });
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(albumCards().map((li) => li.textContent)).toEqual([expect.stringContaining('Morgenrot')]);
    fireEvent.click(chip);
    expect(albumCards()).toHaveLength(3);
  });

  it('wirkt zusammen mit der Suche', () => {
    useCodaStore.setState({ favoriteAlbumKeys: [KEY_A, KEY_B] });
    render(<App />);
    fireEvent.click(within(toolbarFilters()).getByRole('button', { name: 'Lieblingsalben' }));
    expect(albumCards()).toHaveLength(2);
    useCodaStore.setState({ searchQuery: 'nacht' });
    return vi.waitFor(() => expect(albumCards()).toHaveLength(1));
  });

  it('im Titelmodus gibt es den Chip nicht', () => {
    useCodaStore.setState({ favoriteAlbumKeys: [KEY_A] });
    render(<App />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Ansicht der Kollektion' })).getByRole('button', { name: 'Titel' }));
    expect(screen.queryByRole('button', { name: 'Lieblingsalben' })).toBeNull();
  });

  it('wird das letzte Lieblingsalbum entfernt, während der Chip aktiv ist, zeigt die Kollektion wieder alle', () => {
    useCodaStore.setState({ favoriteAlbumKeys: [KEY_A] });
    render(<App />);
    fireEvent.click(within(toolbarFilters()).getByRole('button', { name: 'Lieblingsalben' }));
    expect(albumCards()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^Album Nachtfahrt/ }));
    const dialog = screen.getByRole('dialog', { name: 'Nachtfahrt' });
    fireEvent.click(within(dialog.querySelector('[data-face="front"]') as HTMLElement).getByRole('button', { name: /aus Lieblingsalben entfernen/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dialog schließen' }));
    expect(albumCards()).toHaveLength(3);
    expect(within(toolbarFilters()).queryByRole('button', { name: 'Lieblingsalben' })).toBeNull();
  });
});
