import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StubAudioAdapter } from '../adapters/sourceAdapter';
import type { AudioSourceAdapter } from '../adapters/sourceAdapter';
import { makeTrack, resetStore } from '../test/fixtures';
import { useCodaStore } from '../store/useCodaStore';
import { createAudioBridge } from './useAudioBridge';
import type { AudioBridge } from './useAudioBridge';

const a = makeTrack('a', { durationSec: 2 });
const b = makeTrack('b', { durationSec: 2 });
const state = () => useCodaStore.getState();

describe('createAudioBridge', () => {
  let bridge: AudioBridge;
  let adapter: StubAudioAdapter;

  beforeEach(() => {
    vi.useFakeTimers();
    resetStore([a, b]);
    adapter = new StubAudioAdapter('local');
    bridge = createAudioBridge(useCodaStore, { getAdapter: () => adapter, tickMs: 250 });
  });

  afterEach(() => {
    bridge.dispose();
    vi.useRealTimers();
  });

  it('startet die Wiedergabe und schreibt die Position zurück in den Store', async () => {
    state().play(a, ['a', 'b']);
    await vi.advanceTimersByTimeAsync(1100);
    expect(adapter.getSnapshot()).toMatchObject({ trackId: 'a', isPlaying: true });
    expect(state().progressSec).toBeGreaterThan(0.5);
    expect(state().progressSec).toBeLessThanOrEqual(2);
  });

  it('pausiert nach dem Öffnen in einer fremden App und öffnet beim nächsten Play erneut', async () => {
    Object.assign(adapter, { playsExternally: true });
    const play = vi.spyOn(adapter, 'play');
    state().play(a, ['a', 'b']);
    await vi.advanceTimersByTimeAsync(3000);
    expect(state().isPlaying).toBe(false);
    expect(state().currentTrack?.id).toBe('a');
    expect(play).toHaveBeenCalledTimes(1);
    state().togglePlay();
    await vi.advanceTimersByTimeAsync(10);
    expect(play).toHaveBeenCalledTimes(2);
    expect(state().isPlaying).toBe(false);
  });

  it('pausiert und setzt den Adapter fort', async () => {
    state().play(a, ['a', 'b']);
    await vi.advanceTimersByTimeAsync(500);
    state().pause();
    expect(adapter.getSnapshot().isPlaying).toBe(false);
    state().togglePlay();
    await vi.advanceTimersByTimeAsync(10);
    expect(adapter.getSnapshot().isPlaying).toBe(true);
  });

  it('wechselt am Titelende automatisch zum nächsten Titel', async () => {
    state().play(a, ['a', 'b']);
    await vi.advanceTimersByTimeAsync(2500);
    expect(state().currentTrack?.id).toBe('b');
    expect(state().isPlaying).toBe(true);
    expect(adapter.getSnapshot().trackId).toBe('b');
  });

  it('pausiert am Ende der Liste', async () => {
    state().play(b, ['a', 'b']);
    await vi.advanceTimersByTimeAsync(2500);
    expect(state().currentTrack?.id).toBe('b');
    expect(state().isPlaying).toBe(false);
  });

  it('spielt bei "Titel wiederholen" denselben Titel erneut', async () => {
    useCodaStore.setState({ repeat: 'one' });
    state().play(a, ['a', 'b']);
    await vi.advanceTimersByTimeAsync(2600);
    expect(state().currentTrack?.id).toBe('a');
    expect(state().isPlaying).toBe(true);
    expect(adapter.getSnapshot().isPlaying).toBe(true);
    expect(state().progressSec).toBeLessThan(1.5);
  });

  it('wiederholt bei "alle" mit nur einem Titel (Adapter wird neu gestartet)', async () => {
    useCodaStore.setState({ repeat: 'all' });
    state().play(a, ['a']);
    await vi.advanceTimersByTimeAsync(2600);
    expect(state().currentTrack?.id).toBe('a');
    expect(adapter.getSnapshot().isPlaying).toBe(true);
    expect(state().progressSec).toBeLessThan(1.5);
  });

  it('spielt eingereihte Titel nach dem aktuellen', async () => {
    state().play(a, ['a']);
    state().addToQueue('b');
    await vi.advanceTimersByTimeAsync(2500);
    expect(state().currentTrack?.id).toBe('b');
    expect(state().queue).toEqual([]);
  });

  it('übernimmt Lautstärke-Änderungen', () => {
    state().play(a);
    state().setVolume(0.3);
    expect(adapter.getSnapshot().volume).toBe(0.3);
  });

  it('meldet Fehler des Adapters im Store und pausiert', async () => {
    bridge.dispose();
    const failing: AudioSourceAdapter = Object.assign(new StubAudioAdapter('local'), {
      play: () => Promise.reject(new Error('Datei fehlt')),
    });
    bridge = createAudioBridge(useCodaStore, { getAdapter: () => failing, tickMs: 250 });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    state().play(a);
    await vi.advanceTimersByTimeAsync(10);
    expect(state().isPlaying).toBe(false);
    expect(state().playbackError).toBe('Datei fehlt');
  });
});
