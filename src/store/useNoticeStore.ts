import { create } from 'zustand';

/** Kurze Rückmeldung ohne eigenen Platz in der Oberfläche (z. B. "In die Zwischenablage kopiert"). */
export const NOTICE_MS = 2800;

interface NoticeState {
  message: string | null;
  /** Erhöht sich bei jeder Meldung, damit dieselbe Meldung den Ablauf neu startet. */
  seq: number;
  show: (message: string) => void;
  clear: () => void;
}

export const useNoticeStore = create<NoticeState>((set) => ({
  message: null,
  seq: 0,
  show: (message) => set((state) => ({ message, seq: state.seq + 1 })),
  clear: () => set({ message: null }),
}));

/** Zeigt eine Meldung (außerhalb von React aufrufbar). */
export function announce(message: string): void {
  useNoticeStore.getState().show(message);
}
