/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Client-ID der Spotify-App (Developer Dashboard). Öffentlich, PKCE braucht kein Secret. */
  readonly VITE_SPOTIFY_CLIENT_ID?: string;
  /** Optional: Redirect-URI überschreiben (muss im Dashboard exakt so eingetragen sein). */
  readonly VITE_SPOTIFY_REDIRECT_URI?: string;
  /** Client-ID einer Tidal-App; nur für private Builds. */
  readonly VITE_TIDAL_CLIENT_ID?: string;
  /** Optional: Tidal-Redirect-URI im Browser überschreiben. */
  readonly VITE_TIDAL_REDIRECT_URI?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
