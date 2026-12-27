import type { AudioAdapterSnapshot, AudioSourceAdapter } from '../adapters/sourceAdapter';
import { t } from '../i18n';
import type { CodaTrack } from '../types/music';
import { openInTidal, tidalTrackTarget } from './openInTidal';
import type { TidalTarget } from './openInTidal';

/**
 * Tidal-Titel spielt Coda nicht selbst ab: Tidal gibt fremden Apps nur Vorschauen frei. "Abspielen" öffnet den Titel in
 * Tidal; `playsExternally` sagt der Audio-Bridge, dass Coda danach nicht als "läuft" gilt.
 */
export class TidalAdapter implements AudioSourceAdapter {
  readonly source = 'tidal' as const;
  readonly playsExternally = true;
  private readonly open: (target: TidalTarget) => Promise<void>;

  constructor(open: (target: TidalTarget) => Promise<void> = openInTidal) {
    this.open = open;
  }

  canPlay(track: CodaTrack): boolean {
    return tidalTrackTarget(track) !== null;
  }

  async play(track: CodaTrack): Promise<void> {
    const target = tidalTrackTarget(track);
    if (!target) {
      throw new Error(t('tidal.msg.noId'));
    }
    try {
      await this.open(target);
    } catch {
      throw new Error(t('tidal.msg.openFailed'));
    }
  }

  pause(): void {}

  async resume(): Promise<void> {}

  stop(): void {}

  seek(): void {}

  setVolume(): void {}

  getSnapshot(): AudioAdapterSnapshot {
    return { trackId: null, isPlaying: false, positionSec: 0, volume: 0.8 };
  }
}

/** Die App-weite Instanz; `registerAdapter` kann sie bei Bedarf ersetzen. */
export const tidalAdapter = new TidalAdapter();
