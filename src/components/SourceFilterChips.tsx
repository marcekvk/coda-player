import { useSourceFilter } from '../hooks/useSourceFilter';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { sourceLabel } from '../utils/formatters';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

/**
 * Quellen-Chips (Alle, Lokal, Spotify, Apple Music) für jede Ansicht, die Titel, Alben oder Künstler
 * listet. Der Filter liegt einmal im Store und gilt in allen Ansichten gleich: wer auf "Spotify" stellt,
 * sieht Titel, Alben und Künstler von Spotify, bis er zurückstellt. Angeboten werden nur Quellen mit
 * Titeln (oder verbundene); ein nicht mehr angebotener Filter fällt auf "Alle" zurück (useSourceFilter).
 */
export function SourceFilterChips({ className = 'mt-4' }: { className?: string }) {
  const t = useT();
  const { available, effective } = useSourceFilter();
  const setSourceFilter = useCodaStore((s) => s.setSourceFilter);

  return (
    <div className={`flex flex-wrap gap-2 ${className}`} role="group" aria-label={t('tracks.filterGroup')}>
      {available.map((id) => {
        const isActive = effective === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={isActive}
            onClick={() => setSourceFilter(id)}
            className={`rounded-full border px-3.5 py-1 text-sm transition-colors duration-150 ${FOCUS_RING} ${
              isActive
                ? 'border-coda-accentText bg-coda-accent font-medium text-coda-onAccent'
                : 'border-coda-border text-coda-textMuted hover:text-coda-text'
            }`}
          >
            {id === 'all' ? t('tracks.filterAll') : sourceLabel(id)}
          </button>
        );
      })}
    </div>
  );
}
