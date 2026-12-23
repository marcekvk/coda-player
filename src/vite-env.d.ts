/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Client-ID der Spotify-App (Developer Dashboard). Öffentlich, PKCE braucht kein Secret. */
  readonly VITE_SPOTIFY_CLIENT_ID?: string;
  /** Optional: Redirect-URI überschreiben (muss im Dashboard exakt so eingetragen sein). */
  readonly VITE_SPOTIFY_REDIRECT_URI?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
