import { idbClear, idbGet } from '../store/idbKv';
import { resetPersistStatus } from '../store/persistStatus';
import { STORE_KEY, persistStorage, useCodaStore } from '../store/useCodaStore';

/** Wartet, bis der Store aus dem Speicher geladen ist (die Hydration läuft asynchron). */
export function waitForHydration(): Promise<void> {
  return new Promise((resolve) => {
    if (useCodaStore.persist.hasHydrated()) {
      resolve();
      return;
    }
    const unsubscribe = useCodaStore.persist.onFinishHydration(() => {
      unsubscribe();
      resolve();
    });
  });
}

/** Gespeicherter Zustand `{ state, version }` aus IndexedDB, nachdem alle Schreibvorgänge durch sind. */
export async function readPersistedState<T = Record<string, unknown>>(): Promise<{
  version: number;
  state: T;
} | null> {
  await waitForHydration();
  await persistStorage.flush();
  const raw = await idbGet(STORE_KEY);
  return raw === null ? null : (JSON.parse(raw) as { version: number; state: T });
}

/** Leert IndexedDB-Speicher und alten localStorage-Eintrag und setzt den Status zurück. */
export async function resetPersistedStorage(): Promise<void> {
  await persistStorage.flush();
  await idbClear();
  localStorage.removeItem(STORE_KEY);
  resetPersistStatus();
}
