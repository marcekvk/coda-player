import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalFileAdapter } from '../adapters/localFileAdapter';
import { StubAudioAdapter } from '../adapters/sourceAdapter';
import type { AudioSourceAdapter } from '../adapters/sourceAdapter';
import { makeTrack, resetStore } from '../test/fixtures';
import { useCodaStore } from '../store/useCodaStore';
import { createAudioBridge } from './useAudioBridge';
import type { AudioBridge } from './useAudioBridge';

vi.mock('../adapters/localFileStore', () => ({
  loadLocalFile: vi.fn(async () => new Blob(['x'], { type: 'audio/mpeg' })),
}));

/**
 * Minimales HTMLAudioElement: Position läuft mit der (Fake-)Uhr, am Ende der Datei wird
 * `ended` gefeuert. `fileDurationSec` darf von `track.durationSec` abweichen (Metadaten-Dauer
 * ist aufgerundet bzw. ungenau).
 */
let fileDurationSec = 2;
const created: FakeAudio[] = [];

class FakeAudio extends EventTarget {
  paused = true;
  volume = 1;
  preload = '';
  src = '';
  private base = 0;
  private startedAt = 0;
  private endTimer: ReturnType<typeof setTimeout> | null = null;
  duration = fileDurationSec;

  constructor() {
    super();
    created.push(this);
  }

  get currentTime(): number {
    if (this.paused) {
      return this.base;
    }
    return Math.min(this.duration, this.base + (Date.now() - this.startedAt) / 1000);
  }

  set currentTime(value: number) {
    this.base = value;
    this.startedAt = Date.now();
    if (!this.paused) {
      this.scheduleEnd();
    }
  }

  async play(): Promise<void> {
    this.paused = false;
    this.startedAt = Date.now();
    this.scheduleEnd();
  }

  pause(): void {
    this.base = this.currentTime;
    this.paused = true;
    this.clearEnd();
  }

  load(): void {
    this.clearEnd();
  }

  removeAttribute(): void {
    this.src = '';
  }

  private clearEnd() {
    if (this.endTimer) {
      clearTimeout(this.endTimer);
      this.endTimer = null;
    }
  }

  private scheduleEnd() {
    this.clearEnd();
    this.endTimer = setTimeout(() => {
      this.base = this.duration;
      this.paused = true;
      this.dispatchEvent(new Event('ended'));
    }, (this.duration - this.base) * 1000);
  }
}

const a = makeTrack('a', { durationSec: 2 });
const b = makeTrack('b', { durationSec: 2 });
const c = makeTrack('c', { durationSec: 2 });
const d = makeTrack('d', { durationSec: 2 });
const state = () => useCodaStore.getState();

describe('Bridge mit echtem LocalFileAdapter und Warteschlange', () => {
  let bridge: AudioBridge;

  beforeEach(() => {
    vi.useFakeTimers();
    created.length = 0;
    fileDurationSec = 2;
    vi.stubGlobal('Audio', FakeAudio);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
    resetStore([a, b, c, d]);
    const adapter = new LocalFileAdapter();
    bridge = createAudioBridge(useCodaStore, { getAdapter: () => adapter, tickMs: 250 });
  });

  afterEach(() => {
    bridge.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('spielt eine Warteschlange mit 3 Titeln hintereinander (Titel 1 -> 2 -> 3 -> 4)', async () => {
    state().play(a, ['a']);
    state().addToQueue('b');
    state().addToQueue('c');
    state().addToQueue('d');

    await vi.advanceTimersByTimeAsync(2600);
    expect(state().currentTrack?.id).toBe('b');
    expect(state().isPlaying).toBe(true);
    expect(created[created.length - 1]?.paused).toBe(false);

    await vi.advanceTimersByTimeAsync(2600);
    expect(state().currentTrack?.id).toBe('c');
    expect(state().isPlaying).toBe(true);
    expect(created[created.length - 1]?.paused).toBe(false);

    await vi.advanceTimersByTimeAsync(2600);
    expect(state().currentTrack?.id).toBe('d');
    expect(state().isPlaying).toBe(true);
    expect(created[created.length - 1]?.paused).toBe(false);
    expect(state().queue).toEqual([]);

    await vi.advanceTimersByTimeAsync(2600);
    expect(state().isPlaying).toBe(false);
  });

  it('erkennt das Ende auch, wenn die Datei kürzer ist als die gespeicherte Dauer', async () => {
    fileDurationSec = 1.4; // gespeichert: 2 s (aufgerundet/ungenau)
    state().play(a, ['a']);
    state().addToQueue('b');
    await vi.advanceTimersByTimeAsync(2000);
    expect(state().currentTrack?.id).toBe('b');
    expect(state().isPlaying).toBe(true);
  });

  it('erkennt das Ende auch, wenn die Datei länger ist als die gespeicherte Dauer', async () => {
    fileDurationSec = 3; // gespeichert: 2 s
    state().play(a, ['a']);
    state().addToQueue('b');
    await vi.advanceTimersByTimeAsync(2600);
    expect(state().currentTrack?.id).toBe('b');
    expect(state().isPlaying).toBe(true);
  });

  it('spielt die Warteschlange, nachdem Kontext-Titel liefen, und danach den Kontext weiter', async () => {
    state().play(a, ['a', 'b']);
    state().addToQueue('c');
    state().addToQueue('d');
    await vi.advanceTimersByTimeAsync(2600);
    expect(state().currentTrack?.id).toBe('c');
    await vi.advanceTimersByTimeAsync(2600);
    expect(state().currentTrack?.id).toBe('d');
    await vi.advanceTimersByTimeAsync(2600);
    expect(state().currentTrack?.id).toBe('b');
    expect(state().isPlaying).toBe(true);
  });
});

describe('Bridge mit Stub-Adapter und Warteschlange', () => {
  let bridge: AudioBridge;
  let adapter: StubAudioAdapter;

  beforeEach(() => {
    vi.useFakeTimers();
    resetStore([a, b, c, d]);
    adapter = new StubAudioAdapter('local');
    bridge = createAudioBridge(useCodaStore, {
      getAdapter: () => adapter as AudioSourceAdapter,
      tickMs: 250,
    });
  });

  afterEach(() => {
    bridge.dispose();
    vi.useRealTimers();
  });

  it('Titel 1 endet -> Titel 2 aus der Warteschlange startet, danach Titel 3', async () => {
    state().play(a, ['a']);
    state().addToQueue('b');
    state().addToQueue('c');
    await vi.advanceTimersByTimeAsync(2500);
    expect(state().currentTrack?.id).toBe('b');
    expect(adapter.getSnapshot()).toMatchObject({ trackId: 'b', isPlaying: true });
    await vi.advanceTimersByTimeAsync(2500);
    expect(state().currentTrack?.id).toBe('c');
    expect(adapter.getSnapshot()).toMatchObject({ trackId: 'c', isPlaying: true });
  });

  it('leere Warteschlange und Kontextende -> Wiedergabe stoppt', async () => {
    state().play(a, ['a']);
    await vi.advanceTimersByTimeAsync(2500);
    expect(state().currentTrack?.id).toBe('a');
    expect(state().isPlaying).toBe(false);
    expect(adapter.getSnapshot().isPlaying).toBe(false);
  });
});

describe('Bridge bei erschöpftem Speicher-Kontingent (Regression)', () => {
  let bridge: AudioBridge;
  let adapter: StubAudioAdapter;

  beforeEach(() => {
    vi.useFakeTimers();
    resetStore([a, b, c]);
    adapter = new StubAudioAdapter('local');
    bridge = createAudioBridge(useCodaStore, {
      getAdapter: () => adapter as AudioSourceAdapter,
      tickMs: 250,
    });
  });

  afterEach(() => {
    bridge.dispose();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('spielt die Warteschlange weiter, obwohl jedes Schreiben nach IndexedDB einen QuotaExceededError wirft', async () => {
    state().play(a, ['a']);
    state().addToQueue('b');
    state().addToQueue('c');
    // Ab jetzt ist das Kontingent voll: jedes Persistieren des Stores schlägt fehl.
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await vi.advanceTimersByTimeAsync(2600);
    expect(state().currentTrack?.id).toBe('b');
    expect(state().isPlaying).toBe(true);
    await vi.advanceTimersByTimeAsync(2600);
    expect(state().currentTrack?.id).toBe('c');
    expect(state().isPlaying).toBe(true);
    expect(put).toHaveBeenCalled(); // das Persistieren wurde tatsächlich versucht und ist gescheitert
  });
});
