import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyScanBatch, markFilesMissing } from '../localSources/localLibrary';
import { useCodaStore } from '../store/useCodaStore';
import { resetStore } from '../test/fixtures';
import { ROOT, fakeBridge, installBridge, makeSource, resetBridge, resetLocalSources, scanned, setTauri } from '../test/localSources';
import type { CodaTrack } from '../types/music';
import { LocalFileAdapter } from './localFileAdapter';

class FakeAudio {
  static instances: FakeAudio[] = [];
  static playError: Error | null = null;
  src = '';
  preload = '';
  volume = 1;
  paused = true;
  currentTime = 0;
  duration = 200;
  constructor() {
    FakeAudio.instances.push(this);
  }
  addEventListener() {}
  removeAttribute(name: string) {
    if (name === 'src') this.src = '';
  }
  load() {}
  pause() {
    this.paused = true;
  }
  async play() {
    if (FakeAudio.playError) {
      throw FakeAudio.playError;
    }
    this.paused = false;
  }
}

const state = () => useCodaStore.getState();
const PATH = `${ROOT}/Künstler/Album/01 Lied.m4a`;

function pathTrack(overrides: Partial<CodaTrack> = {}): CodaTrack {
  applyScanBatch('src_1', [scanned(PATH, { title: 'Lied', durationSec: 180 })]);
  return { ...state().tracks[0], ...overrides };
}

beforeEach(() => {
  FakeAudio.instances = [];
  FakeAudio.playError = null;
  vi.stubGlobal('Audio', FakeAudio);
  resetStore();
  resetLocalSources([makeSource()]);
  setTauri(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetBridge();
});

describe('LocalFileAdapter: Titel aus Ordner-Quellen', () => {
  it('spielt direkt vom Dateipfad über das Protokoll coda-media, ohne die Datei zu laden', async () => {
    const bridge = fakeBridge();
    installBridge(bridge);
    const createObjectURL = vi.fn(() => 'blob:x');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const adapter = new LocalFileAdapter();
    await adapter.play(pathTrack());
    expect(FakeAudio.instances[0].src).toBe(`coda-media://localhost/${encodeURIComponent(PATH)}`);
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(bridge.fileStatus).not.toHaveBeenCalled(); // der Normalfall braucht keine Vorabprüfung
    expect(adapter.getSnapshot()).toMatchObject({ trackId: state().tracks[0].id, isPlaying: true });
    adapter.stop();
  });

  it('zeigt eine verständliche Meldung, wenn der Titel als fehlend markiert und die Datei weg ist', async () => {
    const bridge = fakeBridge();
    bridge.fileStatus.mockResolvedValue('missing');
    installBridge(bridge);
    pathTrack();
    markFilesMissing([PATH]);
    const adapter = new LocalFileAdapter();
    await expect(adapter.play(state().tracks[0])).rejects.toThrow(/Datei zu „Lied“ wurde nicht gefunden/);
    expect(FakeAudio.instances).toHaveLength(0);
  });

  it('hebt "Datei fehlt" auf und spielt, wenn die Datei wieder da ist', async () => {
    const bridge = fakeBridge();
    bridge.fileStatus.mockResolvedValue('ok');
    installBridge(bridge);
    pathTrack();
    markFilesMissing([PATH]);
    const adapter = new LocalFileAdapter();
    await adapter.play(state().tracks[0]);
    expect(state().tracks[0].missing).toBeUndefined();
    expect(FakeAudio.instances[0].paused).toBe(false);
    adapter.stop();
  });

  it('erkennt beim Abspielfehler, dass die Datei inzwischen fehlt, und markiert den Titel', async () => {
    const bridge = fakeBridge();
    bridge.fileStatus.mockResolvedValue('missing');
    installBridge(bridge);
    FakeAudio.playError = new DOMException('nicht lesbar', 'NotSupportedError');
    const adapter = new LocalFileAdapter();
    await expect(adapter.play(pathTrack())).rejects.toThrow(/wurde nicht gefunden/);
    expect(state().tracks[0].missing).toBe(true);
  });

  it('meldet bei vorhandener, aber nicht abspielbarer Datei das Format', async () => {
    installBridge(fakeBridge());
    FakeAudio.playError = new DOMException('nicht lesbar', 'NotSupportedError');
    const adapter = new LocalFileAdapter();
    await expect(adapter.play(pathTrack())).rejects.toThrow(/nicht abgespielt werden/);
    expect(state().tracks[0].missing).toBeUndefined();
  });

  it('meldet fehlende Freigabe des Ordners', async () => {
    const bridge = fakeBridge();
    bridge.fileStatus.mockResolvedValue('denied');
    installBridge(bridge);
    FakeAudio.playError = new DOMException('nicht lesbar', 'NotSupportedError');
    const adapter = new LocalFileAdapter();
    await expect(adapter.play(pathTrack())).rejects.toThrow(/keinen Zugriff mehr/);
  });

  it('ein vom Browser blockierter Start ist kein Dateifehler', async () => {
    const bridge = fakeBridge();
    installBridge(bridge);
    FakeAudio.playError = new DOMException('blockiert', 'NotAllowedError');
    const adapter = new LocalFileAdapter();
    await expect(adapter.play(pathTrack())).rejects.toThrow(/blockiert/);
    expect(bridge.fileStatus).not.toHaveBeenCalled();
  });

  it('im Browser lässt sich ein Ordner-Titel nicht abspielen und sagt warum', async () => {
    setTauri(false);
    installBridge(fakeBridge());
    const adapter = new LocalFileAdapter();
    await expect(adapter.play(pathTrack())).rejects.toThrow(/nur in der Coda-App/);
  });

  it('Titel ohne Pfad (Browser-Import) nutzen weiter die IndexedDB-Datei', async () => {
    const adapter = new LocalFileAdapter();
    await expect(adapter.play({ ...pathTrack(), localPath: undefined })).rejects.toThrow(/keine lokale Datei/);
  });
});
