import { create } from 'zustand';
import { isEmptyReview } from './syncReview';
import type { SyncReview } from './syncReview';

/** Der Nutzer hat den Sync im Hinweis abgebrochen; es wurde nichts geändert. */
export class SyncCancelledError extends Error {
  constructor() {
    super('sync cancelled');
    this.name = 'SyncCancelledError';
  }
}

interface SyncReviewState {
  pending: SyncReview | null;
  answer: (proceed: boolean) => void;
}

let resolvePending: ((proceed: boolean) => void) | null = null;

/** Offene Rückfrage vor dem Übernehmen eines Syncs; angezeigt von `SyncReviewDialog`. */
export const useSyncReviewStore = create<SyncReviewState>((set) => ({
  pending: null,
  answer: (proceed) => {
    const resolve = resolvePending;
    resolvePending = null;
    set({ pending: null });
    resolve?.(proceed);
  },
}));

/** Letzte gestellte Rückfrage; die nächste wartet auf ihre Antwort. */
let queue: Promise<unknown> = Promise.resolve();

/** Fehlt beim Dienst etwas, fragt Coda nach und wartet; sonst geht es ohne Rückfrage weiter. Wirft bei Abbruch `SyncCancelledError`. */
export function confirmSync(review: SyncReview): Promise<void> {
  if (isEmptyReview(review)) {
    return Promise.resolve();
  }
  // Zwei Dienste können gleichzeitig laden: Rückfragen nacheinander stellen.
  const asked = queue.then(
    () =>
      new Promise<boolean>((resolve) => {
        resolvePending = resolve;
        useSyncReviewStore.setState({ pending: review });
      }),
  );
  queue = asked;
  return asked.then((proceed) => {
    if (!proceed) {
      throw new SyncCancelledError();
    }
  });
}
