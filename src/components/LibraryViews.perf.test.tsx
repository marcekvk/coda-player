import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import { useCodaStore } from '../store/useCodaStore';
import { useNavStore } from '../store/useNavStore';
import type { CodaTrack } from '../types/music';
import { groupTracksByAlbum } from '../utils/albums';
import { AlbumDetailHost } from './AlbumDetail';
import { AlbumsView } from './AlbumsView';
import { TrackTable } from './TrackTable';
import { PlaylistsView } from './PlaylistsView';

/** Realistische Größenordnung der echten Bibliothek: ~6000 Titel, ~600 Alben, ~90 Playlists. */
const TRACKS = 6000;
const ALBUMS = 600;
const PLAYLISTS = 90;

const library: CodaTrack[] = Array.from({ length: TRACKS }, (_, i) =>
  makeTrack(`t${String(i).padStart(5, '0')}`, {
    title: `Titel ${i}`,
    artist: `Künstler ${i % 150}`,
    album: `Album ${i % ALBUMS}`,
    trackNumber: (i % 10) + 1,
    coverUrl: `https://example.test/cover/${i % ALBUMS}.jpg`,
    sources: i % 3 === 0 ? ['local', 'spotify'] : ['spotify'],
    activeSource: i % 3 === 0 ? 'local' : 'spotify',
  }),
);

const ms = (since: number) => `${(performance.now() - since).toFixed(0)} ms`;

describe('Bibliothek: Messung mit 6000 Titeln', () => {
  beforeEach(() => {
    resetStore(library);
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  });

  it('Titel-Ansicht (Kollektion) mit 6000 Titeln öffnen', () => {
    const start = performance.now();
    render(<TrackTable tracks={library} title="Kollektion" />);
    console.info(`[perf] Titel-Ansicht ${TRACKS} Titel öffnen: ${ms(start)}, Zeilen im DOM=${document.querySelectorAll('tbody tr').length}`);
    expect(document.querySelectorAll('tbody tr').length).toBeGreaterThan(0);
  });

  it('Gruppierung nach Album (6000 Titel) allein', () => {
    const start = performance.now();
    const groups = groupTracksByAlbum(library);
    console.info(`[perf] groupTracksByAlbum: ${ms(start)}, Gruppen=${groups.length}`);
    expect(groups.length).toBe(ALBUMS);
  });

  it('Alben-Ansicht: erstes Öffnen und erneutes Umschalten (Remount)', () => {
    const first = performance.now();
    const view = render(<AlbumsView tracks={library} mode="albums" onModeChange={() => undefined} />);
    console.info(`[perf] Alben-Ansicht erstes Öffnen: ${ms(first)}, Karten im DOM=${document.querySelectorAll('ul li').length}`);
    view.unmount();
    const second = performance.now();
    render(<AlbumsView tracks={library} mode="albums" onModeChange={() => undefined} />);
    console.info(`[perf] Alben-Ansicht erneutes Umschalten: ${ms(second)}`);
    expect(document.querySelectorAll('ul li').length).toBeGreaterThan(0);
  });

  it('Playlists: Übersicht öffnen und große Playlist öffnen', () => {
    for (let p = 0; p < PLAYLISTS; p += 1) {
      const id = useCodaStore.getState().createPlaylist(`Playlist ${p}`);
      const size = p === 0 ? 3000 : 100 + (p % 7) * 40;
      useCodaStore.getState().addTracksToPlaylist(
        id,
        library.slice(p * 10, p * 10 + size).map((t) => t.id),
      );
    }
    const overview = performance.now();
    const onOpen = vi.fn();
    const view = render(<PlaylistsView onOpenPlaylist={onOpen} openFolderId={null} onOpenFolder={() => undefined} />);
    console.info(`[perf] Playlists-Übersicht (${PLAYLISTS} Playlists): ${ms(overview)}, Einträge=${document.querySelectorAll('ul li').length}`);
    view.unmount();

    // Die Playlist öffnet als Album-Dialog; die Rückseite rendert nur einen Ausschnitt der 3000 Zeilen.
    const firstId = useCodaStore.getState().playlists[0].id;
    const detail = performance.now();
    render(<AlbumDetailHost />);
    act(() => useNavStore.getState().openPlaylist(firstId));
    fireEvent.click(screen.getByRole('button', { name: 'Titelliste (Rückseite)' }));
    console.info(`[perf] Playlist mit 3000 Titeln öffnen: ${ms(detail)}, Zeilen im DOM=${document.querySelectorAll('tbody tr').length}`);
    expect(screen.getAllByRole('table').length).toBe(1);
    expect(document.querySelectorAll('[data-testid="album-row"]').length).toBeLessThan(100);
  });
});
