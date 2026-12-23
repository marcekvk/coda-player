import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import { useCodaStore } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';

/** Zählt, wie oft eine Zeile ihr Cover rendert (genau ein CoverImage je Zeile). */
const counter = vi.hoisted(() => ({ coverRenders: 0 }));

vi.mock('./CoverImage', async (importOriginal) => {
  const original = await importOriginal<typeof import('./CoverImage')>();
  return {
    ...original,
    CoverImage: (props: Parameters<typeof original.CoverImage>[0]) => {
      counter.coverRenders += 1;
      return original.CoverImage(props);
    },
  };
});

import { TrackTable } from './TrackTable';

const TRACK_COUNT = 2000;

function makeLibrary(count: number): CodaTrack[] {
  return Array.from({ length: count }, (_, i) =>
    makeTrack(`t${String(i).padStart(5, '0')}`, {
      title: `Titel ${i}`,
      artist: `Künstler ${i % 50}`,
      album: `Album ${i % 120}`,
      durationSec: 180,
      coverUrl: `https://example.test/cover/${i}.jpg`,
    }),
  );
}

const state = () => useCodaStore.getState();
const rowCount = () => document.querySelectorAll('tbody tr').length;

describe('TrackTable bei großer Bibliothek (Messung)', () => {
  let library: CodaTrack[];

  beforeEach(() => {
    library = makeLibrary(TRACK_COUNT);
    resetStore(library);
    counter.coverRenders = 0;
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    window.scrollTo = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  });

  it('rendert nur sichtbare Zeilen plus Puffer, nicht alle 2000', () => {
    const start = performance.now();
    render(<TrackTable tracks={library} title="Bibliothek" />);
    const ms = performance.now() - start;
    console.info(
      `[perf] ${TRACK_COUNT} Titel: initial gerenderte Zeilen=${rowCount()}, Cover-Renders=${counter.coverRenders}, Renderzeit=${ms.toFixed(0)} ms`,
    );
    expect(rowCount()).toBeLessThan(80);
    expect(rowCount()).toBeGreaterThan(10);
  });

  it('rendert bei Fortschrittsänderungen keine Zeile neu', () => {
    state().play(library[0], library.map((t) => t.id));
    render(<TrackTable tracks={library} title="Bibliothek" />);
    counter.coverRenders = 0;
    const start = performance.now();
    for (let i = 1; i <= 20; i += 1) {
      act(() => state().setProgress(i * 0.25));
    }
    const ms = performance.now() - start;
    console.info(
      `[perf] 20 Fortschritts-Ticks: Zeilen-Renders=${counter.coverRenders}, Zeit=${ms.toFixed(0)} ms`,
    );
    expect(counter.coverRenders).toBe(0);
  });

  it('rendert beim Wechsel des aktuellen Titels nur die betroffenen Zeilen neu', () => {
    state().play(library[0], library.map((t) => t.id));
    render(<TrackTable tracks={library} title="Bibliothek" />);
    counter.coverRenders = 0;
    act(() => state().play(library[1], library.map((t) => t.id)));
    console.info(`[perf] Titelwechsel: Zeilen-Renders=${counter.coverRenders}`);
    expect(counter.coverRenders).toBeLessThanOrEqual(2);
  });

  it('zeigt beim Scrollen die weiteren Zeilen (Fenster wandert mit)', () => {
    // jsdom hat kein Layout: die Tabelle beginnt 120 px unter dem Dokumentanfang.
    const documentTop = 120;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = this.tagName === 'TBODY' ? documentTop - window.scrollY : 0;
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) };
    });
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    render(<TrackTable tracks={library} title="Bibliothek" />);
    expect(screen.queryByText('Titel 1500')).toBeNull();
    act(() => {
      Object.defineProperty(window, 'scrollY', { value: documentTop + 57 * 1500, configurable: true });
      fireEvent.scroll(window);
    });
    expect(screen.getByText('Titel 1500')).toBeTruthy();
    expect(screen.queryByText('Titel 3')).toBeNull();
    expect(rowCount()).toBeLessThan(80);
  });
});
