import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ALWAYS_ON_TOP_STORAGE_KEY, useMiniMode } from './useMiniMode';
import * as windowApi from './window';

vi.mock('./window', () => ({
  enterMiniWindow: vi.fn(async () => true),
  exitMiniWindow: vi.fn(async () => true),
  setWindowAlwaysOnTop: vi.fn(async () => undefined),
}));

const enterMock = vi.mocked(windowApi.enterMiniWindow);
const exitMock = vi.mocked(windowApi.exitMiniWindow);
const topMock = vi.mocked(windowApi.setWindowAlwaysOnTop);

function setTauri(on: boolean): void {
  if (on) {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
  } else {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  enterMock.mockResolvedValue(true);
  localStorage.clear();
  useMiniMode.setState({ mini: false, busy: false, alwaysOnTop: false });
  setTauri(true);
});

describe('useMiniMode', () => {
  it('bietet den Mini-Modus im Browser nicht an', async () => {
    setTauri(false);
    await useMiniMode.getState().enter();
    expect(enterMock).not.toHaveBeenCalled();
    expect(useMiniMode.getState().mini).toBe(false);
  });

  it('wechselt hin und zurück', async () => {
    await useMiniMode.getState().enter();
    expect(useMiniMode.getState().mini).toBe(true);
    expect(enterMock).toHaveBeenCalledWith({ alwaysOnTop: false });
    await useMiniMode.getState().exit();
    expect(useMiniMode.getState().mini).toBe(false);
    expect(exitMock).toHaveBeenCalledTimes(1);
    expect(exitMock).toHaveBeenCalledWith({ alwaysOnTop: false });
  });

  it('bleibt in der Vollansicht, wenn das Verkleinern fehlschlägt', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    enterMock.mockRejectedValueOnce(new Error('denied'));
    await useMiniMode.getState().enter();
    expect(useMiniMode.getState().mini).toBe(false);
    expect(useMiniMode.getState().busy).toBe(false);
    warn.mockRestore();
  });

  it('verlässt den Mini-Modus auch dann, wenn die Wiederherstellung fehlschlägt', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await useMiniMode.getState().enter();
    exitMock.mockRejectedValueOnce(new Error('denied'));
    await useMiniMode.getState().exit();
    expect(useMiniMode.getState().mini).toBe(false);
    warn.mockRestore();
  });

  it('ignoriert eine zweite Umschaltung während eines Wechsels', async () => {
    const first = useMiniMode.getState().enter();
    await useMiniMode.getState().enter();
    await first;
    expect(enterMock).toHaveBeenCalledTimes(1);
  });

  it('merkt "Immer im Vordergrund" und wendet es global an, auch in der Vollansicht', async () => {
    expect(useMiniMode.getState().mini).toBe(false);
    await useMiniMode.getState().toggleAlwaysOnTop();
    expect(useMiniMode.getState().alwaysOnTop).toBe(true);
    expect(localStorage.getItem(ALWAYS_ON_TOP_STORAGE_KEY)).toBe('1');
    expect(topMock).toHaveBeenLastCalledWith(true);

    await useMiniMode.getState().enter();
    expect(enterMock).toHaveBeenLastCalledWith({ alwaysOnTop: true });
    await useMiniMode.getState().toggleAlwaysOnTop();
    expect(topMock).toHaveBeenLastCalledWith(false);
    expect(localStorage.getItem(ALWAYS_ON_TOP_STORAGE_KEY)).toBe('0');
  });

  it('behält den Pin beim Verlassen des Mini-Modus', async () => {
    await useMiniMode.getState().toggleAlwaysOnTop();
    await useMiniMode.getState().enter();
    await useMiniMode.getState().exit();
    expect(exitMock).toHaveBeenCalledWith({ alwaysOnTop: true });
    expect(useMiniMode.getState().alwaysOnTop).toBe(true);
  });

  it('wendet die gemerkte Einstellung beim Start an, nur in der App', async () => {
    useMiniMode.setState({ alwaysOnTop: true });
    await useMiniMode.getState().applyAlwaysOnTop();
    expect(topMock).toHaveBeenCalledWith(true);

    topMock.mockClear();
    setTauri(false);
    await useMiniMode.getState().applyAlwaysOnTop();
    expect(topMock).not.toHaveBeenCalled();
  });
});
