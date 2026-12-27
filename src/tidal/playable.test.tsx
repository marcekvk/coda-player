import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TidalPlaybackNote } from '../components/TidalPlayback';
import { QueueButton } from '../components/TrackRowActions';
import { SpotifyPanel } from '../components/SpotifyPanel';
import { TidalPanel } from '../components/TidalPanel';
import { AlbumDetailHost } from '../components/AlbumDetail';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { useNavStore } from '../store/useNavStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { pickFillTrackIds } from '../utils/queueFill';
import { useTidalStore } from './useTidalStore';

const tidal = (id: string) =>
  makeTrack(id, { sources: ['tidal'], activeSource: 'tidal', sourceIds: { tidal: `t-${id}` }, tidalAlbumId: 'alb' });
const state = () => useCodaStore.getState();
const a = makeTrack('a');
const x = tidal('x');
const b = makeTrack('b');
const open = vi.spyOn(window, 'open').mockReturnValue(null);

beforeEach(() => {
  resetStore([a, x, b]);
  open.mockClear();
});

describe('Titel, die nur in Tidal laufen', () => {
  it('öffnen Tidal und lassen die laufende Wiedergabe in Ruhe', () => {
    state().play(a, ['a', 'x', 'b']);
    state().play(x, ['a', 'x', 'b']);
    expect(open.mock.calls[0][0]).toBe('https://tidal.com/browse/track/t-x');
    expect(state().currentTrack?.id).toBe('a');
    expect(state().isPlaying).toBe(true);
  });

  it('werden bei „Weiter“ und „Zurück“ übersprungen, ohne Tidal zu öffnen', () => {
    state().play(a, ['a', 'x', 'b']);
    expect(state().next(true)).toBe(true);
    expect(state().currentTrack?.id).toBe('b');
    state().previous();
    expect(state().currentTrack?.id).toBe('a');
    expect(open).not.toHaveBeenCalled();
  });

  it('kommen nicht in die Warteschlange', () => {
    state().addToQueue('x');
    expect(state().appendToQueue(['x', 'b'])).toBe(1);
    expect(state().queue).toEqual(['b']);
    expect(pickFillTrackIds({ tracks: [a, x, b], count: 10, seed: 1 }).sort()).toEqual(['a', 'b']);
  });

  it('Umstellen des laufenden Titels auf Tidal hält an, statt Tidal zu öffnen, und „Weiter“ läuft ab dort weiter', () => {
    const both = makeTrack('m', { sources: ['local', 'tidal'], sourceIds: { tidal: '9' } });
    resetStore([a, both, b]);
    state().play(both, ['a', 'm', 'b']);
    state().setActiveSource('m', 'tidal');
    expect(state().isPlaying).toBe(false);
    expect(open).not.toHaveBeenCalled();
    state().next();
    expect(state().currentTrack?.id).toBe('b');
  });

  it('haben in der Zeile statt „Zur Warteschlange“ den Weg zu Tidal', () => {
    render(<QueueButton track={x} />);
    fireEvent.click(screen.getByRole('button', { name: 'Titel x in Tidal öffnen' }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('Hinweis: ganze Liste, gemischte Liste, ohne Tidal-Titel keiner', () => {
    const { rerender, container } = render(<TidalPlaybackNote tracks={[x]} target={{ kind: 'album', id: 'alb' }} />);
    expect(screen.getByText(/starte die Wiedergabe dort/)).toBeTruthy();
    rerender(<TidalPlaybackNote tracks={[a, x]} target={null} />);
    expect(screen.getByText('1 Titel läuft nur in Tidal. Coda überspringt ihn.')).toBeTruthy();
    rerender(<TidalPlaybackNote tracks={[a, b]} target={null} />);
    expect(container.textContent).toBe('');
  });
});

describe('Playlist-Ansicht', () => {
  const show = (trackIds: string[], fromTidal: boolean) => {
    useCodaStore.setState({
      playlists: [
        {
          id: 'p', name: 'Mix', trackIds, createdAt: '',
          ...(fromTidal ? { origin: { source: 'tidal' as const, externalId: 'uuid-1', lastSyncedAt: '' } } : {}),
        },
      ],
    });
    useNavStore.setState({ album: null });
    render(<AlbumDetailHost />);
    act(() => useNavStore.getState().openPlaylist('p'));
  };

  it('nur Tidal: Hauptknopf öffnet die Playlist in Tidal; kein Mischen, keine Warteschlange', async () => {
    show(['x'], true);
    const dialog = within(await screen.findByRole('dialog', { name: 'Mix' }));
    expect(dialog.queryByRole('button', { name: 'Zufällig abspielen' })).toBeNull();
    fireEvent.click(dialog.getAllByRole('button', { name: 'In Tidal öffnen' })[0]);
    expect(open.mock.calls[0][0]).toBe('https://tidal.com/browse/playlist/uuid-1');
  });

  it('gemischt: „Abspielen“ beginnt beim ersten Titel, den Coda selbst spielt', async () => {
    show(['x', 'b'], false);
    const dialog = within(await screen.findByRole('dialog', { name: 'Mix' }));
    fireEvent.click(dialog.getAllByRole('button', { name: 'Abspielen' })[0]);
    expect(state().currentTrack?.id).toBe('b');
    expect(state().contextIds).toEqual(['x', 'b']);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('Einrichtung der Dienste', () => {
  it.each([
    ['Tidal', TidalPanel, useTidalStore, 'https://developer.tidal.com/dashboard', /Nicht in Coda/],
    ['Spotify', SpotifyPanel, useSpotifyStore, 'https://developer.spotify.com/dashboard', /Spotify Premium/],
  ] as const)('%s: Anleitung nur vor dem Verbinden, Hinweis immer', (_name, Panel, store, url, hint) => {
    (store as typeof useTidalStore).setState({ connected: false });
    if (store === (useSpotifyStore as unknown)) {
      useSpotifyStore.getState().setAppMode('own');
    }
    const { unmount } = render(<Panel />);
    const guide = within(screen.getByTestId('setup-guide'));
    expect(guide.getByRole('link').getAttribute('href')).toBe(url);
    expect(guide.getByRole('button', { name: 'Redirect-URI kopieren' })).toBeTruthy();
    expect(screen.getByText(hint)).toBeTruthy();
    unmount();
    (store as typeof useTidalStore).setState({ connected: true });
    render(<Panel />);
    expect(screen.queryByTestId('setup-guide')).toBeNull();
    expect(screen.getByText(hint)).toBeTruthy();
  });
});
