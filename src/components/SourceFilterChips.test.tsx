import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import type { CodaTrack } from '../types/music';
import { AlbumsView } from './AlbumsView';
import { ArtistsView } from './ArtistsView';
import { TrackTable } from './TrackTable';

const local = makeTrack('l1', { sources: ['local'], activeSource: 'local' });
const spotify = makeTrack('s1', { sources: ['spotify'], activeSource: 'spotify' });

function chips(): string[] {
  const group = screen.getByRole('group', { name: 'Quelle filtern' });
  return within(group)
    .getAllByRole('button')
    .map((b) => b.textContent ?? '');
}

const renderTable = (tracks: CodaTrack[]) => render(<TrackTable tracks={tracks} title="Bibliothek" />);

beforeEach(() => {
  resetStore();
  useSpotifyStore.setState({ connected: false });
});
afterEach(() => useSpotifyStore.setState({ connected: false }));

describe('Quellen-Filter: nur hinzugefügte Quellen', () => {
  it('ohne Titel nur "Alle"', () => {
    renderTable([]);
    expect(chips()).toEqual(['Alle']);
  });

  it('nur lokale Titel: Alle + Lokal', () => {
    resetStore([local]);
    renderTable([local]);
    expect(chips()).toEqual(['Alle', 'Lokal']);
  });

  it('Spotify-Titel ohne Verbindung: Alle + Spotify, kein Apple Music', () => {
    resetStore([spotify]);
    renderTable([spotify]);
    expect(chips()).toEqual(['Alle', 'Spotify']);
  });

  it('Spotify verbunden ohne Titel: Spotify erscheint, Lokal nicht', () => {
    useSpotifyStore.setState({ connected: true });
    renderTable([]);
    expect(chips()).toEqual(['Alle', 'Spotify']);
  });

  it('Apple Music erscheint nur mit mindestens einem Apple-Titel', () => {
    const apple = makeTrack('a1', { sources: ['apple'], activeSource: 'apple' });
    resetStore([local, spotify, apple]);
    renderTable([local, spotify, apple]);
    expect(chips()).toEqual(['Alle', 'Lokal', 'Spotify', 'Apple Music']);
  });

  it('fällt auf "Alle" zurück, wenn der gewählte Filter nicht mehr angeboten wird', () => {
    resetStore([local, spotify]);
    renderTable([local, spotify]);
    fireEvent.click(screen.getByRole('button', { name: 'Lokal' }));
    expect(useCodaStore.getState().sourceFilter).toBe('local');
    act(() => useCodaStore.setState({ tracks: [spotify] }));
    expect(chips()).toEqual(['Alle', 'Spotify']);
    expect(useCodaStore.getState().sourceFilter).toBe('all');
    expect(screen.getByRole('button', { name: 'Alle' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('gilt auch in der Alben-Ansicht', () => {
    resetStore([local]);
    render(<AlbumsView tracks={[local]} mode="albums" onModeChange={() => undefined} />);
    expect(chips()).toEqual(['Alle', 'Lokal']);
  });

  it('filtert in der Alben-Ansicht: ein Album zählt, wenn mindestens ein Titel der Quelle passt', () => {
    const a1 = makeTrack('a1', { album: 'Mix', artist: 'X', sources: ['local'], activeSource: 'local' });
    const a2 = makeTrack('a2', { album: 'Mix', artist: 'X', sources: ['spotify'], activeSource: 'spotify' });
    const b1 = makeTrack('b1', { album: 'Nur lokal', artist: 'Y' });
    resetStore([a1, a2, b1]);
    render(<AlbumsView tracks={[a1, a2, b1]} mode="albums" onModeChange={() => undefined} />);
    const opened = () => screen.getAllByRole('button', { name: /^Album .* öffnen$/ }).map((b) => b.getAttribute('aria-label'));
    expect(opened()).toEqual(['Album Mix von X öffnen', 'Album Nur lokal von Y öffnen']);
    fireEvent.click(screen.getByRole('button', { name: 'Spotify' }));
    expect(opened()).toEqual(['Album Mix von X öffnen']);
    fireEvent.click(screen.getByRole('button', { name: 'Lokal' }));
    expect(opened()).toEqual(['Album Mix von X öffnen', 'Album Nur lokal von Y öffnen']);
  });

  it('ist ein gemeinsamer Zustand: der Filter einer Ansicht gilt in den anderen', () => {
    resetStore([local, spotify]);
    const { unmount } = render(<ArtistsView onOpenArtist={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Spotify' }));
    unmount();
    render(<AlbumsView tracks={[local, spotify]} mode="albums" onModeChange={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Spotify' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByRole('button', { name: /^Album .* öffnen$/ })).toHaveLength(1);
  });
});

describe('Titel bei mehreren Diensten', () => {
  const both = makeTrack('b1', { title: 'Beide', sources: ['spotify', 'tidal'], activeSource: 'spotify' });
  const tidal = makeTrack('t1', { title: 'Allein', sources: ['tidal'], activeSource: 'tidal' });
  const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

  it('„Nur bei Tidal“ erscheint zur gewählten Quelle und blendet gemeinsame Titel aus', () => {
    resetStore([both, tidal]);
    renderTable([both, tidal]);
    expect(chips()).toEqual(['Alle', 'Spotify', 'Tidal']);
    fireEvent.click(screen.getByRole('button', { name: 'Tidal' }));
    expect(chips()).toEqual(['Alle', 'Spotify', 'Tidal', 'Nur bei Tidal']);
    expect(screen.getByText('Beide')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Nur bei Tidal' }));
    expect(screen.queryByText('Beide')).toBeNull();
    expect(screen.getByText('Allein')).toBeTruthy();
    expect([pressed('Tidal'), pressed('Nur bei Tidal')]).toEqual(['true', 'true']);

    fireEvent.click(screen.getByRole('button', { name: 'Nur bei Tidal' })); // hebt nur die Eingrenzung auf
    expect(useCodaStore.getState().sourceFilter).toBe('tidal');
  });

  it('fällt auf die Quelle zurück, wenn es keine gemeinsamen Titel mehr gibt', () => {
    resetStore([both, tidal]);
    act(() => useCodaStore.getState().setSourceFilter('only:tidal'));
    renderTable([both, tidal]);
    act(() => useCodaStore.setState({ tracks: [tidal] }));
    expect(useCodaStore.getState().sourceFilter).toBe('tidal');
  });
});
