import { forwardRef, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { HTMLAttributes, KeyboardEvent, ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useT } from '../i18n/react';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const ARROW_BUTTON = `inline-flex h-8 w-8 items-center justify-center rounded-full border border-coda-border text-coda-textMuted transition-colors hover:text-coda-text disabled:cursor-default disabled:opacity-40 disabled:hover:text-coda-textMuted ${FOCUS_RING}`;
/** Ein Klick auf den Pfeil blättert um diesen Anteil der sichtbaren Breite. */
const PAGE_FRACTION = 0.8;

export interface RowHeaderProps {
  headingId: string;
  title: string;
  subtitle?: string;
  /** Überschriftenebene; Home und Ansichten nutzen Abschnitte (h3). */
  level?: 2 | 3;
  /** Rechts in der Kopfzeile: "Alle anzeigen", Pfeile. */
  actions?: ReactNode;
}

/** Kopfzeile einer Reihe oder eines Abschnitts: Überschrift, Untertitel, Aktionen rechts. */
export function RowHeader({ headingId, title, subtitle, level = 3, actions }: RowHeaderProps) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <Heading id={headingId} className="truncate text-xl font-semibold tracking-tight text-coda-text">
          {title}
        </Heading>
        {subtitle ? <p className="mt-0.5 text-sm text-coda-textMuted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** Der Textknopf "Alle anzeigen" einer Kopfzeile. */
export function ShowAllButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded text-sm text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
    >
      {label}
    </button>
  );
}

export interface HorizontalRowProps {
  title: string;
  subtitle?: string;
  /** Name der Liste für Hilfstechnik; Standard: der Titel. */
  listLabel?: string;
  /** Knopf "Alle anzeigen" rechts in der Kopfzeile (führt zur vollständigen Ansicht oder Liste). */
  showAll?: { label: string; onClick: () => void };
  /** Weitere Knöpfe links vom "Alle anzeigen" (z. B. "Neu mischen"). */
  extraActions?: ReactNode;
  headingLevel?: 2 | 3;
  /** Gesetzt: Hinweis statt der Liste (leere Reihe, z. B. "Meine Auswahl"). */
  empty?: ReactNode;
  /** Die Einträge: `HorizontalRowItem`. */
  children?: ReactNode;
  className?: string;
}

const ITEM_SIZES = {
  /** Albumkarten und Playlist-Kacheln. */
  card: 'w-40 sm:w-44',
  /** Künstler mit rundem Avatar. */
  avatar: 'w-28 sm:w-32',
  /** Ordner. */
  compact: 'w-36 sm:w-40',
} as const;

export interface HorizontalRowItemProps extends HTMLAttributes<HTMLLIElement> {
  size?: keyof typeof ITEM_SIZES;
}

/** Ein Eintrag der Reihe: feste Breite, rastet beim Scrollen am linken Rand ein. */
export const HorizontalRowItem = forwardRef<HTMLLIElement, HorizontalRowItemProps>(function HorizontalRowItem(
  { size = 'card', className = '', children, ...rest },
  ref,
) {
  return (
    <li ref={ref} className={`${ITEM_SIZES[size]} shrink-0 snap-start ${className}`} {...rest}>
      {children}
    </li>
  );
});

interface ScrollState {
  overflowing: boolean;
  atStart: boolean;
  atEnd: boolean;
}

const INITIAL_SCROLL: ScrollState = { overflowing: false, atStart: true, atEnd: true };

/**
 * Wiederverwendbare horizontale Reihe: Überschrift, optionaler Untertitel, eine Reihe Karten, die per
 * Wischen, Trackpad, Pfeilknöpfen (ab md, nur wenn die Reihe überläuft) oder Tastatur scrollt. Die
 * Scrollleiste ist verborgen (`no-scrollbar`), der Überlauf bleibt auf die Liste begrenzt: die Seite
 * bekommt keinen horizontalen Scrollbalken. Tastatur: Tab erreicht jede Karte (der Browser scrollt sie
 * ins Bild), Pfeil links/rechts springt zur Nachbarkarte.
 */
export function HorizontalRow({
  title,
  subtitle,
  listLabel,
  showAll,
  extraActions,
  headingLevel = 3,
  empty,
  children,
  className = '',
}: HorizontalRowProps) {
  const t = useT();
  const reduced = useReducedMotion();
  const headingId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [scroll, setScroll] = useState<ScrollState>(INITIAL_SCROLL);
  const isEmpty = Boolean(empty);

  const measure = useCallback(() => {
    const list = listRef.current;
    if (!list) {
      return;
    }
    const next: ScrollState = {
      overflowing: list.scrollWidth - list.clientWidth > 1,
      atStart: list.scrollLeft <= 1,
      atEnd: list.scrollLeft + list.clientWidth >= list.scrollWidth - 1,
    };
    setScroll((prev) =>
      prev.overflowing === next.overflowing && prev.atStart === next.atStart && prev.atEnd === next.atEnd
        ? prev
        : next,
    );
  }, []);

  // Nach jedem Rendern messen (Einträge können sich ändern); der Vergleich oben verhindert Schleifen.
  useLayoutEffect(measure);

  useEffect(() => {
    window.addEventListener('resize', measure);
    const list = listRef.current;
    const observer = typeof ResizeObserver === 'undefined' || !list ? null : new ResizeObserver(measure);
    if (list) {
      observer?.observe(list);
    }
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [measure, isEmpty]);

  const page = (direction: 1 | -1) => {
    const list = listRef.current;
    if (!list) {
      return;
    }
    const left = direction * Math.max(1, list.clientWidth * PAGE_FRACTION);
    if (typeof list.scrollBy === 'function') {
      list.scrollBy({ left, behavior: reduced ? 'auto' : 'smooth' });
    } else {
      list.scrollLeft += left;
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }
    const target = event.target as HTMLElement;
    const item = target.closest('li');
    if (!item || !listRef.current?.contains(item)) {
      return;
    }
    const control = (element: Element | null | undefined) =>
      element?.querySelector<HTMLElement>('button:not([disabled]), a[href]') ?? null;
    // Nur vom Hauptknopf einer Karte aus; weitere Knöpfe in der Karte behalten ihre eigene Bedienung.
    if (target !== control(item)) {
      return;
    }
    const neighbour = control(event.key === 'ArrowRight' ? item.nextElementSibling : item.previousElementSibling);
    if (neighbour) {
      event.preventDefault();
      neighbour.focus();
    }
  };

  const showArrows = !empty && scroll.overflowing;
  const actions =
    showAll || showArrows || extraActions ? (
      <>
        {extraActions}
        {showAll ? <ShowAllButton label={showAll.label} onClick={showAll.onClick} /> : null}
        {showArrows ? (
          <span className="hidden items-center gap-1.5 md:inline-flex">
            <button
              type="button"
              aria-label={t('row.scrollPrev', { title })}
              disabled={scroll.atStart}
              onClick={() => page(-1)}
              className={ARROW_BUTTON}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={t('row.scrollNext', { title })}
              disabled={scroll.atEnd}
              onClick={() => page(1)}
              className={ARROW_BUTTON}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </span>
        ) : null}
      </>
    ) : undefined;

  return (
    <section aria-labelledby={headingId} className={`min-w-0 ${className}`}>
      <RowHeader headingId={headingId} title={title} subtitle={subtitle} level={headingLevel} actions={actions} />
      {empty ? (
        <div className="mt-3">{empty}</div>
      ) : (
        <ul
          ref={listRef}
          role="list"
          aria-label={listLabel ?? title}
          onScroll={measure}
          onKeyDown={handleKeyDown}
          className="no-scrollbar -mx-4 mt-3 flex snap-x scroll-px-4 gap-3 overflow-x-auto overscroll-x-contain px-4 pb-2 md:-mx-8 md:scroll-px-8 md:px-8 lg:-mx-12 lg:scroll-px-12 lg:px-12"
        >
          {children}
        </ul>
      )}
    </section>
  );
}
