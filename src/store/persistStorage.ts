import type { PersistStorage, StorageValue } from 'zustand/middleware';

/** Fortschritts-only-Änderungen werden höchstens so oft persistiert (der Ticker setzt alle 250 ms). */
export const PROGRESS_PERSIST_INTERVAL_MS = 5000;

/** Rohspeicher (Strings) hinter dem Persist-Adapter, z. B. IndexedDB oder localStorage. */
export interface PersistBackend {
  /** `null`, wenn der Schlüssel fehlt. Wirft, wenn der Speicher nicht lesbar ist. */
  read: (name: string) => Promise<string | null>;
  write: (name: string, text: string) => Promise<void>;
  remove: (name: string) => Promise<void>;
}

export interface ThrottledStorageOptions {
  /** Schlüssel des Zustandsfelds, das häufig ändert und nur gedrosselt geschrieben wird. */
  throttledKey: string;
  intervalMs?: number;
  backend: PersistBackend;
  /** Meldet jedes Schreibergebnis (für die Oberfläche: Speicher voll o. Ä.). */
  onWriteResult?: (error: unknown | null) => void;
}

export interface ThrottledStorage<S extends object> extends PersistStorage<S> {
  /** Schreibt einen ausstehenden Fortschritt sofort und wartet, bis alles geschrieben ist. */
  flush: () => Promise<void>;
  /**
   * Schließt die Schreibsperre wieder (nach einem Hydrationsfehler): Der Zustand im Speicher ist dann
   * nicht der gespeicherte, und ein Schreiben würde die Daten überschreiben.
   */
  lock: () => void;
  /** Ist die Hydration durchgelaufen, sodass geschrieben werden darf? (Tests) */
  isReady: () => boolean;
}

function isStorageValue(value: unknown): value is StorageValue<object> {
  return typeof value === 'object' && value !== null && typeof (value as { state?: unknown }).state === 'object';
}

/**
 * Persist-Speicher für den Coda-Store (async, JSON). Gegenüber dem Standard von zustand:
 *
 * - **Schreibsperre bis zur Hydration.** `persist` ruft `setItem` schon bei jedem `set()`, das vor dem
 *   Ende des (asynchronen) Ladens passiert, mit dem noch leeren Anfangszustand auf. Das würde den
 *   gespeicherten Bestand überschreiben. Bis `getItem` erfolgreich gelesen hat, werden Schreibaufrufe
 *   deshalb verworfen. Kann der Bestand nicht gelesen werden (Fehler, defektes JSON), wirft `getItem`;
 *   die Sperre bleibt zu, und es wird nie über unlesbare Daten geschrieben.
 * - Schreibfehler (z. B. Speicher voll) werden abgefangen. Sonst wirft jedes `set()`, auch der
 *   `setProgress()`-Aufruf des Wiedergabe-Tickers, und die automatische Weiterschaltung bricht ab.
 * - Schreiben ist serialisiert und zusammengefasst: höchstens ein Schreibvorgang läuft, danach zählt nur
 *   der neueste Zustand (jeder Zustand ist vollständig).
 * - Ändert sich seit dem letzten Schreiben nur der Wiedergabefortschritt, wird nicht bei jedem Tick die
 *   komplette Bibliothek serialisiert (Hauptthread), sondern höchstens alle `intervalMs` sowie beim
 *   Ausblenden bzw. Schließen des Fensters.
 */
export function createThrottledStorage<S extends object>({
  throttledKey,
  intervalMs = PROGRESS_PERSIST_INTERVAL_MS,
  backend,
  onWriteResult,
}: ThrottledStorageOptions): ThrottledStorage<S> {
  let ready = false;
  let lastSeen: S | null = null;
  let throttled: { name: string; value: StorageValue<S> } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let queued: { name: string; value: StorageValue<S> } | null = null;
  let draining: Promise<void> | null = null;
  let warned = false;

  const drain = async () => {
    try {
      while (queued) {
        const job = queued;
        queued = null;
        try {
          await backend.write(job.name, JSON.stringify(job.value));
          onWriteResult?.(null);
        } catch (error) {
          onWriteResult?.(error);
          if (!warned) {
            warned = true;
            console.warn(
              '[Coda] Zustand konnte nicht gespeichert werden (Speicher voll?). Wiedergabe läuft weiter.',
              error,
            );
          }
        }
      }
    } finally {
      draining = null;
    }
  };

  const enqueue = (name: string, value: StorageValue<S>) => {
    queued = { name, value };
    draining ??= drain();
  };

  const flush = (): Promise<void> => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (throttled) {
      const { name, value } = throttled;
      throttled = null;
      enqueue(name, value);
    }
    return draining ?? Promise.resolve();
  };

  /** True, wenn sich gegenüber dem zuletzt gesehenen Zustand nur das gedrosselte Feld geändert hat. */
  const onlyThrottledKeyChanged = (state: S): boolean => {
    if (lastSeen === null) {
      return false;
    }
    const previous = lastSeen as Record<string, unknown>;
    const next = state as Record<string, unknown>;
    const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
    for (const key of keys) {
      if (key !== throttledKey && !Object.is(previous[key], next[key])) {
        return false;
      }
    }
    return true;
  };

  if (typeof window !== 'undefined') {
    const flushOnLeave = () => void flush();
    window.addEventListener('pagehide', flushOnLeave);
    window.addEventListener('beforeunload', flushOnLeave);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        void flush();
      }
    });
  }

  return {
    getItem: async (name) => {
      // Wirft bei Lesefehler: zustand meldet das als Hydrationsfehler, die Sperre bleibt zu.
      const raw = await backend.read(name);
      let value: StorageValue<S> | null = null;
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (!isStorageValue(parsed)) {
          throw new Error('Gespeicherter Zustand hat ein unerwartetes Format.');
        }
        value = parsed as StorageValue<S>;
      }
      // Ab hier ist der Bestand gelesen (oder es gibt keinen): Schreiben ist ungefährlich.
      ready = true;
      return value;
    },
    setItem: (name, value) => {
      if (!ready) {
        return;
      }
      const isProgressOnly = onlyThrottledKeyChanged(value.state);
      lastSeen = value.state;
      if (isProgressOnly) {
        throttled = { name, value };
        timer ??= setTimeout(() => void flush(), intervalMs);
        return;
      }
      // Eine inhaltliche Änderung schreibt sofort und enthält den aktuellen Fortschritt gleich mit.
      throttled = null;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      enqueue(name, value);
    },
    removeItem: async (name) => {
      throttled = null;
      queued = null;
      await draining;
      await backend.remove(name);
    },
    flush,
    lock: () => {
      ready = false;
    },
    isReady: () => ready,
  };
}

/** localStorage als Rohspeicher (Rückfall und Quelle der einmaligen Migration). */
export function createLocalStorageBackend(getStorage: () => Storage | undefined = defaultLocalStorage): PersistBackend {
  const storage = () => {
    const s = getStorage();
    if (!s) {
      throw new Error('localStorage nicht verfügbar.');
    }
    return s;
  };
  return {
    read: async (name) => storage().getItem(name),
    write: async (name, text) => storage().setItem(name, text),
    remove: async (name) => storage().removeItem(name),
  };
}

function defaultLocalStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
