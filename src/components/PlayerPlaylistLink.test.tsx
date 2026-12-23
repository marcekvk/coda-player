import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../App';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';

describe('Player: zurück in die laufende Playlist', () => {
  it('zeigt den Link, solange aus einer Playlist gespielt wird, und öffnet sie', () => {
    resetStore([makeTrack('a', { title: 'Eins' }), makeTrack('b', { title: 'Zwei' })]);
    const playlist = useCodaStore.getState().createPlaylist('Mix');
    useCodaStore.getState().addTracksToPlaylist(playlist, ['a', 'b']);
    const [first] = useCodaStore.getState().tracks;
    useCodaStore.getState().play(first, ['a', 'b']);

    render(<App />);
    const link = screen.getByTestId('player-from-playlist');
    expect(link.textContent).toBe('Aus Playlist „Mix“');
    fireEvent.click(link);
    expect(screen.getByRole('dialog', { name: 'Mix' })).toBeTruthy();
  });

  it('ohne Playlist-Kontext (einzelner Titel von woanders) gibt es keinen Link', () => {
    resetStore([makeTrack('a', { title: 'Eins' }), makeTrack('b', { title: 'Zwei' })]);
    const playlist = useCodaStore.getState().createPlaylist('Mix');
    useCodaStore.getState().addTracksToPlaylist(playlist, ['a', 'b']);
    const [, second] = useCodaStore.getState().tracks;
    useCodaStore.getState().play(second);
    render(<App />);
    expect(within(document.body).queryByTestId('player-from-playlist')).toBeNull();
  });
});
