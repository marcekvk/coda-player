import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { filterTracks, useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import type { CodaTrack } from '../types/music';
import { groupTracksByAlbum } from '../utils/albums';
import { AlbumsView, LibraryModeToggle } from './AlbumsView';
import type { LibraryMode } from './AlbumsView';
import { TrackTable } from './TrackTable';

/**
 * Messung des Umschaltens Titel <-> Alben mit 6000 Titeln (jsdom, also OHNE Layout, Paint und Bild-Laden:
 * die Zahlen zeigen Rechen- und React-Aufwand, nicht die Zeit im Browser). Spiegelt LibraryView aus App.tsx.
 */
const TRACKS = 6000;
const ALBUMS = 600;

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

function Library() {
  const tracks = useCodaStore((s) => s.tracks);
  const [mode, setMode] = useState<LibraryMode>('tracks');
  if (mode === 'albums') {
    return <AlbumsView tracks={tracks} mode={mode} onModeChange={setMode} />;
  }
  return (
    <TrackTable tracks={tracks} title="Bibliothek" headerActions={<LibraryModeToggle mode={mode} onChange={setMode} />} />
  );
}

const time = (fn: () => void): number => {
  const start = performance.now();
  fn();
  return performance.now() - start;
};
const fmt = (ms: number) => `${ms.toFixed(1)} ms`;
const elementCount = () => document.body.querySelectorAll('*').length;
const cards = () => document.querySelectorAll('ul button[aria-haspopup="dialog"]').length;
const rows = () => document.querySelectorAll('tbody tr:not([aria-hidden])').length;

describe('Umschalten Titel <-> Alben (6000 Titel, jsdom)', () => {
  beforeEach(() => {
    resetStore(library);
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  });

  it('Bestandteile einzeln: Filtern, Gruppieren', () => {
    filterTracks(library, '', 'all'); // Aufwärmen
    groupTracksByAlbum(library);
    const filter = time(() => filterTracks(library, '', 'all'));
    const group = time(() => groupTracksByAlbum(library));
    console.info(`[perf] filterTracks(6000)=${fmt(filter)}, groupTracksByAlbum(6000)=${fmt(group)}`);
    expect(group).toBeGreaterThanOrEqual(0);
  });

  it('mehrfaches Umschalten Titel -> Alben -> Titel', () => {
    render(<Library />);
    console.info(`[perf] Start (Titel-Ansicht): Zeilen=${rows()}, Elemente=${elementCount()}`);
    const toAlbums: number[] = [];
    const toTracks: number[] = [];
    let albumCards = 0;
    let albumElements = 0;
    for (let i = 0; i < 6; i += 1) {
      toAlbums.push(
        time(() => {
          act(() => {
            fireEvent.click(screen.getByRole('button', { name: /^Alben$/ }));
          });
        }),
      );
      albumCards = cards();
      albumElements = elementCount();
      toTracks.push(
        time(() => {
          act(() => {
            fireEvent.click(screen.getByRole('button', { name: /^Titel$/ }));
          });
        }),
      );
    }
    const avg = (list: number[]) => list.slice(1).reduce((a, b) => a + b, 0) / (list.length - 1);
    console.info(
      `[perf] Titel -> Alben: erstes=${fmt(toAlbums[0])}, danach Ø=${fmt(avg(toAlbums))}; Karten im DOM=${albumCards}, Elemente=${albumElements}`,
    );
    console.info(
      `[perf] Alben -> Titel: erstes=${fmt(toTracks[0])}, danach Ø=${fmt(avg(toTracks))}; Zeilen im DOM=${rows()}, Elemente=${elementCount()}`,
    );
    // Regression: die Albumansicht hängt nicht mehr alle 600 Karten ins DOM.
    expect(albumCards).toBeGreaterThan(0);
    expect(albumCards).toBeLessThan(60);
  });
});
