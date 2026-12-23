import { useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

export interface CollapsibleSectionProps {
  /** Stabile Kennung: ergibt die Ids `<id>-heading`, `<id>-summary` und `<id>-panel`. */
  id: string;
  title: string;
  /** Kurzstatus unter dem Titel (eine Zeile), auch zugeklappt sichtbar, z. B. "Standardquelle: Wikipedia". */
  summary?: ReactNode;
  /** Erklärung (1-3 Sätze), nur aufgeklappt sichtbar, vor den Bedienelementen. */
  description?: string;
  /** Zu Beginn aufgeklappt? Standard: zugeklappt. */
  defaultOpen?: boolean;
  /** Im Einstellungs-Overlay: kein Knopf, Titel und Inhalt sind immer sichtbar (gleiche Struktur, ohne Aufklappen). */
  flat?: boolean;
  children: ReactNode;
}

/**
 * Aufklappbarer Profilabschnitt (ein Muster für alle großen Abschnitte): Die Kopfzeile ist ein Knopf
 * (`aria-expanded`, `aria-controls`) mit Titel, Kurzstatus und Chevron rechts; zugeklappt ist nur sie sichtbar.
 * Der Inhalt bleibt eingehängt (`hidden`), damit Zustand wie eine offene Bestätigung beim Zuklappen nicht verloren geht.
 * Der Knopf heißt nur nach dem Titel; der Kurzstatus ist seine Beschreibung (`aria-describedby`).
 * Die Abschnitte stehen als flache Liste mit Trennlinien untereinander (kein Rahmen um jeden Abschnitt).
 */
export function CollapsibleSection({
  id,
  title,
  summary,
  description,
  defaultOpen = false,
  flat = false,
  children,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = `${id}-panel`;
  const headingId = `${id}-heading`;
  const titleId = `${id}-title`;
  const summaryId = `${id}-summary`;

  if (flat) {
    return (
      <section aria-labelledby={headingId} className="space-y-3">
        <h3 id={headingId} className="text-lg font-semibold tracking-tight text-coda-text">
          {title}
        </h3>
        {summary ? (
          <p id={summaryId} data-testid={summaryId} className="text-sm text-coda-textMuted">
            {summary}
          </p>
        ) : null}
        {description ? <p className="max-w-2xl text-sm text-coda-textMuted">{description}</p> : null}
        {children}
      </section>
    );
  }

  return (
    <section aria-labelledby={headingId} className="scroll-mt-28 border-b border-coda-border">
      <h3 id={headingId} className="m-0 text-base font-semibold tracking-tight">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          aria-labelledby={titleId}
          aria-describedby={summary ? summaryId : undefined}
          onClick={() => setOpen((value) => !value)}
          className={`flex w-full items-center gap-3 rounded-lg px-1 py-3 text-left transition-colors hover:bg-coda-surface ${FOCUS_RING}`}
        >
          <span className="min-w-0 flex-1">
            <span id={titleId} className="block text-coda-text">
              {title}
            </span>
            {summary ? (
              <span id={summaryId} data-testid={summaryId} className="block text-sm font-normal text-coda-textMuted">
                {summary}
              </span>
            ) : null}
          </span>
          <ChevronRight
            className={`h-5 w-5 shrink-0 text-coda-textMuted transition-transform duration-150 ${open ? 'rotate-90' : ''}`}
            aria-hidden="true"
          />
        </button>
      </h3>
      <div id={panelId} hidden={!open} className="space-y-3 px-1 pb-4 pt-1">
        {description ? <p className="max-w-2xl text-sm text-coda-textMuted">{description}</p> : null}
        {children}
      </div>
    </section>
  );
}
