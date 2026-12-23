import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FULL_MIN_SIZE,
  MINI_DEFAULT_SIZE,
  MINI_MIN_SIZE,
  MINI_WINDOW_STORAGE_KEY,
  enterMiniWindow,
  exitMiniWindow,
  loadMiniRect,
  resetWindowState,
  setWindowAlwaysOnTop,
} from './window';

// Fensterzustand der Attrappe (logische Pixel, Skalierung 2 -> physisch doppelt).
const win = {
  size: { width: 1200, height: 800 },
  pos: { x: 100, y: 80 },
  maximized: false,
  fullscreen: false,
  calls: [] as string[],
  scaleFactor: async () => 2,
  innerSize: async () => ({
    toLogical: (scale: number) => ({ width: (win.size.width * scale) / scale, height: win.size.height }),
  }),
  outerPosition: async () => ({ toLogical: () => ({ ...win.pos }) }),
  isMaximized: async () => win.maximized,
  isFullscreen: async () => win.fullscreen,
  unmaximize: async () => {
    win.calls.push('unmaximize');
    win.maximized = false;
  },
  maximize: async () => {
    win.calls.push('maximize');
  },
  setFullscreen: async (value: boolean) => {
    win.calls.push(`fullscreen:${value}`);
    win.fullscreen = value;
  },
  setMinSize: async (size: { width: number; height: number }) => {
    win.calls.push(`min:${size.width}x${size.height}`);
  },
  setSize: async (size: { width: number; height: number }) => {
    win.calls.push(`size:${size.width}x${size.height}`);
    win.size = { width: size.width, height: size.height };
  },
  setPosition: async (pos: { x: number; y: number }) => {
    win.calls.push(`pos:${pos.x},${pos.y}`);
    win.pos = { x: pos.x, y: pos.y };
  },
  setAlwaysOnTop: async (value: boolean) => {
    win.calls.push(`top:${value}`);
  },
  center: async () => {
    win.calls.push('center');
  },
};

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => win,
  availableMonitors: async () => [
    { position: { x: 0, y: 0 }, size: { width: 3000, height: 2000 }, scaleFactor: 2 },
  ],
}));
vi.mock('@tauri-apps/api/dpi', () => ({
  LogicalSize: class {
    constructor(
      public width: number,
      public height: number,
    ) {}
  },
  LogicalPosition: class {
    constructor(
      public x: number,
      public y: number,
    ) {}
  },
}));

function setTauri(on: boolean): void {
  if (on) {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
  } else {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
}

beforeEach(() => {
  win.size = { width: 1200, height: 800 };
  win.pos = { x: 100, y: 80 };
  win.maximized = false;
  win.fullscreen = false;
  win.calls = [];
  resetWindowState();
  localStorage.clear();
  setTauri(true);
});

describe('Fenstersteuerung (Mini-Modus)', () => {
  it('tut im Browser nichts', async () => {
    setTauri(false);
    expect(await enterMiniWindow({ alwaysOnTop: true })).toBe(false);
    expect(await exitMiniWindow({ alwaysOnTop: true })).toBe(false);
    await setWindowAlwaysOnTop(true);
    expect(win.calls).toEqual([]);
  });

  it('das Mini-Fenster ist quadratisch (Standard- und Mindestgröße)', () => {
    expect(MINI_DEFAULT_SIZE).toEqual({ width: 340, height: 340 });
    expect(MINI_MIN_SIZE).toEqual({ width: 300, height: 300 });
  });

  it('verkleinert auf die Standardgröße und senkt die Mindestgröße', async () => {
    expect(await enterMiniWindow({ alwaysOnTop: false })).toBe(true);
    expect(win.calls).toEqual([
      `min:${MINI_MIN_SIZE.width}x${MINI_MIN_SIZE.height}`,
      `size:${MINI_DEFAULT_SIZE.width}x${MINI_DEFAULT_SIZE.height}`,
    ]);
  });

  it('setzt "Immer im Vordergrund" beim Betreten nur auf Wunsch', async () => {
    await enterMiniWindow({ alwaysOnTop: true });
    expect(win.calls).toContain('top:true');
  });

  it('stellt Größe, Position und Mindestgröße der Vollansicht wieder her', async () => {
    await enterMiniWindow({ alwaysOnTop: true });
    win.calls = [];
    await exitMiniWindow({ alwaysOnTop: false });
    expect(win.calls).toEqual([
      'top:false',
      `min:${FULL_MIN_SIZE.width}x${FULL_MIN_SIZE.height}`,
      'size:1200x800',
      'pos:100,80',
    ]);
  });

  it('lässt "Immer im Vordergrund" beim Verlassen so, wie es gemerkt ist (global)', async () => {
    await enterMiniWindow({ alwaysOnTop: true });
    win.calls = [];
    await exitMiniWindow({ alwaysOnTop: true });
    expect(win.calls[0]).toBe('top:true');
    expect(win.calls).not.toContain('top:false');
  });

  it('merkt sich Größe und Position des Mini-Fensters für das nächste Mal', async () => {
    await enterMiniWindow({ alwaysOnTop: false });
    win.size = { width: 400, height: 420 };
    win.pos = { x: 300, y: 200 };
    await exitMiniWindow({ alwaysOnTop: false });
    expect(loadMiniRect()).toEqual({ width: 400, height: 420, x: 300, y: 200 });

    win.calls = [];
    await enterMiniWindow({ alwaysOnTop: false });
    expect(win.calls).toEqual([
      `min:${MINI_MIN_SIZE.width}x${MINI_MIN_SIZE.height}`,
      'size:400x420',
      'pos:300,200',
    ]);
  });

  it('ignoriert eine gemerkte Position außerhalb aller Monitore', async () => {
    localStorage.setItem(MINI_WINDOW_STORAGE_KEY, JSON.stringify({ width: 350, height: 370, x: 9000, y: 9000 }));
    await enterMiniWindow({ alwaysOnTop: false });
    expect(win.calls).toContain('size:350x370');
    expect(win.calls.some((call) => call.startsWith('pos:'))).toBe(false);
  });

  it('verwirft ungültige gemerkte Größen', () => {
    localStorage.setItem(MINI_WINDOW_STORAGE_KEY, JSON.stringify({ width: 10, height: 10 }));
    expect(loadMiniRect()).toBeNull();
    localStorage.setItem(MINI_WINDOW_STORAGE_KEY, 'kaputt');
    expect(loadMiniRect()).toBeNull();
  });

  it('hebt Maximieren auf und stellt es beim Zurückschalten wieder her', async () => {
    win.maximized = true;
    await enterMiniWindow({ alwaysOnTop: false });
    expect(win.calls[0]).toBe('unmaximize');
    win.calls = [];
    await exitMiniWindow({ alwaysOnTop: false });
    expect(win.calls[win.calls.length - 1]).toBe('maximize');
  });

  it('überschreibt die gemerkte Vollansicht bei erneutem Betreten nicht', async () => {
    await enterMiniWindow({ alwaysOnTop: false });
    await enterMiniWindow({ alwaysOnTop: false });
    win.calls = [];
    await exitMiniWindow({ alwaysOnTop: false });
    expect(win.calls).toContain('size:1200x800');
  });

  it('zentriert beim Zurückschalten, wenn keine Vollansicht gemerkt ist', async () => {
    await exitMiniWindow({ alwaysOnTop: false });
    expect(win.calls).toContain('size:1280x820');
    expect(win.calls).toContain('center');
  });
});
