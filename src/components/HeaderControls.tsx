import { useCallback, useRef } from 'react';
import { ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useT } from '../i18n/react';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
/** Runde Icon-Knöpfe der Kopfzeile; gleiche Größe wie Erscheinungsbild- und +-Knopf. */
export const HEADER_BUTTON = `flex h-9 w-9 items-center justify-center rounded-full border border-coda-border text-coda-textMuted transition-colors duration-150 hover:text-coda-text disabled:cursor-default disabled:opacity-40 disabled:hover:text-coda-textMuted ${FOCUS_RING}`;
/** Feste Plätze der Kopfzeile: sie behalten ihre Breite, auch wenn der Knopf (noch) nicht da ist. */
export const HEADER_SLOT = 'inline-flex h-9 w-9 shrink-0 items-center justify-center';

export interface HistoryButtonsProps {
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
}

/** Zurück und Vor (Verlauf der Ansichtswechsel) ganz links in der Kopfzeile; ohne Ziel deaktiviert. */
export function HistoryButtons({ canGoBack, canGoForward, onBack, onForward }: HistoryButtonsProps) {
  const t = useT();
  return (
    <div role="group" aria-label={t('nav.history')} className="flex shrink-0 items-center gap-2">
      <Tooltip label={t('nav.history.back')} placement="bottom" align="start">
        <button
          type="button"
          onClick={onBack}
          disabled={!canGoBack}
          aria-label={t('nav.history.back')}
          aria-keyshortcuts="Alt+ArrowLeft"
          className={HEADER_BUTTON}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>
      </Tooltip>
      <Tooltip label={t('nav.history.forward')} placement="bottom" align="start">
        <button
          type="button"
          onClick={onForward}
          disabled={!canGoForward}
          aria-label={t('nav.history.forward')}
          aria-keyshortcuts="Alt+ArrowRight"
          className={HEADER_BUTTON}
        >
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </Tooltip>
    </div>
  );
}

/**
 * "Nach oben" als kleiner Knopf der Kopfzeile, nur sichtbar, wenn die Seite gescrollt ist. Der Platz bleibt
 * immer reserviert (leerer Platzhalter), damit die Knöpfe rechts nicht springen. Bei "Bewegung reduzieren"
 * ohne Animation; der Fokus geht an den Anfang des Hauptbereichs statt ins Leere.
 */
export function BackToTopButton({ visible }: { visible: boolean }) {
  const t = useT();
  const reduced = useReducedMotion();
  const slotRef = useRef<HTMLSpanElement>(null);

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    const main = slotRef.current?.closest('main');
    if (main instanceof HTMLElement) {
      main.focus({ preventScroll: true });
    }
  }, [reduced]);

  const label = t('common.backToTop');
  return (
    <span ref={slotRef} data-slot="back-to-top" className={HEADER_SLOT}>
      {visible ? (
        <Tooltip label={label} placement="bottom" align="end">
          <button type="button" onClick={scrollToTop} aria-label={label} className={HEADER_BUTTON}>
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
          </button>
        </Tooltip>
      ) : null}
    </span>
  );
}
