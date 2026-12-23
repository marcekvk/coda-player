import { describe, expect, it } from 'vitest';
import { makeTrack } from '../test/fixtures';
import { DEFAULT_QUEUE_FILL_SIZE, QUEUE_FILL_SIZES, pickFillTrackIds } from './queueFill';

const tracks = Array.from({ length: 40 }, (_, i) => makeTrack(`t${i}`));

describe('pickFillTrackIds', () => {
  it('liefert genau count Titel, wenn genug da sind (10, 25, 50 sind die Auswahl, Standard 25)', () => {
    expect([...QUEUE_FILL_SIZES]).toEqual([10, 25, 50]);
    expect(DEFAULT_QUEUE_FILL_SIZE).toBe(25);
    expect(pickFillTrackIds({ tracks, count: 10, seed: 1 })).toHaveLength(10);
    expect(pickFillTrackIds({ tracks, count: 25, seed: 1 })).toHaveLength(25);
  });

  it('bei zu wenigen Titeln: alle passenden, nicht mehr', () => {
    expect(pickFillTrackIds({ tracks, count: 50, seed: 1 })).toHaveLength(40);
    expect(pickFillTrackIds({ tracks: [], count: 10, seed: 1 })).toEqual([]);
    expect(pickFillTrackIds({ tracks, count: 0, seed: 1 })).toEqual([]);
  });

  it('keine Dubletten (auch bei doppelten Titeln im Eingabe-Array)', () => {
    const ids = pickFillTrackIds({ tracks: [...tracks, ...tracks], count: 50, seed: 7 });
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(40);
  });

  it('nichts aus "exclude" (bereits in der Warteschlange, laufender Titel)', () => {
    const exclude = new Set(['t0', 't1', 't2']);
    const ids = pickFillTrackIds({ tracks, count: 50, exclude, seed: 3 });
    expect(ids).toHaveLength(37);
    expect(ids.some((id) => exclude.has(id))).toBe(false);
  });

  it('keine Titel ohne abspielbare Datei (missing)', () => {
    const withMissing = tracks.map((track, i) => (i % 2 === 0 ? { ...track, missing: true } : track));
    const ids = pickFillTrackIds({ tracks: withMissing, count: 50, seed: 3 });
    expect(ids).toHaveLength(20);
    expect(ids.every((id) => Number(id.slice(1)) % 2 === 1)).toBe(true);
  });

  it('respektiert den Quellenfilter (gleiche Logik wie die Kollektion); "all" schränkt nicht ein', () => {
    const mixed = tracks.map((track, i) =>
      i < 5 ? { ...track, sources: ['spotify' as const], activeSource: 'spotify' as const } : track,
    );
    const spotify = pickFillTrackIds({ tracks: mixed, count: 50, sourceFilter: 'spotify', seed: 1 });
    expect(spotify.sort()).toEqual(['t0', 't1', 't2', 't3', 't4']);
    expect(pickFillTrackIds({ tracks: mixed, count: 50, sourceFilter: 'local', seed: 1 })).toHaveLength(35);
    expect(pickFillTrackIds({ tracks: mixed, count: 50, sourceFilter: 'all', seed: 1 })).toHaveLength(40);
    expect(pickFillTrackIds({ tracks: mixed, count: 50, sourceFilter: 'apple', seed: 1 })).toEqual([]);
  });

  it('seed-fähig: gleicher Seed = gleiche Auswahl, anderer Seed = (fast sicher) andere', () => {
    const a = pickFillTrackIds({ tracks, count: 10, seed: 42 });
    expect(pickFillTrackIds({ tracks, count: 10, seed: 42 })).toEqual(a);
    expect(pickFillTrackIds({ tracks, count: 10, seed: 43 })).not.toEqual(a);
  });

  it('ändert das Eingabe-Array nicht', () => {
    const copy = [...tracks];
    pickFillTrackIds({ tracks, count: 10, seed: 5 });
    expect(tracks).toEqual(copy);
  });
});
