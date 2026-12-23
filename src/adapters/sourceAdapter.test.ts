import { describe, expect, it } from 'vitest';
import { makeTrack } from '../test/fixtures';
import { StubAudioAdapter, getAdapterForSource, registerAdapter } from './sourceAdapter';

function clock(start = 0) {
  let t = start;
  return { now: () => t, advanceSec: (sec: number) => (t += sec * 1000) };
}

describe('StubAudioAdapter', () => {
  const track = makeTrack('a', { durationSec: 100 });

  it('lässt die Position nur während der Wiedergabe laufen', async () => {
    const c = clock();
    const adapter = new StubAudioAdapter('local', c.now);
    await adapter.play(track);
    c.advanceSec(10);
    expect(adapter.getSnapshot()).toMatchObject({ trackId: 'a', isPlaying: true, positionSec: 10 });
    adapter.pause();
    c.advanceSec(30);
    expect(adapter.getSnapshot()).toMatchObject({ isPlaying: false, positionSec: 10 });
    await adapter.resume();
    c.advanceSec(5);
    expect(adapter.getSnapshot().positionSec).toBe(15);
  });

  it('seek springt und clampt auf die Titellänge', async () => {
    const c = clock();
    const adapter = new StubAudioAdapter('local', c.now);
    await adapter.play(track);
    adapter.seek(40);
    c.advanceSec(2);
    expect(adapter.getSnapshot().positionSec).toBe(42);
    adapter.seek(9999);
    expect(adapter.getSnapshot().positionSec).toBe(100);
    adapter.seek(-5);
    expect(adapter.getSnapshot().positionSec).toBe(0);
  });

  it('stoppt am Titelende', async () => {
    const c = clock();
    const adapter = new StubAudioAdapter('local', c.now);
    await adapter.play(track);
    c.advanceSec(500);
    expect(adapter.getSnapshot().positionSec).toBe(100);
  });

  it('stop setzt zurück', async () => {
    const adapter = new StubAudioAdapter('local');
    await adapter.play(track);
    adapter.stop();
    expect(adapter.getSnapshot()).toMatchObject({ trackId: null, isPlaying: false, positionSec: 0 });
  });

  it('lehnt Tracks ohne passende Quelle ab', async () => {
    const adapter = new StubAudioAdapter('spotify');
    expect(adapter.canPlay(track)).toBe(false);
    await expect(adapter.play(track)).rejects.toThrow();
  });

  it('clampt die Lautstärke', () => {
    const adapter = new StubAudioAdapter('local');
    adapter.setVolume(3);
    expect(adapter.getSnapshot().volume).toBe(1);
    adapter.setVolume(-1);
    expect(adapter.getSnapshot().volume).toBe(0);
  });
});

describe('Adapter-Registry', () => {
  it('liefert pro Quelle einen Adapter und erlaubt das Ersetzen', () => {
    const original = getAdapterForSource('spotify');
    const replacement = new StubAudioAdapter('spotify');
    registerAdapter(replacement);
    expect(getAdapterForSource('spotify')).toBe(replacement);
    registerAdapter(original);
    expect(getAdapterForSource('local').source).toBe('local');
  });
});
