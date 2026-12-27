import { t } from '../i18n';
import type { CodaSource, CodaTrack } from '../types/music';
import { tidalAdapter } from '../tidal/tidalAdapter';
import { spotifyAdapter } from '../spotify/spotifyAdapter';
import { LocalFileAdapter } from './localFileAdapter';

/**
 * Abstraktion über eine Wiedergabequelle (lokale Datei, Spotify, Apple Music).
 *
 * Der Store kennt keine Adapter: er hält nur den UI-Zustand. Eine Bridge-Schicht
 * (`useAudioBridge`) wählt per `getAdapterForSource` den passenden Adapter und spiegelt
 * Store-Aktionen (play/pause/seek/volume) auf ihn.
 *
 * Andockpunkte für native Plattformen:
 * - Tauri (macOS): `LocalFileAdapter` liest Dateien über `@tauri-apps/plugin-fs`
 *   bzw. `convertFileSrc` und spielt sie über ein natives oder Web-Audio-Backend.
 * - Capacitor (iOS): `LocalFileAdapter` über `@capacitor/filesystem` bzw. ein
 *   natives Audio-Plugin (Hintergrundwiedergabe, Lockscreen-Controls).
 * - Spotify / Apple Music: Adapter auf Basis von Web Playback SDK bzw. MusicKit JS
 *   (Web) oder den jeweiligen nativen SDKs.
 * Jede Implementierung erfüllt nur dieses Interface, Store und UI bleiben unverändert.
 */
export interface AudioSourceAdapter {
  readonly source: CodaSource;
  /** `play` übergibt den Titel an eine andere App; Coda selbst spielt nichts ab (Tidal). */
  readonly playsExternally?: boolean;
  canPlay(track: CodaTrack): boolean;
  play(track: CodaTrack): Promise<void>;
  pause(): void;
  resume(): Promise<void>;
  stop(): void;
  seek(sec: number): void;
  /** Lautstärke im Bereich 0 bis 1. */
  setVolume(volume: number): void;
  getSnapshot(): AudioAdapterSnapshot;
}

export interface AudioAdapterSnapshot {
  trackId: string | null;
  isPlaying: boolean;
  positionSec: number;
  volume: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * Stub-Adapter ohne echte Audioausgabe und ohne SDK-Aufrufe. Simuliert nur den
 * Wiedergabezustand, damit UI und Store ohne native Plattform entwickelt werden
 * können. Die Position läuft während der Wiedergabe anhand der Uhrzeit weiter
 * (wie bei einem echten Player); die Bridge liest sie per `getSnapshot()` aus.
 */
export class StubAudioAdapter implements AudioSourceAdapter {
  readonly source: CodaSource;
  private readonly now: () => number;
  private currentTrack: CodaTrack | null = null;
  private playing = false;
  /** Position zum Zeitpunkt `playStartedAt` bzw. beim Pausieren. */
  private basePositionSec = 0;
  private playStartedAt = 0;
  private volume = 0.8;

  /** `now` liefert Millisekunden; austauschbar für Tests. */
  constructor(source: CodaSource, now: () => number = () => Date.now()) {
    this.source = source;
    this.now = now;
  }

  canPlay(track: CodaTrack): boolean {
    return track.sources.includes(this.source);
  }

  async play(track: CodaTrack): Promise<void> {
    if (!this.canPlay(track)) {
      throw new Error(t('adapter.cannotPlay', { source: this.source, id: track.id }));
    }
    this.basePositionSec = this.currentTrack?.id === track.id ? this.currentPosition() : 0;
    this.currentTrack = track;
    this.playing = true;
    this.playStartedAt = this.now();
  }

  pause(): void {
    this.basePositionSec = this.currentPosition();
    this.playing = false;
  }

  async resume(): Promise<void> {
    if (this.currentTrack && !this.playing) {
      this.playing = true;
      this.playStartedAt = this.now();
    }
  }

  stop(): void {
    this.playing = false;
    this.basePositionSec = 0;
    this.currentTrack = null;
  }

  seek(sec: number): void {
    const max = this.currentTrack?.durationSec ?? 0;
    this.basePositionSec = clamp(sec, 0, max);
    this.playStartedAt = this.now();
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
  }

  getSnapshot(): AudioAdapterSnapshot {
    return {
      trackId: this.currentTrack?.id ?? null,
      isPlaying: this.playing,
      positionSec: this.currentPosition(),
      volume: this.volume,
    };
  }

  private currentPosition(): number {
    const max = this.currentTrack?.durationSec ?? 0;
    if (!this.playing) {
      return clamp(this.basePositionSec, 0, max);
    }
    const elapsedSec = (this.now() - this.playStartedAt) / 1000;
    return clamp(this.basePositionSec + elapsedSec, 0, max);
  }
}

// TODO(Tauri/Capacitor): hier native Adapter registrieren, z. B. per Plattform-Erkennung.
const adapters: Record<CodaSource, AudioSourceAdapter> = {
  // Browser: echte Wiedergabe über IndexedDB + HTMLAudioElement. Unter Tauri/Capacitor per registerAdapter ersetzen.
  local: new LocalFileAdapter(),
  // Web Playback SDK (Premium). Lädt das SDK erst bei der ersten Spotify-Wiedergabe.
  spotify: spotifyAdapter,
  tidal: tidalAdapter,
  apple: new StubAudioAdapter('apple'),
};

export function getAdapterForSource(source: CodaSource): AudioSourceAdapter {
  return adapters[source];
}

/** Ersetzt den Adapter einer Quelle, z. B. beim App-Start unter Tauri oder Capacitor. */
export function registerAdapter(adapter: AudioSourceAdapter): void {
  adapters[adapter.source] = adapter;
}
