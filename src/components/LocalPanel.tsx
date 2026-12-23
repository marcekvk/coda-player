import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { rereadLocalMetadata } from '../adapters/localMetadata';
import type { RereadSummary } from '../adapters/localMetadata';
import { t as translateNow } from '../i18n';
import { useT } from '../i18n/react';
import { isTauri } from '../platform/isTauri';
import { useCodaStore } from '../store/useCodaStore';
import { LocalFoldersPanel } from './LocalFoldersPanel';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const SECONDARY_BUTTON = `rounded-lg border border-coda-border px-4 py-2 text-sm text-coda-text transition-colors hover:bg-coda-base disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`;

const MAX_LISTED_FAILURES = 5;

/** Zusammenfassung des Neu-Einlesens als Satz für die Statusmeldung. */
export function describeRereadSummary(summary: RereadSummary): string {
  if (summary.total === 0) {
    return translateNow('local.summary.none');
  }
  const parts = [
    translateNow('local.summary.updated', { updated: summary.updated, total: summary.total }),
    translateNow('local.summary.unchanged', { count: summary.unchanged }),
  ];
  if (summary.merged > 0) {
    parts.push(translateNow('local.summary.merged', { count: summary.merged }));
  }
  if (summary.missingFile > 0) {
    parts.push(translateNow('local.summary.missing', { count: summary.missingFile }));
  }
  if (summary.failed.length > 0) {
    const more =
      summary.failed.length > MAX_LISTED_FAILURES
        ? translateNow('local.summary.more', { count: summary.failed.length - MAX_LISTED_FAILURES })
        : '';
    parts.push(
      translateNow('local.summary.failed', {
        names: `${summary.failed.slice(0, MAX_LISTED_FAILURES).join(', ')}${more}`,
      }),
    );
  }
  return parts.join(' · ');
}

export interface LocalPanelProps {
  /** Austauschbar für Tests. */
  reread?: typeof rereadLocalMetadata;
}

/** Aktionen der lokalen Quelle: Dateien wählen und Metadaten aus den gespeicherten Dateien neu lesen. */
export function LocalPanel({ reread = rereadLocalMetadata }: LocalPanelProps) {
  const t = useT();
  const localCount = useCodaStore(
    (s) => s.tracks.filter((t) => t.sources.includes('local') && !t.localPath).length,
  );
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const handleReread = async () => {
    setBusy(true);
    setMessage(null);
    setProgress(null);
    try {
      const summary = await reread({ onProgress: (done, total) => setProgress({ done, total }) });
      setMessage({ kind: 'info', text: describeRereadSummary(summary) });
    } catch (error) {
      setMessage({
        kind: 'error',
        text: error instanceof Error ? error.message : t('local.err.read'),
      });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void handleReread()}
          disabled={busy || localCount === 0}
          className={SECONDARY_BUTTON}
        >
          {busy ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {progress ? `${progress.done} / ${progress.total}` : t('common.reading')}
            </span>
          ) : (
            t('local.reread')
          )}
        </button>
      </div>
      <p className="text-xs text-coda-textMuted">
        {t('local.rereadHint')}
      </p>
      {message ? (
        <p
          role={message.kind === 'error' ? 'alert' : 'status'}
          className={`break-words rounded-lg border border-coda-border bg-coda-base px-3 py-2 text-xs ${
            message.kind === 'error' ? 'text-coda-danger' : 'text-coda-text'
          }`}
        >
          {message.text}
        </p>
      ) : null}
      {/* Ordner-Quellen, Musikordner und der Start-Check gibt es nur in der App; im Browser steht stattdessen ein Hinweis. */}
      {isTauri() ? (
        <LocalFoldersPanel />
      ) : (
        <p data-testid="local-browser-hint" className="rounded-lg border border-coda-border bg-coda-base px-3 py-2 text-xs text-coda-textMuted">
          {t('local.browserOnly')}
        </p>
      )}
    </div>
  );
}
