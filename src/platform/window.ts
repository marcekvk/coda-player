import { isTauri } from './isTauri';

/** Fenstergrößen in logischen Pixeln (unabhängig von der Bildschirmauflösung). */
export interface WindowRect {
  width: number;
  height: number;
  x?: number;
  y?: number;
}

export const MINI_DEFAULT_SIZE: WindowRect = { width: 340, height: 340 };
export const MINI_MIN_SIZE = { width: 300, height: 300 } as const;
/** Muss zu `minWidth`/`minHeight` in `src-tauri/tauri.conf.json` passen. */
export const FULL_MIN_SIZE = { width: 900, height: 600 } as const;
export const FULL_FALLBACK_SIZE: WindowRect = { width: 1280, height: 820 };

export const MINI_WINDOW_STORAGE_KEY = 'coda-mini-window';
/** macOS braucht nach dem Verlassen des Vollbilds einen Moment, bevor Größenänderungen greifen. */
const FULLSCREEN_SETTLE_MS = 700;

interface SavedFullWindow {
  rect: WindowRect;
  maximized: boolean;
}

/** Zustand der Vollansicht, solange das Fenster im Mini-Modus ist (nur im Speicher). */
let savedFull: SavedFullWindow | null = null;

type TauriWindow = typeof import('@tauri-apps/api/window');
type TauriDpi = typeof import('@tauri-apps/api/dpi');

async function load(): Promise<{ win: ReturnType<TauriWindow['getCurrentWindow']>; api: TauriWindow; dpi: TauriDpi }> {
  const [api, dpi] = await Promise.all([import('@tauri-apps/api/window'), import('@tauri-apps/api/dpi')]);
  return { win: api.getCurrentWindow(), api, dpi };
}

async function readRect(win: ReturnType<TauriWindow['getCurrentWindow']>): Promise<WindowRect> {
  const scale = await win.scaleFactor();
  const size = (await win.innerSize()).toLogical(scale);
  const position = (await win.outerPosition()).toLogical(scale);
  return { width: size.width, height: size.height, x: position.x, y: position.y };
}

function isRect(value: unknown): value is WindowRect {
  const rect = value as Partial<WindowRect> | null;
  return (
    typeof rect === 'object' &&
    rect !== null &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    (rect.width ?? 0) >= MINI_MIN_SIZE.width &&
    (rect.height ?? 0) >= MINI_MIN_SIZE.height
  );
}

export function loadMiniRect(): WindowRect | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(MINI_WINDOW_STORAGE_KEY) ?? 'null');
    return isRect(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function saveMiniRect(rect: WindowRect): void {
  try {
    localStorage.setItem(MINI_WINDOW_STORAGE_KEY, JSON.stringify(rect));
  } catch {
    // Speichern ist nur Komfort.
  }
}

/** Liegt der Punkt (x, y) auf einem angeschlossenen Monitor? Schützt vor Fenstern außerhalb des Bildschirms. */
async function isOnScreen(api: TauriWindow, x: number, y: number): Promise<boolean> {
  try {
    const monitors = await api.availableMonitors();
    return monitors.some((monitor) => {
      const scale = monitor.scaleFactor;
      const left = monitor.position.x / scale;
      const top = monitor.position.y / scale;
      return (
        x >= left - 20 &&
        x <= left + monitor.size.width / scale - 60 &&
        y >= top - 20 &&
        y <= top + monitor.size.height / scale - 60
      );
    });
  } catch {
    return false;
  }
}

/** Wechselt das Hauptfenster in den Mini-Modus. Ohne Tauri ein No-op, der `false` liefert. */
export async function enterMiniWindow(options: { alwaysOnTop: boolean }): Promise<boolean> {
  if (!isTauri()) {
    return false;
  }
  const { win, api, dpi } = await load();

  // Mehrfaches Betreten (z. B. nach einem Fehler) darf die gemerkte Vollansicht nicht überschreiben.
  if (!savedFull) {
    if (await win.isFullscreen()) {
      await win.setFullscreen(false);
      await new Promise((resolve) => setTimeout(resolve, FULLSCREEN_SETTLE_MS));
    }
    const maximized = await win.isMaximized();
    if (maximized) {
      await win.unmaximize();
    }
    savedFull = { rect: await readRect(win), maximized };
  }

  const mini = loadMiniRect() ?? MINI_DEFAULT_SIZE;
  await win.setMinSize(new dpi.LogicalSize(MINI_MIN_SIZE.width, MINI_MIN_SIZE.height));
  await win.setSize(new dpi.LogicalSize(mini.width, mini.height));
  if (mini.x !== undefined && mini.y !== undefined && (await isOnScreen(api, mini.x, mini.y))) {
    await win.setPosition(new dpi.LogicalPosition(mini.x, mini.y));
  }
  if (options.alwaysOnTop) {
    await win.setAlwaysOnTop(true);
  }
  return true;
}

/**
 * Stellt die Vollansicht wieder her und merkt sich Größe und Position des Mini-Fensters.
 * "Immer im Vordergrund" gilt global und bleibt deshalb nach dem Verlassen so, wie es gemerkt ist.
 */
export async function exitMiniWindow(options: { alwaysOnTop: boolean }): Promise<boolean> {
  if (!isTauri()) {
    return false;
  }
  const { win, dpi } = await load();

  saveMiniRect(await readRect(win));
  await win.setAlwaysOnTop(options.alwaysOnTop);
  await win.setMinSize(new dpi.LogicalSize(FULL_MIN_SIZE.width, FULL_MIN_SIZE.height));

  const full = savedFull;
  const rect = full?.rect ?? FULL_FALLBACK_SIZE;
  await win.setSize(new dpi.LogicalSize(rect.width, rect.height));
  if (rect.x !== undefined && rect.y !== undefined) {
    await win.setPosition(new dpi.LogicalPosition(rect.x, rect.y));
  } else {
    await win.center();
  }
  if (full?.maximized) {
    await win.maximize();
  }
  savedFull = null;
  return true;
}

export async function setWindowAlwaysOnTop(enabled: boolean): Promise<void> {
  if (!isTauri()) {
    return;
  }
  const { win } = await load();
  await win.setAlwaysOnTop(enabled);
}

/** Nur für Tests. */
export function resetWindowState(): void {
  savedFull = null;
}

/**
 * Setzt das Fenster-Theme (Titelleiste, Systemdialoge); `null` folgt der Systemeinstellung von
 * macOS. Außerhalb der App ohne Wirkung. Fehler (z. B. fehlende Berechtigung) sind nicht kritisch:
 * die Oberfläche selbst folgt dem Theme unabhängig davon.
 */
export async function setWindowTheme(theme: 'light' | 'dark' | null): Promise<void> {
  if (!isTauri()) {
    return;
  }
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setTheme(theme);
  } catch (error) {
    console.warn('Fenster-Theme konnte nicht gesetzt werden', error);
  }
}
