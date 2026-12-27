import { useCodaStore } from '../store/useCodaStore';
import type { AddTrackInput } from '../store/useCodaStore';
import type { CodaSource } from '../types/music';
import { resolveTrackIds, reviewLibrary } from './syncReview';
import { confirmSync } from './useSyncReviewStore';

/**
 * Übernimmt die gespeicherten Titel eines Dienstes. Fehlt gegenüber dem letzten Import etwas, fragt Coda vorher nach. Coda
 * entfernt nichts; danach gilt der neue Stand als Vergleich für den nächsten Import.
 */
export async function importWithReview<T>(source: CodaSource, inputs: readonly AddTrackInput[], apply: () => T): Promise<T> {
  const before = useCodaStore.getState();
  await confirmSync(reviewLibrary(source, inputs, before.librarySnapshots[source], before.tracks));
  const result = apply();
  const { tracks, setLibrarySnapshot } = useCodaStore.getState();
  setLibrarySnapshot(source, resolveTrackIds(inputs, tracks, source));
  return result;
}
