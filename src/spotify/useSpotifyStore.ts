import { create } from 'zustand';
import { t } from '../i18n';
import { fetchSavedTracks, importTracks, mapSavedTrack } from './api';
import type { ImportSummary } from './api';
import { clearAuth, handleRedirectCallback, isLoggedIn, onAuthChange, startLogin } from './auth';
import { loadSpotifyApp, saveSpotifyApp } from './clientId';
import type { SpotifyAppMode, SpotifyAppSettings } from './clientId';
import { spotifyAdapter } from './spotifyAdapter';
import { useCodaStore } from '../store/useCodaStore';
import { clearSpotifyArtistCache } from '../enrich/artistCache';
import { forgetSpotifyArtistImages } from '../enrich/useArtistImages';
import { createSpotifyProvider } from '../providers/spotifyProvider';
import { importWithReview } from '../sync/libraryImport';
import { formatSyncSummary, reviewWithUser, syncPlaylists } from '../sync/playlistSync';
import { SyncCancelledError } from '../sync/useSyncReviewStore';
import type { PlaylistSyncProgress, PlaylistSyncSummary } from '../sync/playlistSync';

export interface SpotifyUiState {
  connected: boolean;
  /** In der App: die Anmeldung läuft im Systembrowser, Coda wartet auf die Rückkehr. */
  connecting: boolean;
  importing: boolean;
  /** Fortschritt des Imports (geladene Titel / Gesamtzahl), solange `importing` gilt. */
  progress: { loaded: number; total: number } | null;
  message: { kind: 'info' | 'error'; text: string } | null;
  lastImport: ImportSummary | null;
  syncingPlaylists: boolean;
  playlistProgress: PlaylistSyncProgress | null;
  lastPlaylistSync: PlaylistSyncSummary | null;
  /** Gewählte Spotify-App (mitgelieferte Client-ID oder eigene) für die nächste Anmeldung. */
  appSettings: SpotifyAppSettings;
}

export interface SpotifyUiActions {
  setAppMode: (mode: SpotifyAppMode) => void;
  setOwnClientId: (clientId: string) => void;
  connect: () => Promise<void>;
  disconnect: () => void;
  /**
   * "Spotify vergessen": trennt die Verbindung und entfernt alle Spotify-Inhalte (Titel und Playlists, die nur aus
   * Spotify stammen, Spotify-Bilder und -Genres). Lokale Daten bleiben.
   */
  forget: () => Promise<void>;
  /** Verarbeitet die Rückkehr von Spotify; `true`, wenn die URL eine Rückkehr enthielt. */
  completeLogin: () => Promise<boolean>;
  importLibrary: () => Promise<void>;
  /** Spiegelt alle Spotify-Playlists (eigene und gefolgte) nach Coda; nur Spotify -> Coda. */
  syncPlaylists: () => Promise<void>;
  dismissMessage: () => void;
}

/** Zählt Anmeldeversuche; nur der jüngste darf den Zustand ändern (ein neuer bricht den alten ab). */
let loginAttempt = 0;

export const useSpotifyStore = create<SpotifyUiState & SpotifyUiActions>()((set, get) => ({
  connected: isLoggedIn(),
  connecting: false,
  importing: false,
  progress: null,
  message: null,
  lastImport: null,
  syncingPlaylists: false,
  playlistProgress: null,
  lastPlaylistSync: null,
  appSettings: loadSpotifyApp(),

  setAppMode: (mode) => {
    const next = { ...get().appSettings, mode };
    saveSpotifyApp(next);
    set({ appSettings: next });
  },

  setOwnClientId: (clientId) => {
    const next = { ...get().appSettings, ownClientId: clientId.trim() };
    saveSpotifyApp(next);
    set({ appSettings: next });
  },

  connect: async () => {
    const attempt = ++loginAttempt;
    set({ connecting: true, message: null });
    try {
      // Im Browser leitet startLogin um (Ergebnis null); in der App kommt das Ergebnis direkt zurück.
      const result = await startLogin();
      if (result && attempt === loginAttempt) {
        set({
          connected: isLoggedIn(),
          message: { kind: result.ok ? 'info' : 'error', text: result.message },
        });
      }
    } catch (error) {
      if (attempt === loginAttempt) {
        set({ message: { kind: 'error', text: error instanceof Error ? error.message : t('spotify.msg.loginFailed') } });
      }
    } finally {
      if (attempt === loginAttempt) {
        set({ connecting: false });
      }
    }
  },

  disconnect: () => {
    spotifyAdapter.shutdown();
    clearAuth();
    set({ message: { kind: 'info', text: t('spotify.msg.disconnected') }, lastImport: null, lastPlaylistSync: null });
  },

  forget: async () => {
    spotifyAdapter.shutdown();
    clearAuth();
    useCodaStore.getState().forgetSource('spotify');
    // Der Schalter „Spotify für Künstlerinfos“ bleibt, wie er ist: ohne Verbindung wird ohnehin nichts abgefragt, und nach
    // einer neuen Verbindung sollen die Bilder ohne weiteren Handgriff wiederkommen.
    await clearSpotifyArtistCache();
    forgetSpotifyArtistImages();
    set({ message: { kind: 'info', text: t('spotify.msg.forgotten') }, lastImport: null, lastPlaylistSync: null });
  },

  completeLogin: async () => {
    const result = await handleRedirectCallback();
    if (!result) {
      return false;
    }
    set({
      connected: isLoggedIn(),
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
      const items = await fetchSavedTracks({
        onProgress: (loaded, total) => set({ progress: { loaded, total } }),
      });
      const inputs = items.flatMap((item) => mapSavedTrack(item) ?? []);
      const summary = await importWithReview('spotify', inputs, () => importTracks(items));
      set({
        lastImport: summary,
        message: {
          kind: 'info',
          text:
            summary.skipped > 0
              ? t('spotify.msg.importedSkipped', {
                  created: summary.created,
                  merged: summary.merged,
                  skipped: summary.skipped,
                })
              : t('spotify.msg.imported', { created: summary.created, merged: summary.merged }),
        },
      });
    } catch (error) {
      if (error instanceof SyncCancelledError) {
        set({ message: { kind: 'info', text: t('sync.cancelled') } });
        return;
      }
      set({ message: { kind: 'error', text: error instanceof Error ? error.message : t('spotify.msg.importFailed') } });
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
      const summary = await syncPlaylists(createSpotifyProvider(), {
        onProgress: (playlistProgress) => set({ playlistProgress }),
        review: reviewWithUser('spotify'),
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
      set({
        message: {
          kind: 'error',
          text: error instanceof Error ? error.message : t('spotify.msg.syncFailed'),
        },
      });
    } finally {
      set({ syncingPlaylists: false, playlistProgress: null });
    }
  },

  dismissMessage: () => set({ message: null }),
}));

// Abgelaufene Sitzungen (Token-Erneuerung fehlgeschlagen) und Abmeldung spiegeln.
onAuthChange(() => {
  const connected = isLoggedIn();
  if (useSpotifyStore.getState().connected !== connected) {
    useSpotifyStore.setState({ connected });
  }
});
