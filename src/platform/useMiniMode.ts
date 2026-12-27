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
  /** Der Mini-Player bleibt über anderen Fenstern. Gilt nur im Mini-Modus; die Vollansicht ist immer ein normales Fenster. */
  alwaysOnTop: boolean;
  /** Ein Fensterwechsel läuft; weitere Umschaltungen werden ignoriert. */
  busy: boolean;
  enter: () => Promise<void>;
  exit: () => Promise<void>;
  /** Schaltet "Immer im Vordergrund" für den Mini-Player um; die Wahl bleibt gemerkt. */
  toggleAlwaysOnTop: () => Promise<void>;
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
      await exitMiniWindow();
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
    if (!get().mini) {
      return;
    }
    try {
      await setWindowAlwaysOnTop(next);
    } catch (error) {
      console.warn('[Coda] "Immer im Vordergrund" konnte nicht gesetzt werden:', error);
    }
  },
}));
