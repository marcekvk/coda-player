import { useCodaStore } from '../store/useCodaStore';
import type { CollectionRecord } from '../types/music';
import { findVinylRecord, vinylIndex } from '../utils/records';

/**
 * Der Eintrag der Plattensammlung, der ein Album der Kollektion auf Vinyl (Vinyl, Single, EP) kennzeichnet, oder
 * `undefined`. Der Index je `records`-Array wird gemerkt: viele Albumkarten teilen sich einen Durchlauf.
 */
export function useVinylRecord(album: {
  key: string;
  artist: string;
  title: string;
  isNoAlbum?: boolean;
}): CollectionRecord | undefined {
  const records = useCodaStore((s) => s.records);
  return findVinylRecord(vinylIndex(records), album);
}
