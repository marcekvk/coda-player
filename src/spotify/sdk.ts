import { t } from '../i18n';

/** Minimale Typen für das Spotify Web Playback SDK (nur, was Coda nutzt). */
export interface SpotifyPlaybackState {
  paused: boolean;
  /** Position in Millisekunden. */
  position: number;
  duration: number;
  track_window: {
    current_track: { id: string | null } | null;
    previous_tracks: { id: string | null }[];
  };
}

export interface SpotifyPlayerLike {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(event: string, callback: (data: unknown) => void): boolean;
  pause(): Promise<void>;
  resume(): Promise<void>;
  seek(positionMs: number): Promise<void>;
  setVolume(volume: number): Promise<void>;
  activateElement?(): Promise<void>;
}

export interface SpotifyPlayerOptions {
  name: string;
  getOAuthToken: (callback: (token: string) => void) => void;
  volume?: number;
}

declare global {
  interface Window {
    Spotify?: { Player: new (options: SpotifyPlayerOptions) => SpotifyPlayerLike };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

const SDK_URL = 'https://sdk.scdn.co/spotify-player.js';
let sdkPromise: Promise<void> | null = null;

/** Lädt das SDK genau einmal; erst bei der ersten Spotify-Wiedergabe. */
export function loadSpotifySdk(): Promise<void> {
  if (window.Spotify) {
    return Promise.resolve();
  }
  sdkPromise ??= new Promise<void>((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve();
    const script = document.createElement('script');
    script.src = SDK_URL;
    script.async = true;
    script.onerror = () => {
      sdkPromise = null;
      script.remove();
      reject(new Error(t('spotifyPlayer.sdkLoad')));
    };
    document.head.appendChild(script);
  });
  return sdkPromise;
}
