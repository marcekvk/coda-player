import type { CodaTrack } from '../types/music';
import { t } from '../i18n';
import type { AudioAdapterSnapshot, AudioSourceAdapter } from './sourceAdapter';
import { loadLocalFile } from './localFileStore';
import { isTauri } from '../platform/isTauri';
import { markFilesMissing, markFilesRestored } from '../localSources/localLibrary';
import { getLocalBridge } from '../localSources/scanService';
import { audioUrl } from '../localSources/tauriLocal';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * Echte Wiedergabe lokaler Dateien über ein HTMLAudioElement. Zwei Wege:
 * - Titel mit `localPath` (Ordner-Quelle, nur App): die Datei bleibt, wo sie ist, und wird direkt
 *   vom Pfad über das Protokoll `coda-media` gestreamt (Bereichsanfragen, nichts wird kopiert).
 * - Alle anderen (Dateiimport im Browser): die Datei wird pro Track aus IndexedDB geladen (siehe
 *   `localFileStore`) und als Object-URL abgespielt.
 */
export class LocalFileAdapter implements AudioSourceAdapter {
  readonly source = 'local' as const;
  private audio: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private track: CodaTrack | null = null;
  private ended = false;
  private volume = 0.8;
  /** Erhöht sich bei jedem play()/stop(); veraltete, noch laufende play()-Aufrufe brechen ab. */
  private generation = 0;

  canPlay(track: CodaTrack): boolean {
    return track.sources.includes('local');
  }

  async play(track: CodaTrack): Promise<void> {
    if (!this.canPlay(track)) {
      throw new Error(t('local.noLocalSource', { id: track.id }));
    }
    this.release();
    const generation = ++this.generation;

    let src: string;
    if (track.localPath) {
      const url = await this.pathUrl(track, track.localPath);
      if (generation !== this.generation) {
        return;
      }
      src = url;
    } else {
      const blob = await loadLocalFile(track.id).catch(() => null);
      if (generation !== this.generation) {
        return;
      }
      if (!blob) {
        throw new Error(t('local.noFile'));
      }
      this.objectUrl = URL.createObjectURL(blob);
      src = this.objectUrl;
    }

    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = this.volume;
    audio.src = src;
    audio.addEventListener('ended', () => {
      if (this.audio === audio) {
        this.ended = true;
      }
    });
    this.audio = audio;
    this.track = track;
    this.ended = false;

    try {
      await audio.play();
    } catch (error) {
      if (generation !== this.generation) {
        return; // durch einen neueren Aufruf unterbrochen, kein echter Fehler
      }
      this.release();
      const blocked = error instanceof DOMException && error.name === 'NotAllowedError';
      if (!blocked && track.localPath) {
        throw new Error(await this.describePathFailure(track, track.localPath));
      }
      throw new Error(
        blocked
          ? t('local.blocked')
          : t('local.unplayable'),
      );
    }
  }

  /**
   * URL einer Datei aus einer Ordner-Quelle. Ein als fehlend markierter Titel wird vorab geprüft: ist
   * die Datei wieder da (Festplatte angeschlossen), wird die Markierung aufgehoben, sonst gibt es
   * eine verständliche Meldung statt eines stummen Fehlers.
   */
  private async pathUrl(track: CodaTrack, path: string): Promise<string> {
    if (!isTauri()) {
      throw new Error(t('local.folderOnlyInApp'));
    }
    if (track.missing) {
      const status = await getLocalBridge().fileStatus(path).catch(() => 'ok' as const);
      if (status === 'missing') {
        throw new Error(t('local.fileMissing', { title: track.title }));
      }
      if (status === 'ok') {
        markFilesRestored([path]);
      }
    }
    return audioUrl(path);
  }

  /** Warum ließ sich die Datei nicht abspielen: fehlt sie, fehlt die Freigabe, oder ist das Format unbekannt? */
  private async describePathFailure(track: CodaTrack, path: string): Promise<string> {
    const status = await getLocalBridge().fileStatus(path).catch(() => 'ok' as const);
    if (status === 'missing') {
      markFilesMissing([path]);
      return t('local.fileMissing', { title: track.title });
    }
    if (status === 'denied') {
      return t('local.notAuthorized');
    }
    return t('local.unplayable');
  }

  pause(): void {
    this.audio?.pause();
  }

  async resume(): Promise<void> {
    const audio = this.audio;
    if (!audio) {
      return;
    }
    if (this.ended) {
      audio.currentTime = 0;
      this.ended = false;
    }
    try {
      await audio.play();
    } catch (error) {
      console.warn('[Coda] Fortsetzen fehlgeschlagen:', error);
    }
  }

  stop(): void {
    this.generation += 1;
    this.release();
  }

  seek(sec: number): void {
    if (!this.audio || !this.track) {
      return;
    }
    const max = Number.isFinite(this.audio.duration) ? this.audio.duration : this.track.durationSec;
    this.audio.currentTime = clamp(sec, 0, max);
    this.ended = false;
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    if (this.audio) {
      this.audio.volume = this.volume;
    }
  }

  getSnapshot(): AudioAdapterSnapshot {
    const audio = this.audio;
    if (!audio || !this.track) {
      return { trackId: null, isPlaying: false, positionSec: 0, volume: this.volume };
    }
    return {
      trackId: this.track.id,
      isPlaying: !audio.paused && !this.ended,
      // Am Ende exakt die Track-Dauer melden, damit die Bridge das Ende erkennt
      // (die gespeicherte Dauer ist aufgerundet, audio.currentTime kann knapp darunter bleiben).
      positionSec: this.ended ? this.track.durationSec : audio.currentTime,
      volume: this.volume,
    };
  }

  private release(): void {
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
      this.audio = null;
    }
    if (this.objectUrl) {
      // Nur Browser-Importe haben eine Object-URL; Titel aus Ordner-Quellen werden direkt gestreamt.
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    this.track = null;
    this.ended = false;
  }
}
