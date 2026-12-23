import { create } from 'zustand';
import { isTauri } from './isTauri';
import { enterMiniWindow, exitMiniWindow, setWindowAlwaysOnTop } from './window';

export const ALWAYS_ON_TOP_STORAGE_KEY = 'coda-mini-always-on-top';

function loadAlwaysOnTop(): boolean {
  try {
    return localStorage.getItem(ALWAYS_ON_TOP_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

interface MiniModeState {
  /** Das Fenster ist gerade im Mini-Modus (nur in der App möglich). */
  mini: boolean;
  alwaysOnTop: boolean;
  /** Ein Fensterwechsel läuft; weitere Umschaltungen werden ignoriert. */
  busy: boolean;
  enter: () => Promise<void>;
  exit: () => Promise<void>;
  /** Schaltet "Immer im Vordergrund" um. Gilt global: in der Vollansicht wie im Mini-Modus. */
  toggleAlwaysOnTop: () => Promise<void>;
  /** Wendet die gemerkte Einstellung am Fenster an (beim Start der App). */
  applyAlwaysOnTop: () => Promise<void>;
}

export const useMiniMode = create<MiniModeState>()((set, get) => ({
  mini: false,
  alwaysOnTop: loadAlwaysOnTop(),
  busy: false,

  enter: async () => {
    if (!isTauri() || get().mini || get().busy) {
      return;
    }
    set({ busy: true });
    try {
      if (await enterMiniWindow({ alwaysOnTop: get().alwaysOnTop })) {
        set({ mini: true });
      }
    } catch (error) {
      console.warn('[Coda] Mini-Modus konnte nicht aktiviert werden:', error);
    } finally {
      set({ busy: false });
    }
  },

  exit: async () => {
    if (!get().mini || get().busy) {
      return;
    }
    set({ busy: true });
    try {
      await exitMiniWindow({ alwaysOnTop: get().alwaysOnTop });
    } catch (error) {
      console.warn('[Coda] Fenstergröße konnte nicht wiederhergestellt werden:', error);
    } finally {
      // Auch bei einem Fehler zurück zur Vollansicht, sonst bliebe die App im Mini-Layout hängen.
      set({ mini: false, busy: false });
    }
  },

  toggleAlwaysOnTop: async () => {
    const next = !get().alwaysOnTop;
    set({ alwaysOnTop: next });
    try {
      localStorage.setItem(ALWAYS_ON_TOP_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // nur Komfort
    }
    try {
      await setWindowAlwaysOnTop(next);
    } catch (error) {
      console.warn('[Coda] "Immer im Vordergrund" konnte nicht gesetzt werden:', error);
    }
  },

  applyAlwaysOnTop: async () => {
    if (!isTauri()) {
      return;
    }
    try {
      await setWindowAlwaysOnTop(get().alwaysOnTop);
    } catch (error) {
      console.warn('[Coda] "Immer im Vordergrund" konnte nicht angewendet werden:', error);
    }
  },
}));
