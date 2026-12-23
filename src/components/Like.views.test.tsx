import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';

const state = () => useCodaStore.getState();
const lied = makeTrack('l1', { title: 'Lied Eins', artist: 'Lena Marrow', album: 'Nachtfahrt', trackNumber: 1 });
const lied2 = makeTrack('l2', { title: 'Lied Zwei', artist: 'Lena Marrow', album: 'Nachtfahrt', trackNumber: 2 });
const tracks = [lied, lied2];

const likeButton = (title: string, liked: boolean, scope: HTMLElement | Document = document) =>
  within(scope as HTMLElement).getByRole('button', {
    name: liked ? `${title} aus Lieblingsliedern entfernen` : `${title} zu Lieblingsliedern hinzufügen`,
  });
const goTo = (name: string) => fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name }));
const showTitles = () =>
  fireEvent.click(within(screen.getByRole('group', { name: 'Ansicht der Kollektion' })).getByRole('button', { name: 'Titel' }));

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore(tracks);
  document.body.innerHTML = '';
});

describe('Herz an Titeln: ein Zustand in allen Ansichten', () => {
  it('Titelliste (Kollektion/Titel): Klick füllt das Herz, erneuter Klick leert es', () => {
    render(<App />);
    showTitles();
    const button = likeButton('Lied Eins', false);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button);
    expect(state().playlists[0]).toMatchObject({ name: 'Lieblingslieder', trackIds: ['l1'] });
    const filled = likeButton('Lied Eins', true);
    expect(filled.getAttribute('aria-pressed')).toBe('true');
    expect(filled.querySelector('svg')?.getAttribute('class')).toContain('fill-current');
    expect(state().currentTrack).toBeNull(); // der Klick spielt nicht ab
    fireEvent.click(filled);
    expect(state().playlists[0].trackIds).toEqual([]);
    expect(likeButton('Lied Eins', false).getAttribute('aria-pressed')).toBe('false');
  });

  it('Warteschlange und Player-Leiste zeigen denselben Zustand', () => {
    state().play(lied, ['l1', 'l2']);
    state().addToQueue('l2');
    state().toggleLike('l1');
    render(<App />);
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: /Warteschlange/ }));
    const queue = screen.getByRole('region', { name: /Warteschlange/ });
    // "Jetzt läuft": Lied Eins gefällt; eingereiht: Lied Zwei noch nicht
    expect(likeButton('Lied Eins', true, queue)).toBeTruthy();
    expect(likeButton('Lied Zwei', false, queue)).toBeTruthy();
    const bar = screen.getByRole('contentinfo', { name: 'Player' });
    expect(likeButton('Lied Eins', true, bar)).toBeTruthy();
    // In der Warteschlange liken wirkt auch auf die Leiste (der laufende Titel) und umgekehrt
    fireEvent.click(likeButton('Lied Eins', true, queue));
    expect(likeButton('Lied Eins', false, bar)).toBeTruthy();
    fireEvent.click(likeButton('Lied Eins', false, bar));
    expect(likeButton('Lied Eins', true, queue)).toBeTruthy();
    fireEvent.click(likeButton('Lied Zwei', false, queue));
    expect(state().playlists[0].trackIds).toEqual(['l1', 'l2']);
  });

  it('Playlist-Detail: Herz neben den Zeilenaktionen; die Lieblingslieder sind eine normale Playlist', () => {
    const id = state().createPlaylist('Mix');
    state().addTracksToPlaylist(id, ['l1', 'l2']);
    render(<App />);
    goTo('Playlists');
    fireEvent.click(screen.getAllByRole('button', { name: /^Mix/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Titelliste (Rückseite)' }));
    fireEvent.click(likeButton('Lied Zwei', false));
    // Die Playlist "Lieblingslieder" erscheint in der Playlists-Ansicht wie jede andere und ist öffnbar.
    expect(state().playlists.map((p) => p.name)).toEqual(['Mix', 'Lieblingslieder']);
    fireEvent.click(screen.getByRole('button', { name: 'Dialog schließen' }));
    fireEvent.click(screen.getAllByRole('button', { name: /^Lieblingslieder/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Titelliste (Rückseite)' }));
    expect(likeButton('Lied Zwei', true)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Lied Eins aus Playlist entfernen' })).toBeNull();
  });

  it('Suche: das Herz in den Titel-Ergebnissen schaltet um, ohne den Titel zu starten', () => {
    vi.useFakeTimers();
    try {
      render(<App />);
      goTo('Home');
      fireEvent.change(screen.getByLabelText('Alles durchsuchen'), { target: { value: 'Lied Eins' } });
      act(() => {
        vi.advanceTimersByTime(500);
      });
      const popup = screen.getByRole('listbox');
      fireEvent.click(likeButton('Lied Eins', false, popup));
      expect(state().playlists[0].trackIds).toEqual(['l1']);
      expect(likeButton('Lied Eins', true, popup)).toBeTruthy();
      expect(state().currentTrack).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Album-Rückseite: Titel-Herzen je Zeile; das Album-Herz ist davon unabhängig und wirkt auf "Lieblingsalben"', () => {
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: /^Album Nachtfahrt/ })[0]);
    const dialog = screen.getByRole('dialog', { name: 'Nachtfahrt' });
    fireEvent.click(within(dialog).getByRole('button', { name: /Titelliste \(Rückseite\)/ }));
    const back = dialog.querySelector('[data-face="back"]') as HTMLElement;
    const albumLike = () =>
      within(dialog.querySelector('[data-face="back"]') as HTMLElement).getByRole('button', { name: /^Album Nachtfahrt (zu|aus) Lieblingsalben/ });
    // Alle Titel liken füllt das Album-Herz NICHT (eigene Liste).
    fireEvent.click(likeButton('Lied Eins', false, back));
    fireEvent.click(likeButton('Lied Zwei', false, back));
    expect(state().playlists[0].trackIds).toEqual(['l1', 'l2']);
    expect(albumLike().getAttribute('aria-pressed')).toBe('false');
    // Das Album-Herz legt das Album in die Liste, die Titel-Likes bleiben unberührt.
    fireEvent.click(albumLike());
    expect(albumLike().getAttribute('aria-pressed')).toBe('true');
    expect(state().favoriteAlbumKeys).toHaveLength(1);
    expect(state().playlists[0].trackIds).toEqual(['l1', 'l2']);
    fireEvent.click(likeButton('Lied Eins', true, back));
    expect(albumLike().getAttribute('aria-pressed')).toBe('true');
  });

  it('Spotify-Titel: kein Aufruf an Spotify (nur lokale Playlist)', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const spotify = makeTrack('sp', {
      title: 'Spotify-Lied',
      artist: 'Tom',
      album: 'Streaming',
      sources: ['spotify'],
      activeSource: 'spotify',
      sourceIds: { spotify: 'sp1' },
    });
    resetStore([...tracks, spotify]);
    render(<App />);
    showTitles();
    fireEvent.click(likeButton('Spotify-Lied', false));
    expect(state().playlists[0].trackIds).toEqual(['sp']);
    expect(state().playlists[0].origin).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
