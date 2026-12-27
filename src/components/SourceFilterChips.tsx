import { useSourceFilter } from '../hooks/useSourceFilter';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { sourceFilterLabel } from '../utils/formatters';
import { filterSource, onlyFilter } from '../utils/sourceFilters';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

/**
 * Quellen-Chips (Alle, Lokal, Spotify, Apple Music) für jede Ansicht, die Titel, Alben oder Künstler
 * listet. Der Filter liegt einmal im Store und gilt in allen Ansichten gleich: wer auf "Spotify" stellt,
 * sieht Titel, Alben und Künstler von Spotify, bis er zurückstellt. Angeboten werden nur Quellen mit
 * Titeln (oder verbundene). Liegen Titel der gewählten Quelle auch bei anderen, grenzt "Nur bei …" weiter ein; ein nicht mehr angebotener Filter fällt auf "Alle" zurück (useSourceFilter).
 */
export function SourceFilterChips({ className = 'mt-4' }: { className?: string }) {
  const t = useT();
  const { available, effective } = useSourceFilter();
  const setSourceFilter = useCodaStore((s) => s.setSourceFilter);
  const source = filterSource(effective);
  const only = source ? onlyFilter(source) : null;
  // "Nur bei …" steht hinter den Quellen und nur für die gewählte; ihr Chip bleibt dabei gedrückt.
  const shown = available.filter((id) => id === only || id === 'all' || id === filterSource(id));

  return (
    <div className={`flex flex-wrap gap-2 ${className}`} role="group" aria-label={t('tracks.filterGroup')}>
      {shown.map((id) => {
        const isActive = effective === id || source === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={isActive}
            onClick={() => setSourceFilter(id === only && effective === id && source ? source : id)}
            className={`rounded-full border px-3.5 py-1 text-sm transition-colors duration-150 ${FOCUS_RING} ${
              isActive
                ? 'border-coda-accentText bg-coda-accent font-medium text-coda-onAccent'
                : 'border-coda-border text-coda-textMuted hover:text-coda-text'
            }`}
          >
            {sourceFilterLabel(id)}
          </button>
        );
      })}
    </div>
  );
}
