import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useT } from '../i18n/react';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

/** Ab dieser Scroll-Tiefe (px) erscheint der Kopf; darüber bleibt er verborgen und verdeckt den Anfang nicht. */
export const STICKY_HEADER_THRESHOLD = 300;

/** Ob die Seite weit genug gescrollt ist; hört passiv auf `scroll` und liest beim Einhängen den Ausgangswert. */
export function useScrolledPast(threshold: number): boolean {
  const [past, setPast] = useState(() => typeof window !== 'undefined' && window.scrollY > threshold);
  useEffect(() => {
    const update = () => setPast(window.scrollY > threshold);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, [threshold]);
  return past;
}

export interface StickyViewHeaderProps {
  /** Titel der aktuellen Ansicht (Ansicht, Playlist- oder Künstlername); wird bei Platzmangel gekürzt. */
  title: string;
  /** Abstand zum oberen Rand in px, damit der Kopf unter der Suchleiste (bzw. der Seitenleiste) hängt. */
  top?: number;
  /** Scroll-Tiefe in px, ab der der Kopf erscheint. */
  threshold?: number;
  /** Zusätzliche Klassen (z. B. Platz für den Tauri-Ziehstreifen). */
  className?: string;
}

/**
 * Schmaler Kopf unter der globalen Suchleiste: links der Titel der Ansicht, rechts "Nach oben". Er klebt
 * beim Scrollen am oberen Rand und erscheint erst nach `threshold` px, damit er den Anfang der Liste nicht
 * verdeckt. Er ist eine gewöhnliche Tab-Station (keine Fokusfalle) und scrollt bei "Bewegung reduzieren"
 * ohne Animation. Die Position hängt an keiner Layoutbreite: `top` kommt vom Aufrufer.
 */
export function StickyViewHeader({ title, top = 0, threshold = STICKY_HEADER_THRESHOLD, className = '' }: StickyViewHeaderProps) {
  const t = useT();
  const reduced = useReducedMotion();
  const visible = useScrolledPast(threshold);
  const rootRef = useRef<HTMLDivElement>(null);

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    // Der Kopf verschwindet gleich: der Fokus geht an den Anfang des Hauptbereichs statt ins Leere.
    const main = rootRef.current?.closest('main');
    if (main instanceof HTMLElement) {
      main.focus({ preventScroll: true });
    }
  }, [reduced]);

  if (!visible) {
    return null;
  }

  const label = t('common.backToTop');
  return (
    <div
      ref={rootRef}
      data-testid="sticky-view-header"
      style={{ top }}
      className={`sticky z-30 -mx-4 flex min-w-0 items-center justify-between gap-3 border-b border-coda-borderSoft bg-coda-base/95 px-4 py-1.5 backdrop-blur md:-mx-8 md:px-8 lg:-mx-12 lg:px-12 ${className}`}
    >
      <p className="min-w-0 truncate text-sm font-medium text-coda-text">{title}</p>
      <Tooltip label={label} align="end" placement="bottom" className="inline-flex shrink-0">
        <button
          type="button"
          onClick={scrollToTop}
          aria-label={label}
          className={`inline-flex items-center rounded-full border border-coda-border p-1.5 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
        >
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </button>
      </Tooltip>
    </div>
  );
}
