import type { CodaTrack } from '../types/music';

/**
 * Ob Coda den Titel über seine aktive Quelle selbst abspielt. Tidal gibt fremden Apps nur Vorschauen frei; solche Titel
 * werden in Tidal geöffnet und in Warteschlange und "Weiter" übersprungen.
 */
export function playsInCoda(track: Pick<CodaTrack, 'activeSource'>): boolean {
  return track.activeSource !== 'tidal';
}
