import { describe, expect, it, vi } from 'vitest';
import type { CodaTrack } from '../types/music';
import { TidalAdapter } from './tidalAdapter';

const track = (overrides: Partial<CodaTrack> = {}): CodaTrack => ({
  id: 't1',
  isrc: '',
  title: 'Song',
  artist: 'Band',
  album: 'Album',
  durationSec: 180,
  coverUrl: '',
  sources: ['tidal'],
  activeSource: 'tidal',
  sourceIds: { tidal: '77' },
  addedAt: '2026-12-15T00:00:00.000Z',
  ...overrides,
});

describe('TidalAdapter', () => {
  it('kann nur Titel mit Tidal-ID abspielen', () => {
    const adapter = new TidalAdapter(vi.fn());
    expect(adapter.canPlay(track())).toBe(true);
    expect(adapter.canPlay(track({ sourceIds: {} }))).toBe(false);
    expect(adapter.canPlay(track({ sources: ['local'] }))).toBe(false);
  });

  it('öffnet den Titel in Tidal und meldet keine laufende Wiedergabe', async () => {
    const open = vi.fn(async () => undefined);
    const adapter = new TidalAdapter(open);
    await adapter.play(track());
    expect(open).toHaveBeenCalledWith({ kind: 'track', id: '77' });
    expect(adapter.getSnapshot()).toMatchObject({ trackId: null, isPlaying: false });
  });

  it('wirft ohne Tidal-ID, statt etwas zu öffnen', async () => {
    const open = vi.fn(async () => undefined);
    await expect(new TidalAdapter(open).play(track({ sourceIds: {} }))).rejects.toThrow();
    expect(open).not.toHaveBeenCalled();
  });
});
