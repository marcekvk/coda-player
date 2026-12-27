import { isTauri } from '../platform/isTauri';
import { OAUTH_CALLBACK_PORT } from '../spotify/config';

/** Nur für private Builds; veröffentlichte Versionen enthalten keine (`scripts/release-macos.sh`). Siehe `clientId.ts`. */
export const TIDAL_CLIENT_ID: string = import.meta.env.VITE_TIDAL_CLIENT_ID?.trim() ?? '';

/**
 * Scopes: `user.read` für die Nutzer-ID, `collection.read` für Lieblingstitel, Alben und Playlists in der
 * Mediathek, `playlists.read` für den Inhalt der Playlists (laut offiziellem `@tidal-music/api`-Typ).
 */
export const TIDAL_SCOPES = ['user.read', 'collection.read', 'playlists.read'] as const;

export const TIDAL_AUTHORIZE_URL = 'https://login.tidal.com/authorize';
export const TIDAL_TOKEN_URL = 'https://auth.tidal.com/v1/oauth2/token';
export const TIDAL_API_URL = 'https://openapi.tidal.com/v2';
/** Hier legen Nutzer ihre eigene Tidal-App an. */
export const TIDAL_PORTAL_URL = 'https://developer.tidal.com/dashboard';
/** Tidals Regeln für Entwickler-Apps; sie gelten für die eigene App des Nutzers. */
export const TIDAL_RULES_URL = 'https://developer.tidal.com/documentation/guidelines/guidelines-developer-guidelines';

/** Pfad der Web-Rückkehr. Eigener Pfad, damit der Spotify-Callback (ebenfalls `?code=`) ihn nicht verbraucht. */
export const TIDAL_WEB_CALLBACK_PATH = '/tidal-callback';

/** In der App: derselbe Loopback-Listener wie bei Spotify (`oauth_login`); die URI muss bei Tidal eingetragen sein. */
export const TIDAL_APP_REDIRECT_URI = `http://127.0.0.1:${OAUTH_CALLBACK_PORT}/callback`;

export function tidalRedirectUri(): string {
  if (isTauri()) {
    return TIDAL_APP_REDIRECT_URI;
  }
  const override = import.meta.env.VITE_TIDAL_REDIRECT_URI?.trim();
  return override || `${window.location.origin}${TIDAL_WEB_CALLBACK_PATH}`;
}

/** Redirect-URI zum Eintragen im Tidal-Portal. */
export function suggestedTidalRedirectUri(): string {
  return tidalRedirectUri().replace('//localhost', '//127.0.0.1');
}
