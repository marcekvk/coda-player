import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setTauri } from '../test/localSources';

const invokeMock = vi.fn();
class FakeChannel<T> {
  onmessage: (message: T) => void = () => undefined;
  static last: FakeChannel<unknown> | null = null;
  constructor() {
    FakeChannel.last = this as FakeChannel<unknown>;
  }
}
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
  Channel: FakeChannel,
}));

const { LocalBridgeError, MEDIA_PROTOCOL, audioUrl, coverFileUrl, mediaUrl, tauriLocalBridge } = await import(
  './tauriLocal'
);

beforeEach(() => {
  invokeMock.mockReset();
  FakeChannel.last = null;
});

afterEach(() => setTauri(false));

describe('tauriLocalBridge', () => {
  it('ruft die Rust-Befehle mit den erwarteten Argumenten auf', async () => {
    invokeMock.mockResolvedValue(undefined);
    await tauriLocalBridge.pickFolder('Titel');
    await tauriLocalBridge.forgetRoot('/a');
    await tauriLocalBridge.listRoots();
    await tauriLocalBridge.fileStatus('/a/b.mp3');
    await tauriLocalBridge.cancelScan('scan_1');
    expect(invokeMock.mock.calls).toEqual([
      ['local_pick_folder', { title: 'Titel' }],
      ['local_forget_root', { path: '/a' }],
      ['local_list_roots', undefined],
      ['local_file_status', { path: '/a/b.mp3' }],
      ['local_scan_cancel', { scanId: 'scan_1' }],
    ]);
  });

  it('startet den Scan mit Channel und leitet dessen Ereignisse weiter', async () => {
    invokeMock.mockResolvedValue({ cancelled: false });
    const events: unknown[] = [];
    const known = [{ path: '/a.mp3', size: 1, mtimeMs: 2, missing: false }];
    await tauriLocalBridge.scan({ scanId: 's', root: '/r', known, force: false, onEvent: (e) => events.push(e) });
    const [command, args] = invokeMock.mock.calls[0];
    expect(command).toBe('local_scan');
    expect(args).toMatchObject({ scanId: 's', root: '/r', known, force: false });
    expect(args.onEvent).toBe(FakeChannel.last);
    FakeChannel.last?.onmessage({ type: 'progress', scanned: 1 });
    expect(events).toEqual([{ type: 'progress', scanned: 1 }]);
  });

  it('macht aus Rust-Fehlertexten einen LocalBridgeError mit Code', async () => {
    invokeMock.mockRejectedValue('scan_busy');
    await expect(tauriLocalBridge.cancelScan('x')).rejects.toMatchObject({ code: 'scan_busy' });
    invokeMock.mockRejectedValue(new Error('kaputt'));
    const error = await tauriLocalBridge.listRoots().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LocalBridgeError);
    expect((error as InstanceType<typeof LocalBridgeError>).code).toBe('kaputt');
  });
});

describe('Medien-URLs', () => {
  it('nutzt convertFileSrc der Tauri-Laufzeit mit dem Protokoll coda-media', () => {
    const convert = vi.fn((path: string, protocol: string) => `${protocol}://localhost/${encodeURIComponent(path)}`);
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: { convertFileSrc: convert }, configurable: true });
    expect(MEDIA_PROTOCOL).toBe('coda-media');
    expect(audioUrl('/Users/a/Musik/Ä & Ö.mp3')).toBe(
      'coda-media://localhost/%2FUsers%2Fa%2FMusik%2F%C3%84%20%26%20%C3%96.mp3',
    );
    expect(convert).toHaveBeenCalledWith('/Users/a/Musik/Ä & Ö.mp3', 'coda-media');
    expect(coverFileUrl('abc.jpg')).toBe('coda-media://localhost/c%2Fabc.jpg');
  });

  it('hat einen eigenen Rückfall ohne Laufzeit', () => {
    expect(mediaUrl('/a b.mp3')).toBe('coda-media://localhost/%2Fa%20b.mp3');
  });
});
