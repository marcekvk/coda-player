import type { AudioAdapterSnapshot, AudioSourceAdapter } from '../adapters/sourceAdapter';
import { t } from '../i18n';
import type { CodaTrack } from '../types/music';
import { SpotifyApiError, spotifyRequest, toApiError } from './api';
import type { RequestDeps } from './api';
import { getAccessToken } from './auth';
import { loadSpotifySdk } from './sdk';
import type { SpotifyPlaybackState, SpotifyPlayerLike } from './sdk';

const PLAYER_NAME = 'Coda Music';
const READY_TIMEOUT_MS = 10_000;
const DEVICE_RETRY_DELAY_MS = 600;
/** Kleinere Abweichungen beim Springen gelten als "bereits dort"; spart einen API-Aufruf. */
const SEEK_EPSILON_SEC = 0.5;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export interface SpotifyAdapterDeps {
  getToken?: () => Promise<string>;
  fetchFn?: typeof fetch;
  loadSdk?: () => Promise<void>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  readyTimeoutMs?: number;
}

/**
 * Spielt Spotify-Titel über das Web Playback SDK (nur Premium). Das SDK macht den Browser zu
 * einem Spotify-Connect-Gerät; die Wiedergabe wird per Web API darauf gestartet. Position und
 * Zustand werden lokal fortgeschrieben und bei jedem `player_state_changed` korrigiert, damit
 * die Bridge wie bei den anderen Adaptern per `getSnapshot()` abfragen kann.
 */
/** Pausiert der Player weniger als so viele Millisekunden vor der Titellänge, gilt der Titel als zu Ende. */
const END_TOLERANCE_MS = 1000;

export class SpotifyAdapter implements AudioSourceAdapter {
  readonly source = 'spotify' as const;

  private readonly getToken: () => Promise<string>;
  private readonly fetchFn: typeof fetch | undefined;
  private readonly loadSdk: () => Promise<void>;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly readyTimeoutMs: number;

  private player: SpotifyPlayerLike | null = null;
  private deviceId: string | null = null;
  private connecting: Promise<string> | null = null;

  private track: CodaTrack | null = null;
  private playing = false;
  private basePositionSec = 0;
  private playStartedAt = 0;
  /** Titel ist bei Spotify zu Ende gelaufen. */
  private ended = false;
  /** Spotify spielt den Titel nicht mehr; ein Fortsetzen muss ihn neu starten. */
  private needsRestart = false;
  private volume = 0.8;
  private generation = 0;

  constructor({
    getToken = getAccessToken,
    fetchFn,
    loadSdk = loadSpotifySdk,
    now = () => Date.now(),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    readyTimeoutMs = READY_TIMEOUT_MS,
  }: SpotifyAdapterDeps = {}) {
    this.getToken = getToken;
    this.fetchFn = fetchFn;
    this.loadSdk = loadSdk;
    this.now = now;
    this.sleep = sleep;
    this.readyTimeoutMs = readyTimeoutMs;
  }

  canPlay(track: CodaTrack): boolean {
    return track.sources.includes('spotify');
  }

  async play(track: CodaTrack): Promise<void> {
    const spotifyId = track.sourceIds?.spotify;
    if (!this.canPlay(track)) {
      throw new Error(t('spotifyPlayer.noSource', { id: track.id }));
    }
    if (!spotifyId) {
      throw new Error(t('spotifyPlayer.noId'));
    }
    this.resetPlaybackState();
    const generation = ++this.generation;

    const deviceId = await this.connectPlayer();
    if (generation !== this.generation) {
      return;
    }
    // Vor dem Start setzen, damit Zustandsmeldungen dieses Titels gleich zugeordnet werden.
    this.track = track;
    try {
      await this.startPlayback(deviceId, spotifyId, 0);
    } catch (error) {
      if (generation === this.generation) {
        this.resetPlaybackState();
      }
      throw error;
    }
    if (generation !== this.generation) {
      return;
    }
    this.playing = true;
    this.basePositionSec = 0;
    this.playStartedAt = this.now();
  }

  pause(): void {
    if (this.playing) {
      this.basePositionSec = this.currentPosition();
      this.playing = false;
    }
    void this.player?.pause().catch(() => undefined);
  }

  async resume(): Promise<void> {
    const spotifyId = this.track?.sourceIds?.spotify;
    if (!this.track || !spotifyId) {
      return;
    }
    try {
      if (this.needsRestart) {
        const deviceId = await this.connectPlayer();
        this.needsRestart = false;
        this.ended = false;
        this.playing = true;
        this.playStartedAt = this.now();
        await this.startPlayback(deviceId, spotifyId, Math.round(this.basePositionSec * 1000));
      } else {
        this.playing = true;
        this.playStartedAt = this.now();
        await this.player?.resume();
      }
    } catch (error) {
      this.playing = false;
      console.warn('[Coda] Spotify: Fortsetzen fehlgeschlagen:', error);
    }
  }

  stop(): void {
    this.generation += 1;
    if (this.playing) {
      void this.player?.pause().catch(() => undefined);
    }
    this.resetPlaybackState();
  }

  seek(sec: number): void {
    if (!this.track) {
      return;
    }
    const target = clamp(sec, 0, this.track.durationSec);
    const closeEnough = Math.abs(target - this.currentPosition()) < SEEK_EPSILON_SEC;
    this.basePositionSec = target;
    this.playStartedAt = this.now();
    this.ended = false;
    if (!this.needsRestart && !closeEnough) {
      void this.player?.seek(Math.round(target * 1000)).catch(() => undefined);
    }
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    void this.player?.setVolume(this.volume).catch(() => undefined);
  }

  getSnapshot(): AudioAdapterSnapshot {
    if (!this.track) {
      return { trackId: null, isPlaying: false, positionSec: 0, volume: this.volume };
    }
    return {
      trackId: this.track.id,
      isPlaying: this.playing && !this.ended,
      // Am Ende exakt die Titellänge, damit die Bridge das Ende sicher erkennt.
      positionSec: this.ended ? this.track.durationSec : this.currentPosition(),
      volume: this.volume,
    };
  }

  /** Trennt den Player vollständig (z. B. beim Abmelden). */
  shutdown(): void {
    this.stop();
    this.player?.disconnect();
    this.player = null;
    this.deviceId = null;
    this.connecting = null;
  }

  // -------------------------------------------------------------------------

  private currentPosition(): number {
    const max = this.track?.durationSec ?? 0;
    if (!this.playing) {
      return clamp(this.basePositionSec, 0, max);
    }
    return clamp(this.basePositionSec + (this.now() - this.playStartedAt) / 1000, 0, max);
  }

  private resetPlaybackState(): void {
    this.track = null;
    this.playing = false;
    this.basePositionSec = 0;
    this.ended = false;
    this.needsRestart = false;
  }

  private requestDeps(): RequestDeps {
    return { getToken: this.getToken, ...(this.fetchFn ? { fetchFn: this.fetchFn } : {}), sleep: this.sleep };
  }

  private async startPlayback(deviceId: string, spotifyId: string, positionMs: number): Promise<void> {
    const request = () =>
      spotifyRequest(
        `/me/player/play?device_id=${encodeURIComponent(deviceId)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uris: [`spotify:track:${spotifyId}`], position_ms: positionMs }),
        },
        this.requestDeps(),
      );
    let response = await request();
    if (response.status === 404) {
      // Das neue Gerät ist bei Spotify oft erst Sekundenbruchteile nach "ready" bekannt.
      await this.sleep(DEVICE_RETRY_DELAY_MS);
      response = await request();
    }
    if (response.ok) {
      return;
    }
    if (response.status === 403) {
      throw new SpotifyApiError(403, t('spotifyPlayer.premium'));
    }
    if (response.status === 404) {
      throw new SpotifyApiError(404, t('spotifyPlayer.deviceNotFound'));
    }
    throw await toApiError(response);
  }

  private connectPlayer(): Promise<string> {
    if (this.deviceId && this.player) {
      return Promise.resolve(this.deviceId);
    }
    this.connecting ??= this.createPlayer().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async createPlayer(): Promise<string> {
    await this.loadSdk();
    const SpotifySdk = window.Spotify;
    if (!SpotifySdk) {
      throw new Error(t('spotifyPlayer.sdkMissing'));
    }
    const player = new SpotifySdk.Player({
      name: PLAYER_NAME,
      getOAuthToken: (callback) => {
        void this.getToken()
          .then(callback)
          .catch(() => undefined);
      },
      volume: this.volume,
    });

    const deviceId = await new Promise<string>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(
        () => fail(new Error(t('spotifyPlayer.readyTimeout'))),
        this.readyTimeoutMs,
      );
      const fail = (error: Error) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(error);
        }
      };
      player.addListener('ready', (data) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve((data as { device_id: string }).device_id);
        }
      });
      player.addListener('not_ready', () => {
        this.deviceId = null;
      });
      // Die Original-Meldung des SDKs bleibt erhalten: sie unterscheidet z. B. fehlendes
      // Widevine/EME (Webview ohne DRM) von anderen Initialisierungsfehlern.
      player.addListener('initialization_error', (data) => {
        const detail = (data as { message?: string } | null)?.message?.trim();
        console.warn('[Coda] Spotify initialization_error:', detail ?? data);
        fail(new Error(detail ? t('spotifyPlayer.unsupportedDetail', { detail }) : t('spotifyPlayer.unsupported')));
      });
      player.addListener('authentication_error', (data) => {
        console.warn('[Coda] Spotify authentication_error:', (data as { message?: string } | null)?.message);
        fail(new Error(t('spotifyPlayer.authError')));
      });
      player.addListener('account_error', (data) => {
        console.warn('[Coda] Spotify account_error:', (data as { message?: string } | null)?.message);
        fail(new Error(t('spotifyPlayer.premium')));
      });
      player.addListener('playback_error', (data) =>
        console.warn('[Coda] Spotify-Wiedergabefehler:', (data as { message?: string }).message),
      );
      player.addListener('player_state_changed', (data) =>
        this.onPlayerState(data as SpotifyPlaybackState | null),
      );
      player.connect().then(
        (connected) => {
          if (!connected) {
            fail(new Error(t('spotifyPlayer.connectFailed')));
          }
        },
        (error: unknown) => fail(error instanceof Error ? error : new Error(t('spotifyPlayer.error'))),
      );
    }).catch((error: unknown) => {
      player.disconnect();
      throw error;
    });

    this.player = player;
    this.deviceId = deviceId;
    void player.activateElement?.().catch(() => undefined);
    return deviceId;
  }

  private markEnded(): void {
    this.ended = true;
    this.playing = false;
    this.needsRestart = true;
  }

  private onPlayerState(state: SpotifyPlaybackState | null): void {
    const spotifyId = this.track?.sourceIds?.spotify;
    if (!state || !this.track || !spotifyId) {
      return;
    }
    const { current_track: current, previous_tracks: previous } = state.track_window;
    // Ein zu Ende gespielter Einzeltitel steht pausiert auf Position 0 und taucht in
    // `previous_tracks` auf.
    if (state.paused && state.position === 0 && previous.some((t) => t.id === spotifyId)) {
      this.markEnded();
      return;
    }
    // Der Player kann auch pausiert kurz vor der Länge stehen bleiben (letzte Meldung z. B. 301,9 s
    // bei 302 s). Dann wäre das Ende nie erreicht und die Playlist spielte nicht weiter.
    if (
      state.paused &&
      current?.id === spotifyId &&
      state.duration > 0 &&
      state.position >= state.duration - END_TOLERANCE_MS
    ) {
      this.markEnded();
      return;
    }
    if (current?.id === spotifyId) {
      this.basePositionSec = state.position / 1000;
      this.playing = !state.paused;
      this.playStartedAt = this.now();
      this.ended = false;
    }
  }
}

/** Gemeinsame Instanz für Adapter-Registry und Abmeldung. */
export const spotifyAdapter = new SpotifyAdapter();
