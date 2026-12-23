import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodaPlaylist, CodaTrack } from '../types/music';
import { createIdbBackend } from './idbBackend';
import { idbClear, idbGet } from './idbKv';
import { createThrottledStorage } from './persistStorage';
import type { PersistedCodaState } from './useCodaStore';

/**
 * Grobe Messung mit fake-indexeddb (Node/jsdom, im Speicher). Echte Werte in WKWebView (WebKit, Platte)
 * weichen ab, meist nach oben; die Zahlen dienen nur der Größenordnung. Geprüft wird nur, dass 6000 Titel
 * und 92 Playlists korrekt und in vernünftiger Zeit geschrieben und gelesen werden.
 */
const TRACKS = 6000;
const PLAYLISTS = 92;

function buildState(): PersistedCodaState {
  const tracks: CodaTrack[] = Array.from({ length: TRACKS }, (_, i) => ({
    id: `trk_${i.toString(36).padStart(6, '0')}_${(i * 2654435761).toString(36)}`,
    isrc: `DEXXX${String(20000000 + i)}`,
    title: `Titel Nummer ${i} mit etwas längerem Namen`,
    artist: `Künstler ${i % 700}`,
    album: `Album ${i % 900} (Deluxe Edition)`,
    albumArtist: `Künstler ${i % 700}`,
    trackNumber: (i % 18) + 1,
    discNumber: 1,
    year: 1970 + (i % 55),
    durationSec: 120 + (i % 240),
    coverUrl: `https://i.scdn.co/image/ab67616d0000b273${(i * 7919).toString(16).padStart(24, '0')}`,
    sources: i % 3 === 0 ? ['local'] : ['spotify'],
    activeSource: i % 3 === 0 ? 'local' : 'spotify',
    addedAt: '2026-01-01T00:00:00.000Z',
  })) as CodaTrack[];
  const playlists: CodaPlaylist[] = Array.from({ length: PLAYLISTS }, (_, p) => ({
    id: `pl_${p}`,
    name: `Playlist ${p}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    trackIds: Array.from({ length: 150 }, (_, k) => tracks[(p * 61 + k * 37) % TRACKS].id),
  })) as CodaPlaylist[];
  return {
    currentTrack: tracks[0],
    progressSec: 12,
    volume: 0.8,
    tracks,
    playlists,
    folders: [],
    localSources: [],
    sourceFilter: 'all',
    shelfAlbumKeys: [],
    artistEdits: {},
    queue: [],
    contextIds: tracks.slice(0, 200).map((t) => t.id),
    anchorId: tracks[0].id,
    shuffle: false,
    repeat: 'off',
  };
}

const ms = (since: number) => Math.round((performance.now() - since) * 10) / 10;

beforeEach(async () => {
  await idbClear();
  localStorage.clear();
});

describe('Größe und Dauer bei 6000 Titeln / 92 Playlists (grobe Zahl, fake-indexeddb)', () => {
  it('schreibt und liest den Bestand korrekt', async () => {
    const state = buildState();
    const storage = createThrottledStorage<PersistedCodaState>({
      throttledKey: 'progressSec',
      backend: createIdbBackend(),
    });
    await storage.getItem('perf');

    let t = performance.now();
    const json = JSON.stringify({ state, version: 6 });
    const stringifyMs = ms(t);
    const sizeMiB = json.length / (1024 * 1024);

    const writeRuns: number[] = [];
    for (let run = 0; run < 5; run += 1) {
      t = performance.now();
      storage.setItem('perf', { state: { ...state, tracks: [...state.tracks] }, version: 6 }); // inhaltlich neu
      await storage.flush();
      writeRuns.push(ms(t));
    }

    t = performance.now();
    const raw = await idbGet('perf');
    const readMs = ms(t);
    t = performance.now();
    const parsed = JSON.parse(raw ?? 'null') as { state: PersistedCodaState };
    const parseMs = ms(t);

    const median = [...writeRuns].sort((a, b) => a - b)[Math.floor(writeRuns.length / 2)];
    console.info(
      `[Messung] ${TRACKS} Titel / ${PLAYLISTS} Playlists: JSON ${sizeMiB.toFixed(2)} MiB ` +
        `(${json.length} Zeichen); stringify ${stringifyMs} ms; Schreiben gesamt (stringify + IDB-Commit) ` +
        `Median ${median} ms (Läufe ${writeRuns.join(', ')}); Lesen ${readMs} ms; JSON.parse ${parseMs} ms`,
    );

    expect(raw).toBe(json); // byte-genau zurückgelesen
    expect(parsed.state.tracks).toHaveLength(TRACKS);
    expect(parsed.state.playlists).toHaveLength(PLAYLISTS);
    expect(parsed.state.playlists[91].trackIds).toHaveLength(150);
    // Grobe Obergrenzen, nur gegen Ausreißer (Messwerte siehe Konsole).
    expect(median).toBeLessThan(5000);
    expect(sizeMiB).toBeGreaterThan(1);
  });

  it('Drosselung: 20 Minuten Wiedergabe (4 Ticks/s) erzeugen nur etwa 240 statt 4800 Schreibvorgänge', async () => {
    vi.useFakeTimers();
    try {
      const writes = vi.fn(async () => undefined);
      const storage = createThrottledStorage<{ items: number[]; progressSec: number }>({
        throttledKey: 'progressSec',
        backend: { read: async () => null, write: writes, remove: async () => undefined },
      });
      await storage.getItem('k');
      const items = [1, 2, 3];
      storage.setItem('k', { state: { items, progressSec: 0 }, version: 6 });
      const ticks = 20 * 60 * 4;
      for (let i = 1; i <= ticks; i += 1) {
        await vi.advanceTimersByTimeAsync(250);
        storage.setItem('k', { state: { items, progressSec: i / 4 }, version: 6 });
      }
      expect(writes.mock.calls.length).toBeLessThanOrEqual(241);
      expect(writes.mock.calls.length).toBeGreaterThanOrEqual(239);
    } finally {
      vi.useRealTimers();
    }
  });
});
