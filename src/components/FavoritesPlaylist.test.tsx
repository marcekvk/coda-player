import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { useNavStore } from '../store/useNavStore';
import { AlbumDetailHost } from './AlbumDetail';
import { PlaylistsView } from './PlaylistsView';

const state = () => useCodaStore.getState();

function Harness() {
  const [folder, setFolder] = useState<string | null>(null);
  return (
    <>
      <PlaylistsView onOpenPlaylist={(id, trigger) => useNavStore.getState().openPlaylist(id, trigger)} openFolderId={folder} onOpenFolder={setFolder} />
      <AlbumDetailHost />
    </>
  );
}

/** Drei Playlists; die Lieblingslieder entstehen durch das Herz zuletzt (stehen also hinten in der Store-Liste). */
function seed() {
  resetStore([makeTrack('a'), makeTrack('b')]);
  state().createPlaylist('Alpha');
  state().createPlaylist('Zeta');
  state().toggleLike('a');
  state().createPlaylist('Omega');
}

const allList = () => screen.getByRole('heading', { name: 'Alle Playlists' }).nextElementSibling as HTMLElement;
const itemTexts = (list: HTMLElement) => within(list).getAllByRole('listitem').map((li) => li.textContent ?? '');

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  useProfileStore.getState().setLocale('de');
  document.body.innerHTML = '';
  seed();
});

describe('Lieblingslieder-Playlist: immer oben, mit Stern', () => {
  it('liegt im Store hinten, steht in der Liste aber ganz oben; die übrigen behalten ihre Reihenfolge', () => {
    expect(state().playlists.map((p) => p.name)).toEqual(['Alpha', 'Zeta', 'Lieblingslieder', 'Omega']);
    useProfileStore.getState().setPlaylistLayout('list');
    render(<Harness />);
    const texts = itemTexts(allList());
    expect(texts.map((text) => text.replace(/\d+ Titel.*$/, '').trim().slice(0, 15))).toEqual([
      'Lieblingslieder',
      'Alpha',
      'Zeta',
      'Omega',
    ]);
    const star = within(within(allList()).getAllByRole('listitem')[0]).getByTestId('favorites-star');
    expect(star.getAttribute('aria-label')).toBe('Lieblingslieder');
    // genau ein Stern in der Liste
    expect(within(allList()).getAllByTestId('favorites-star')).toHaveLength(1);
  });

  it('Kacheln: dieselbe Reihenfolge und der Stern an der Kachel', () => {
    useProfileStore.getState().setPlaylistLayout('grid');
    render(<Harness />);
    const grid = screen.getByRole('list', { name: 'Alle Playlists' });
    const names = within(grid)
      .getAllByRole('listitem')
      .map((li) => li.querySelector('span.truncate')?.textContent);
    expect(names).toEqual(['Lieblingslieder', 'Alpha', 'Zeta', 'Omega']);
    expect(within(within(grid).getAllByRole('listitem')[0]).getByTestId('favorites-star')).toBeTruthy();
    // auch die Kachelreihe darüber beginnt mit den Lieblingsliedern
    const row = screen.getByRole('list', { name: 'Playlist-Kacheln' });
    expect(within(within(row).getAllByRole('listitem')[0]).getByTestId('favorites-star')).toBeTruthy();
  });

  it('mit Filter bleibt sie oben (Filter "Eigene")', () => {
    useProfileStore.getState().setPlaylistLayout('list');
    // Eine gespiegelte Playlist, damit der Filter "Eigene" angeboten wird.
    act(() =>
      useCodaStore.setState((s) => ({
        playlists: [
          ...s.playlists,
          { id: 'sp1', name: 'Gespiegelt', trackIds: [], createdAt: '2026-01-01T00:00:00.000Z', origin: { source: 'spotify', externalId: 'x', lastSyncedAt: '2026-01-01T00:00:00.000Z' } },
        ],
      })),
    );
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /^Eigene/ }));
    // Mit Filter gibt es nur noch die eine Liste (keine Kachelreihe darüber).
    const items = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(items).toHaveLength(4);
    expect(items[0]).toContain('Lieblingslieder');
    expect(screen.getAllByTestId('favorites-star')).toHaveLength(1);
  });

  it('mit Suche: nur Treffer, aber der Stern bleibt; kein Treffer, kein Stern', () => {
    useProfileStore.getState().setPlaylistLayout('list');
    render(<Harness />);
    act(() => state().setSearchQuery('lieb'));
    const hits = screen.getAllByRole('listitem');
    expect(hits).toHaveLength(1);
    expect(hits[0].textContent).toContain('Lieblingslieder');
    expect(within(hits[0]).getByTestId('favorites-star')).toBeTruthy();
    act(() => state().setSearchQuery('zeta'));
    expect(screen.queryByTestId('favorites-star')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('mit Suche, die mehrere trifft, steht sie vorn', () => {
    useProfileStore.getState().setPlaylistLayout('list');
    render(<Harness />);
    act(() => state().setSearchQuery('e')); // Lieblingslieder, Zeta, Omega (Alpha hat kein e)
    const names = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(names[0]).toContain('Lieblingslieder');
    expect(names).toHaveLength(3);
  });

  it('Home: die Playlists-Reihe beginnt mit den Lieblingsliedern samt Stern, auch nach "Neu mischen"', () => {
    render(<App />);
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Home' }));
    const row = () => screen.getByRole('list', { name: 'Playlists' });
    const first = () => within(row()).getAllByRole('listitem')[0];
    expect(first().textContent).toContain('Lieblingslieder');
    expect(within(first()).getByTestId('favorites-star')).toBeTruthy();
    // Die Reihe der Playlists hat den letzten "Neu mischen"-Knopf (davor der der Alben).
    const shuffles = screen.getAllByRole('button', { name: 'Neu mischen' });
    fireEvent.click(shuffles[shuffles.length - 1] as HTMLElement);
    expect(first().textContent).toContain('Lieblingslieder');
  });

  it('der Name folgt der Sprache, solange er nicht umbenannt wurde; der Tooltip heißt wie die Playlist', () => {
    useProfileStore.getState().setPlaylistLayout('list');
    act(() => useProfileStore.getState().setLocale('en'));
    render(<Harness />);
    expect(screen.getByRole('heading', { name: 'All playlists' }).nextElementSibling).toBeTruthy();
    expect(within(screen.getByRole('heading', { name: 'All playlists' }).nextElementSibling as HTMLElement).getAllByRole('listitem')[0].textContent).toContain('Favorite songs');
    expect(screen.getAllByTestId('favorites-star')[0].getAttribute('aria-label')).toBe('Favorite songs');
  });

  it('ohne Lieblingslieder-Playlist gibt es keinen Stern', () => {
    resetStore([makeTrack('a')]);
    state().createPlaylist('Alpha');
    render(<Harness />);
    expect(screen.queryByTestId('favorites-star')).toBeNull();
  });
});
