import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TrackTable } from '../components/TrackTable';
import { toPersistedState, useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { ROOT, makeSource, resetLocalSources, scanned } from '../test/localSources';
import type { CodaTrack } from '../types/music';
import { applyScanBatch } from './localLibrary';

/**
 * Messung: Bibliothek mit 6000 Titeln + Scan-Batch von 500. Die Grenzen sind absichtlich großzügig
 * (CI-Rechner schwanken); die gemessenen Werte stehen in der Ausgabe und im Bericht.
 */
const EXISTING = 6000;
/**
 * Batchgröße des Scans (Rust: `DEFAULT_BATCH_SIZE` in src-tauri/src/local/scanner.rs). Ein Batch von 500
 * Titeln ist ca. 150 KB JSON im Channel und ein einziger Store-Schreibvorgang: bei 20.000 Dateien ca. 40
 * Schreibvorgänge statt 20.000, und ein Batch hält den Hauptthread nur wenige Millisekunden (siehe unten).
 */
const DEFAULT_BATCH_SIZE = 500;
const state = () => useCodaStore.getState();
const now = () => performance.now();

function existingLibrary(count: number): CodaTrack[] {
  return Array.from({ length: count }, (_, i) =>
    makeTrack(`e${String(i).padStart(6, '0')}`, {
      title: `Titel ${i}`,
      artist: `Künstler ${i % 300}`,
      album: `Album ${i % 700}`,
      isrc: i % 3 === 0 ? `USABC${String(2000000 + i).padStart(7, '0')}` : '',
      localPath: `${ROOT}/Künstler ${i % 300}/Album ${i % 700}/${String(i % 17).padStart(2, '0')} Titel ${i}.m4a`,
      localSourceId: 'src_1',
      fileSize: 8_000_000 + i,
      fileMtimeMs: 1_500_000_000_000 + i,
    }),
  );
}

function batch(from: number, size: number) {
  return Array.from({ length: size }, (_, i) =>
    scanned(`${ROOT}/Neu/Album ${(from + i) % 40}/${from + i} Lied.mp3`, {
      title: `Neues Lied ${from + i}`,
      artist: `Neu ${(from + i) % 25}`,
      album: `Neu-Album ${(from + i) % 40}`,
      isrc: (from + i) % 2 === 0 ? `DEXYZ${String(1000000 + from + i).padStart(7, '0')}` : undefined,
      trackNumber: ((from + i) % 15) + 1,
      cover: `${String((from + i) % 40).padStart(32, '0')}.jpg`,
    }),
  );
}

beforeEach(() => {
  resetStore(existingLibrary(EXISTING));
  resetLocalSources([makeSource()]);
});

describe('Scan-Batch bei großer Bibliothek (Messung)', () => {
  it('begründete Batchgröße: 500 Titel', () => {
    expect(DEFAULT_BATCH_SIZE).toBe(500);
  });

  it('ein Batch von 500 Titeln bei 6000 vorhandenen blockiert den Hauptthread nur kurz', () => {
    const input = batch(0, DEFAULT_BATCH_SIZE);
    const start = now();
    const result = applyScanBatch('src_1', input);
    const elapsed = now() - start;
    console.info(`[perf] applyScanBatch(500) bei ${EXISTING} Titeln: ${elapsed.toFixed(1)} ms`);
    expect(result.added).toBe(DEFAULT_BATCH_SIZE);
    expect(state().tracks).toHaveLength(EXISTING + DEFAULT_BATCH_SIZE);
    expect(elapsed).toBeLessThan(250);
  });

  it('ein erneuter Scan derselben 500 Titel (nur Aktualisierung) ist ebenso schnell und ohne Dubletten', () => {
    applyScanBatch('src_1', batch(0, DEFAULT_BATCH_SIZE));
    const start = now();
    const result = applyScanBatch('src_1', batch(0, DEFAULT_BATCH_SIZE).map((t) => ({ ...t, size: t.size + 1 })));
    const elapsed = now() - start;
    console.info(`[perf] Aktualisierung von 500 Titeln bei ${EXISTING + 500}: ${elapsed.toFixed(1)} ms`);
    expect(result).toEqual({ added: 0, updated: DEFAULT_BATCH_SIZE, merged: 0 });
    expect(state().tracks).toHaveLength(EXISTING + DEFAULT_BATCH_SIZE);
    expect(elapsed).toBeLessThan(250);
  });

  it('ein vollständiger Scan von 20.000 neuen Titeln (40 Batches): längster Batch und Gesamtzeit', () => {
    resetStore([]);
    resetLocalSources([makeSource()]);
    const batches = 40;
    let slowest = 0;
    const start = now();
    for (let b = 0; b < batches; b += 1) {
      const t0 = now();
      applyScanBatch('src_1', batch(b * DEFAULT_BATCH_SIZE, DEFAULT_BATCH_SIZE));
      slowest = Math.max(slowest, now() - t0);
    }
    const total = now() - start;
    console.info(
      `[perf] 20.000 Titel in ${batches} Batches: gesamt ${total.toFixed(0)} ms, längster Batch ${slowest.toFixed(1)} ms`,
    );
    expect(state().tracks).toHaveLength(batches * DEFAULT_BATCH_SIZE);
    expect(slowest).toBeLessThan(400);
  });

  it('Größe und Dauer der Serialisierung (Persistenz-Schreibvorgang) bei 20.000 Titeln', () => {
    resetStore([]);
    for (let b = 0; b < 40; b += 1) {
      applyScanBatch('src_1', batch(b * DEFAULT_BATCH_SIZE, DEFAULT_BATCH_SIZE));
    }
    const start = now();
    const json = JSON.stringify({ state: toPersistedState(state()), version: 6 });
    const elapsed = now() - start;
    console.info(
      `[perf] JSON des Stores bei 20.000 Titeln: ${(json.length / 1024 / 1024).toFixed(1)} MB, ${elapsed.toFixed(0)} ms (ein Schreibvorgang)`,
    );
    expect(elapsed).toBeLessThan(2000);
  });

  it('die virtualisierte Liste rendert nach einem Batch weiter nur ein Fenster', () => {
    const { rerender } = render(<TrackTable tracks={state().tracks} title="Bibliothek" />);
    const rows = () => document.querySelectorAll('tbody tr[draggable]').length;
    expect(rows()).toBeLessThan(80);
    const start = now();
    act(() => {
      applyScanBatch('src_1', batch(0, DEFAULT_BATCH_SIZE));
    });
    rerender(<TrackTable tracks={state().tracks} title="Bibliothek" />);
    const elapsed = now() - start;
    console.info(`[perf] Batch + Neuaufbau der Liste (${EXISTING + DEFAULT_BATCH_SIZE} Titel): ${elapsed.toFixed(0)} ms, ${rows()} Zeilen im DOM`);
    expect(rows()).toBeLessThan(80);
    expect(elapsed).toBeLessThan(1500);
    vi.restoreAllMocks();
  });
});
