import { t } from '../i18n';
import { useEffect } from 'react';
import type { StoreApi } from 'zustand';
import { getAdapterForSource } from '../adapters/sourceAdapter';
import type { AudioSourceAdapter } from '../adapters/sourceAdapter';
import { useCodaStore } from '../store/useCodaStore';
import type { CodaStore } from '../store/useCodaStore';
import type { CodaSource, CodaTrack } from '../types/music';

export const TICK_MS = 250;
/** Abweichungen bis zu dieser Größe gelten als Ticker-Rauschen, nicht als Nutzer-Seek. */
export const SEEK_THRESHOLD_SEC = 1;

type BridgeStore = Pick<StoreApi<CodaStore>, 'getState' | 'subscribe'>;

export interface AudioBridgeOptions {
  getAdapter?: (source: CodaSource) => AudioSourceAdapter;
  tickMs?: number;
}

export interface AudioBridge {
  dispose: () => void;
}

interface LoadedTrack {
  adapter: AudioSourceAdapter;
  trackId: string;
  source: CodaSource;
}

/**
 * Verbindet den Store mit den Audio-Adaptern, ohne React. Der Store bleibt die
 * Quelle der Wahrheit für die UI; die Bridge spiegelt Änderungen auf den Adapter
 * der aktiven Quelle und schreibt dessen Position per Ticker zurück.
 *
 * Ein Adapter wird erst geladen (`play`), wenn wirklich abgespielt werden soll.
 * Ist der Titel pausiert, wird bei einem Track- oder Quellenwechsel nur der alte
 * Adapter gestoppt; der nächste Play-Befehl lädt dann bei `progressSec`.
 */
export function createAudioBridge(
  store: BridgeStore = useCodaStore,
  { getAdapter = getAdapterForSource, tickMs = TICK_MS }: AudioBridgeOptions = {},
): AudioBridge {
  let loaded: LoadedTrack | null = null;
  let loading = false;
  let loadToken = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  // Zuletzt von der Bridge in den Store geschriebene Position (Ticker oder angewandter Seek).
  let lastBridgeProgressSec: number | null = null;

  const unload = () => {
    loadToken += 1;
    loading = false;
    loaded?.adapter.stop();
    loaded = null;
  };

  const load = async (track: CodaTrack) => {
    unload();
    const token = loadToken;
    const adapter = getAdapter(track.activeSource);
    loaded = { adapter, trackId: track.id, source: track.activeSource };
    loading = true;
    adapter.setVolume(store.getState().volume);
    try {
      await adapter.play(track);
    } catch (error) {
      if (token === loadToken) {
        console.warn('[Coda] Wiedergabe fehlgeschlagen:', error);
        loaded = null;
        loading = false;
        store.getState().pause();
        store
          .getState()
          .setPlaybackError(error instanceof Error ? error.message : t('player.failed'));
      }
      return;
    }
    if (token !== loadToken) {
      // Inzwischen wurde ein anderer Track oder eine andere Quelle gewählt.
      if (loaded?.adapter !== adapter) {
        adapter.stop();
      }
      return;
    }
    loading = false;
    if (adapter.playsExternally) {
      // Der Titel läuft jetzt in einer anderen App. Coda hält an; erneutes Abspielen öffnet ihn dort wieder.
      loaded = null;
      store.getState().pause();
      return;
    }
    // Position beibehalten (Quellenwechsel, Fortsetzen nach Neustart); bei neuem Track ist sie 0.
    const current = store.getState();
    adapter.seek(current.progressSec);
    lastBridgeProgressSec = current.progressSec;
    if (!current.isPlaying) {
      adapter.pause();
    }
  };

  const tick = () => {
    const state = store.getState();
    const track = state.currentTrack;
    if (!track || !loaded || loading) {
      return;
    }
    const snapshot = loaded.adapter.getSnapshot();
    if (snapshot.trackId !== track.id) {
      return;
    }
    const positionSec = Math.min(Math.max(snapshot.positionSec, 0), track.durationSec);
    lastBridgeProgressSec = positionSec;
    state.setProgress(positionSec);
    if (positionSec >= track.durationSec) {
      // Ohne Nachfolger pausiert `next(true)` die Wiedergabe. Landet die Wahl wieder auf dem
      // selben Titel (Wiederholen "Titel" oder "alle" mit nur einem Titel), steht der Adapter
      // am Ende und muss neu gestartet werden.
      const restart =
        state.repeat === 'one' ||
        (state.next(true) && store.getState().currentTrack?.id === track.id);
      if (restart) {
        loaded.adapter.seek(0);
        void loaded.adapter.resume();
        lastBridgeProgressSec = 0;
        state.setProgress(0);
      }
    }
  };

  const syncTicker = (isPlaying: boolean) => {
    if (isPlaying && timer === null) {
      timer = setInterval(tick, tickMs);
    } else if (!isPlaying && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  // Der Store kann nicht unterscheiden, ob `progressSec` vom Ticker oder von `seek()`
  // (Klick auf die Fortschrittsleiste) kommt. Würde jede Änderung als Seek an den Adapter
  // gehen, spränge der Adapter alle 250 ms auf seine eigene, leicht veraltete Position
  // zurück. Darum zählt nur ein Wert, der mehr als 1 s vom zuletzt geschriebenen Ticker-Wert
  // und vom Adapter-Snapshot abweicht, als Nutzer-Seek.
  const applyUserSeek = (adapter: AudioSourceAdapter, progressSec: number) => {
    if (
      lastBridgeProgressSec !== null &&
      Math.abs(progressSec - lastBridgeProgressSec) <= SEEK_THRESHOLD_SEC
    ) {
      return;
    }
    if (Math.abs(progressSec - adapter.getSnapshot().positionSec) > SEEK_THRESHOLD_SEC) {
      adapter.seek(progressSec);
    }
    lastBridgeProgressSec = progressSec;
  };

  const unsubscribe = store.subscribe((state, prev) => {
    const track = state.currentTrack;

    if (state.volume !== prev.volume) {
      loaded?.adapter.setVolume(state.volume);
    }

    if (!track) {
      if (loaded) {
        unload();
      }
    } else if (loaded && (loaded.trackId !== track.id || loaded.source !== track.activeSource)) {
      // Neuer Track oder Quellenwechsel desselben Tracks (setActiveSource).
      if (state.isPlaying) {
        void load(track);
      } else {
        unload();
      }
    } else if (!loaded) {
      if (state.isPlaying) {
        void load(track);
      }
    } else if (!loading) {
      const { adapter } = loaded;
      if (state.isPlaying !== prev.isPlaying) {
        if (state.isPlaying) {
          void adapter.resume();
        } else {
          adapter.pause();
        }
      }
      if (state.progressSec !== prev.progressSec) {
        applyUserSeek(adapter, state.progressSec);
      }
    }

    syncTicker(state.isPlaying);
  });

  const initial = store.getState();
  if (initial.currentTrack && initial.isPlaying) {
    void load(initial.currentTrack);
  }
  syncTicker(initial.isPlaying);

  return {
    dispose: () => {
      unsubscribe();
      syncTicker(false);
      unload();
    },
  };
}

/** Einmal in App einbinden. Liest den Store nur per subscribe/getState, löst also keine Renders aus. */
export function useAudioBridge(): void {
  useEffect(() => {
    const bridge = createAudioBridge();
    return bridge.dispose;
  }, []);
}
