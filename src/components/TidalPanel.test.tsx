import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { useTidalStore } from '../tidal/useTidalStore';
import { TidalSourcePane } from './SourcesSection';

beforeEach(() => {
  localStorage.clear();
  resetStore();
  useTidalStore.setState({ connected: false, ownClientId: '', message: null });
});

describe('Tidal-Seite', () => {
  it('verbindet erst mit einer gültigen eigenen Client-ID', () => {
    render(<TidalSourcePane onForgotten={() => undefined} />);
    const connect = () => screen.getByRole('button', { name: 'Tidal verbinden' }) as HTMLButtonElement;
    const input = screen.getByLabelText('Client-ID deiner Tidal-App');
    expect(connect().disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'https://tidal.com' } });
    expect(connect().disabled).toBe(true);
    expect(screen.getByText(/sieht nicht nach einer Client-ID aus/)).toBeTruthy();
    fireEvent.change(input, { target: { value: 'AbCd1234EfGh5678' } });
    expect(connect().disabled).toBe(false);
    expect(localStorage.getItem('coda-tidal-app')).toBe('AbCd1234EfGh5678');
  });

  it('nennt Tidals Regeln vor und nach dem Verbinden, mit Link', () => {
    for (const connected of [false, true]) {
      useTidalStore.setState({ connected });
      const { unmount } = render(<TidalSourcePane onForgotten={() => undefined} />);
      const note = within(screen.getByTestId('tidal-rules'));
      expect(note.getByText(/Ohne Zustimmung von Tidal/)).toBeTruthy();
      expect(note.getByRole('link').getAttribute('href')).toMatch(/^https:\/\/developer\.tidal\.com\/documentation\/guidelines\//);
      unmount();
    }
  });

  it('„Vergessen“ entfernt reine Tidal-Titel und löst Tidal von den übrigen', async () => {
    resetStore([
      makeTrack('nur', { sources: ['tidal'], activeSource: 'tidal', sourceIds: { tidal: '1' }, tidalAlbumId: 'a' }),
      makeTrack('beide', { sources: ['local', 'tidal'], activeSource: 'local', sourceIds: { tidal: '2' }, tidalAlbumId: 'a' }),
    ]);
    useTidalStore.setState({ connected: true });
    render(<TidalSourcePane onForgotten={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tidal vergessen' }));
    const dialog = within(screen.getByRole('alertdialog'));
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Tidal' } });
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Vergessen' }));
    });
    await waitFor(() => expect(useCodaStore.getState().tracks.map((track) => track.id)).toEqual(['beide']));
    expect(useCodaStore.getState().tracks[0]).toMatchObject({ sources: ['local'] });
    expect(useCodaStore.getState().tracks[0].tidalAlbumId).toBeUndefined();
  });
});

describe('Tidal neben anderen Quellen', () => {
  const input = { isrc: 'DEA000000001', title: 'Lied', artist: 'Band', album: 'Album', durationSec: 100, coverUrl: '' };

  it('spielt über die Quelle, die Coda selbst abspielen kann', () => {
    const { addTrackToCoda } = useCodaStore.getState();
    addTrackToCoda({ ...input, source: 'tidal', sourceId: '7', tidalAlbumId: 'a7' });
    addTrackToCoda({ ...input, source: 'spotify', sourceId: 's7' });
    expect(useCodaStore.getState().tracks).toHaveLength(1);
    expect(useCodaStore.getState().tracks[0]).toMatchObject({ activeSource: 'spotify', tidalAlbumId: 'a7' });
  });

  it('merkt sich das Tidal-Album nur, wenn es dasselbe Album ist', () => {
    const { addTrackToCoda } = useCodaStore.getState();
    addTrackToCoda({ ...input, source: 'spotify', sourceId: 's7' });
    addTrackToCoda({ ...input, album: 'Best of', source: 'tidal', sourceId: '7', tidalAlbumId: 'b1' });
    expect(useCodaStore.getState().tracks[0].tidalAlbumId).toBeUndefined();
  });
});
