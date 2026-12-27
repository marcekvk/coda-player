import { isTauri } from '../platform/isTauri';

export const SPOTIFY_CLIENT_ID: string = import.meta.env.VITE_SPOTIFY_CLIENT_ID?.trim() ?? '';

/**
 * Scopes: `streaming` + Account-Infos für das Web Playback SDK (Premium), `user-library-read`
 * für "Lieblingssongs", `user-*-playback-state` zum Starten der Wiedergabe auf dem Coda-Gerät,
 * `playlist-read-*` zum Lesen eigener, privater und gemeinsam bearbeiteter Playlists.
 */
export const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-library-read',
  'user-read-playback-state',
  'user-modify-playback-state',
  'playlist-read-private',
  'playlist-read-collaborative',
] as const;

export const SPOTIFY_API_URL = 'https://api.spotify.com/v1';
export const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
export const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';

/**
 * Feste Redirect-URI der App. Der Rust-Befehl `oauth_login` (src-tauri/src/oauth.rs) lauscht auf
 * diesem Port; er muss dort als `CALLBACK_PORT` übereinstimmen und die URI im Spotify-Dashboard
 * eingetragen sein.
 */
export const OAUTH_CALLBACK_PORT = 5174;
export const TAURI_REDIRECT_URI = `http://127.0.0.1:${OAUTH_CALLBACK_PORT}/callback`;

/**
 * Spotify erlaubt für HTTP nur Loopback-IP-Literale (127.0.0.1 / [::1]); "localhost" wird
 * abgelehnt. Die URI muss im Developer Dashboard exakt so eingetragen sein.
 */
export function getRedirectUri(): string {
  if (isTauri()) {
    return TAURI_REDIRECT_URI;
  }
  const override = import.meta.env.VITE_SPOTIFY_REDIRECT_URI?.trim();
  return override || `${window.location.origin}/`;
}

export function isLocalhostOrigin(): boolean {
  // In der App ist die Herkunft tauri://localhost; dort läuft die Anmeldung über den Loopback-Listener.
  return !isTauri() && window.location.hostname === 'localhost';
}

/** Redirect-URI zum Eintragen im Dashboard: bei "localhost" die zulässige 127.0.0.1-Variante. */
export function suggestedRedirectUri(): string {
  return getRedirectUri().replace('//localhost', '//127.0.0.1');
}

/** Hier legen Nutzer ihre eigene Spotify-App an. */
export const SPOTIFY_PORTAL_URL = 'https://developer.spotify.com/dashboard';
