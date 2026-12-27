import { create } from 'zustand';
import { t } from '../i18n';
import { createTidalProvider } from '../providers/tidalProvider';
import { importWithReview } from '../sync/libraryImport';
import { formatSyncSummary, reviewWithUser, syncPlaylists } from '../sync/playlistSync';
import { SyncCancelledError } from '../sync/useSyncReviewStore';
import type { PlaylistSyncProgress, PlaylistSyncSummary } from '../sync/playlistSync';
import { useCodaStore } from '../store/useCodaStore';
import { fetchTidalLibrary } from './api';
import {
  clearTidalAuth,
  handleTidalRedirectCallback,
  isTidalLoggedIn,
  onTidalAuthChange,
  startTidalLogin,
} from './auth';
import { loadOwnTidalClientId, saveOwnTidalClientId } from './clientId';

export interface TidalImportSummary {
  total: number;
  created: number;
  /** Titel, die schon in Coda waren (per ISRC oder Tidal-ID) und nur ergänzt wurden. */
  merged: number;
  skipped: number;
}

export interface TidalUiState {
  connected: boolean;
  /** In der App: die Anmeldung läuft im Systembrowser, Coda wartet auf die Rückkehr. */
  connecting: boolean;
  importing: boolean;
  progress: { loaded: number; total: number } | null;
  message: { kind: 'info' | 'error'; text: string } | null;
  lastImport: TidalImportSummary | null;
  syncingPlaylists: boolean;
  playlistProgress: PlaylistSyncProgress | null;
  lastPlaylistSync: PlaylistSyncSummary | null;
  /** Eingetragene Client-ID der eigenen Tidal-App (auch, solange sie noch ungültig ist). */
  ownClientId: string;
}

export interface TidalUiActions {
  setOwnClientId: (clientId: string) => void;
  connect: () => Promise<void>;
  disconnect: () => void;
  /** "Tidal vergessen": trennt die Verbindung und entfernt alle Inhalte, die nur aus Tidal stammen. */
  forget: () => Promise<void>;
  /** Verarbeitet die Rückkehr von Tidal; `true`, wenn die Adresse eine Rückkehr war. */
  completeLogin: () => Promise<boolean>;
  /** Gespeicherte Titel und Alben der Mediathek nach Coda übernehmen (Tidal -> Coda). */
  importLibrary: () => Promise<void>;
  /** Spiegelt alle Tidal-Playlists (eigene und gefolgte) nach Coda; nur Tidal -> Coda. */
  syncPlaylists: () => Promise<void>;
  dismissMessage: () => void;
}

/** Zählt Anmeldeversuche; nur der jüngste darf den Zustand ändern. */
let loginAttempt = 0;

export const useTidalStore = create<TidalUiState & TidalUiActions>()((set, get) => ({
  connected: isTidalLoggedIn(),
  connecting: false,
  importing: false,
  progress: null,
  message: null,
  lastImport: null,
  syncingPlaylists: false,
  playlistProgress: null,
  lastPlaylistSync: null,
  ownClientId: loadOwnTidalClientId(),

  setOwnClientId: (clientId) => {
    saveOwnTidalClientId(clientId);
    set({ ownClientId: clientId.trim() });
  },

  connect: async () => {
    const attempt = ++loginAttempt;
    set({ connecting: true, message: null });
    try {
      const result = await startTidalLogin();
      if (result && attempt === loginAttempt) {
        set({
          connected: isTidalLoggedIn(),
          message: { kind: result.ok ? 'info' : 'error', text: result.message },
        });
      }
    } catch (error) {
      if (attempt === loginAttempt) {
        set({ message: { kind: 'error', text: error instanceof Error ? error.message : t('tidal.msg.loginFailed') } });
      }
    } finally {
      if (attempt === loginAttempt) {
        set({ connecting: false });
      }
    }
  },

  disconnect: () => {
    clearTidalAuth();
    set({ message: { kind: 'info', text: t('tidal.msg.disconnected') }, lastImport: null, lastPlaylistSync: null });
  },

  forget: async () => {
    clearTidalAuth();
    useCodaStore.getState().forgetSource('tidal');
    set({ message: { kind: 'info', text: t('tidal.msg.forgotten') }, lastImport: null, lastPlaylistSync: null });
  },

  completeLogin: async () => {
    const result = await handleTidalRedirectCallback();
    if (!result) {
      return false;
    }
    set({
      connected: isTidalLoggedIn(),
      message: { kind: result.ok ? 'info' : 'error', text: result.message },
    });
    return true;
  },

  importLibrary: async () => {
    if (get().importing || get().syncingPlaylists) {
      return;
    }
    set({ importing: true, progress: null, message: null });
    try {
      const { tracks, skipped } = await fetchTidalLibrary({
        onProgress: (loaded) => set({ progress: { loaded, total: loaded } }),
      });
      const { created, merged } = await importWithReview('tidal', tracks, () => {
        const addTrack = useCodaStore.getState().addTrackToCoda;
        const added = tracks.filter((input) => addTrack(input).status === 'created').length;
        return { created: added, merged: tracks.length - added };
      });
      const summary = { total: tracks.length + skipped, created, merged, skipped };
      set({
        lastImport: summary,
        message: {
          kind: 'info',
          text:
            skipped > 0
              ? t('tidal.msg.importedSkipped', { created, merged, skipped })
              : t('tidal.msg.imported', { created, merged }),
        },
      });
    } catch (error) {
      if (error instanceof SyncCancelledError) {
        set({ message: { kind: 'info', text: t('sync.cancelled') } });
        return;
      }
      set({ message: { kind: 'error', text: error instanceof Error ? error.message : t('tidal.msg.importFailed') } });
    } finally {
      set({ importing: false, progress: null });
    }
  },

  syncPlaylists: async () => {
    if (get().importing || get().syncingPlaylists) {
      return;
    }
    set({ syncingPlaylists: true, playlistProgress: null, message: null, lastPlaylistSync: null });
    try {
      const summary = await syncPlaylists(createTidalProvider(), {
        onProgress: (playlistProgress) => set({ playlistProgress }),
        review: reviewWithUser('tidal'),
      });
      set({
        lastPlaylistSync: summary,
        message: {
          kind: summary.failed > 0 && summary.created + summary.updated === 0 ? 'error' : 'info',
          text: formatSyncSummary(summary),
        },
      });
    } catch (error) {
      if (error instanceof SyncCancelledError) {
        set({ message: { kind: 'info', text: t('sync.cancelled') } });
        return;
      }
      set({ message: { kind: 'error', text: error instanceof Error ? error.message : t('tidal.msg.syncFailed') } });
    } finally {
      set({ syncingPlaylists: false, playlistProgress: null });
    }
  },

  dismissMessage: () => set({ message: null }),
}));

// Abgelaufene Sitzungen (Token-Erneuerung fehlgeschlagen) und Abmeldung spiegeln.
onTidalAuthChange(() => {
  const connected = isTidalLoggedIn();
  if (useTidalStore.getState().connected !== connected) {
    useTidalStore.setState({ connected });
  }
});
