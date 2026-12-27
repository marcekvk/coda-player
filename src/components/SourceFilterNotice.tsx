import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import type { SourceFilter } from '../types/music';
import { sourceFilterLabel } from '../utils/formatters';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

function useResetFilter() {
  return useCodaStore((s) => s.setSourceFilter);
}

/** Leerzustand, wenn der Quellenfilter eine Liste scheinbar leert: Hinweis mit Knopf "Filter zurücksetzen". */
export function SourceFilterEmpty({ filter, className = 'mt-10' }: { filter: Exclude<SourceFilter, 'all'>; className?: string }) {
  const t = useT();
  const setSourceFilter = useResetFilter();
  return (
    <div data-testid="source-filter-empty" className={`flex flex-col items-center gap-3 text-center ${className}`}>
      <p role="status" className="text-sm text-coda-textMuted">
        {t('tracks.filteredEmpty', { source: sourceFilterLabel(filter) })}
      </p>
      <button
        type="button"
        onClick={() => setSourceFilter('all')}
        className={`rounded-full border border-coda-border px-4 py-1.5 text-sm text-coda-text transition-colors hover:bg-coda-raised ${FOCUS_RING}`}
      >
        {t('tracks.resetFilter')}
      </button>
    </div>
  );
}

/** Kleiner Hinweis über einer Liste, die der Quellenfilter kürzt: "Gefiltert nach Lokal – Alle anzeigen". */
export function SourceFilterNotice({ filter, className = 'mt-3' }: { filter: Exclude<SourceFilter, 'all'>; className?: string }) {
  const t = useT();
  const setSourceFilter = useResetFilter();
  return (
    <p data-testid="source-filter-notice" className={`flex flex-wrap items-center gap-x-1.5 text-xs text-coda-textMuted ${className}`}>
      <span>{t('tracks.filteredNotice', { source: sourceFilterLabel(filter) })}</span>
      <button
        type="button"
        onClick={() => setSourceFilter('all')}
        className={`rounded text-coda-accentText underline-offset-2 hover:underline ${FOCUS_RING}`}
      >
        {t('tracks.showAll')}
      </button>
    </p>
  );
}
