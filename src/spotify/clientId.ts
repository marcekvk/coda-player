import { SPOTIFY_CLIENT_ID } from './config';

/**
 * Welche Spotify-App Coda für die Anmeldung nutzt.
 * - `coda`: eine beim Bauen fest eingebundene Client-ID (`VITE_SPOTIFY_CLIENT_ID`). Nur für private Builds;
 *   veröffentlichte Versionen enthalten keine, dort gibt es nur `own`.
 * - `own`: eine Client-ID, die der Nutzer selbst im Spotify-Dashboard angelegt und eingetragen hat.
 */
export type SpotifyAppMode = 'coda' | 'own';

export interface SpotifyAppSettings {
  mode: SpotifyAppMode;
  ownClientId: string;
}

export const SPOTIFY_APP_STORAGE_KEY = 'coda-spotify-app';

/** Spotify-Client-IDs sind 32 hexadezimale Zeichen. */
const CLIENT_ID_PATTERN = /^[0-9a-f]{32}$/i;

export function isValidClientId(value: string): boolean {
  return CLIENT_ID_PATTERN.test(value.trim());
}

/** Ob die Build-Zeit-Client-ID (`VITE_SPOTIFY_CLIENT_ID`) gesetzt ist. */
export function hasBuiltInClientId(): boolean {
  return SPOTIFY_CLIENT_ID !== '';
}

function defaultSettings(): SpotifyAppSettings {
  return { mode: hasBuiltInClientId() ? 'coda' : 'own', ownClientId: '' };
}

export function loadSpotifyApp(): SpotifyAppSettings {
  try {
    const raw = localStorage.getItem(SPOTIFY_APP_STORAGE_KEY);
    if (!raw) {
      return defaultSettings();
    }
    const parsed = JSON.parse(raw) as Partial<SpotifyAppSettings>;
    // Ohne eingebundene Client-ID führt eine früher gespeicherte Auswahl `coda` ins Leere.
    const mode: SpotifyAppMode = parsed.mode === 'own' ? 'own' : defaultSettings().mode;
    return {
      mode,
      ownClientId: typeof parsed.ownClientId === 'string' ? parsed.ownClientId.trim() : '',
    };
  } catch {
    return defaultSettings();
  }
}

export function saveSpotifyApp(settings: SpotifyAppSettings): void {
  try {
    localStorage.setItem(SPOTIFY_APP_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ohne Speicher (z. B. privates Fenster) gilt die Auswahl nur für diese Sitzung.
  }
}

/** Client-ID für die nächste Anmeldung; leer, wenn keine gültige App gewählt ist. */
export function getActiveClientId(settings: SpotifyAppSettings = loadSpotifyApp()): string {
  if (settings.mode === 'own') {
    return isValidClientId(settings.ownClientId) ? settings.ownClientId.trim() : '';
  }
  return SPOTIFY_CLIENT_ID;
}
