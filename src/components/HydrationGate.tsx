import { useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { useT } from '../i18n/react';
import { usePersistStatus } from '../store/persistStatus';
import { useCodaStore } from '../store/useCodaStore';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

/** Ist der Zustand aus dem Speicher geladen? (`persist` hydriert asynchron aus IndexedDB.) */
export function useStoreHydrated(): boolean {
  return useSyncExternalStore(
    (listener) => useCodaStore.persist.onFinishHydration(listener),
    () => useCodaStore.persist.hasHydrated(),
    () => false,
  );
}

/** Hinweise zu Umstellung und Speicherfehlern; Fehler bleiben stehen, die Erfolgsmeldung ist schließbar. */
function PersistNotice() {
  const t = useT();
  const migration = usePersistStatus((s) => s.migration);
  const backend = usePersistStatus((s) => s.backend);
  const writeFailed = usePersistStatus((s) => s.writeFailed);
  const [dismissed, setDismissed] = useState<string | null>(null);

  let key: 'store.writeFailed' | 'store.migrationFailed' | 'store.idbUnavailable' | 'store.migrated' | null = null;
  if (writeFailed) {
    key = 'store.writeFailed';
  } else if (migration === 'failed') {
    key = 'store.migrationFailed';
  } else if (backend === 'localStorage') {
    key = 'store.idbUnavailable';
  } else if (migration === 'migrated') {
    key = 'store.migrated';
  }
  if (!key || dismissed === key) {
    return null;
  }
  const isError = key !== 'store.migrated';
  return (
    <p
      role={isError ? 'alert' : 'status'}
      className="fixed right-4 top-10 z-[60] flex max-w-sm items-start gap-3 rounded-card border border-coda-border bg-coda-surface px-4 py-3 text-sm text-coda-text shadow-lg"
    >
      <span className="min-w-0 break-words">{t(key)}</span>
      <button
        type="button"
        onClick={() => setDismissed(key)}
        aria-label={t('common.closeMessage')}
        className={`shrink-0 rounded text-coda-textMuted hover:text-coda-text ${FOCUS_RING}`}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </p>
  );
}

/**
 * Zeigt bis zum Ende der (asynchronen) Hydration einen neutralen Ladezustand statt der App. So sieht
 * niemand einen leeren Bestand, und nichts kann vor dem Laden geändert werden. Ist der Bestand nicht
 * lesbar, bleibt die App gesperrt (nichts wird überschrieben) und eine verständliche Meldung erscheint.
 */
export function HydrationGate({ children }: { children: ReactNode }) {
  const t = useT();
  const hydrated = useStoreHydrated();
  const loadError = usePersistStatus((s) => s.loadError);

  if (loadError) {
    return (
      <div role="alert" className="flex min-h-screen flex-col items-center justify-center gap-3 bg-coda-base p-8 text-center text-coda-text">
        <h1 className="text-xl font-semibold">{t('store.loadFailed.title')}</h1>
        <p className="max-w-md text-sm text-coda-textMuted">{t('store.loadFailed.text')}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className={`rounded-full border border-coda-border px-4 py-2 text-sm hover:bg-coda-surface ${FOCUS_RING}`}
        >
          {t('store.loadFailed.reload')}
        </button>
      </div>
    );
  }
  if (!hydrated) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="flex min-h-screen items-center justify-center bg-coda-base text-sm text-coda-textMuted"
      >
        {t('store.loading')}
      </div>
    );
  }
  return (
    <>
      <PersistNotice />
      {children}
    </>
  );
}
