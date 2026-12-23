import type { ReactNode } from 'react';
import { SourceFilterChips } from './SourceFilterChips';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

/**
 * Überschrift jeder Hauptansicht (Home, Kollektion, Künstler, Playlists, Warteschlange, Profil): eine Größe,
 * eine Zeilenhöhe, ein Abstand. Wer eine Seitenüberschrift setzt, nimmt diese Klasse; abweichende Größen
 * (`text-2xl` usw.) gibt es für Ansichtstitel nicht mehr.
 */
export const PAGE_TITLE_CLASS = 'min-w-0 truncate text-3xl font-semibold leading-tight tracking-tight text-coda-text';
/** Abstand der Unterzeile zur Überschrift. */
export const PAGE_SUBTITLE_CLASS = 'mt-1.5 text-sm text-coda-textMuted';

export interface PageHeaderProps {
  title: string;
  subtitle?: ReactNode;
  /** Id der Überschrift (für aria-labelledby der Ansicht). */
  headingId?: string;
}

/** Seitenkopf: Überschrift (h2) mit Unterzeile in der Größe aller Hauptansichten. */
export function PageHeader({ title, subtitle, headingId }: PageHeaderProps) {
  return (
    <div className="min-w-0">
      <h2 id={headingId} className={PAGE_TITLE_CLASS}>
        {title}
      </h2>
      {subtitle ? <p className={PAGE_SUBTITLE_CLASS}>{subtitle}</p> : null}
    </div>
  );
}

export interface PageToolbarProps {
  /** Linke Seite: standardmäßig die Quellen-Chips (Alle, Lokal, Spotify, Apple Music). */
  filters?: ReactNode;
  /** Rechtsbündig in derselben Zeile, z. B. der Umschalter Alben | Titel oder Kacheln | Liste. */
  actions?: ReactNode;
}

/**
 * Die Zeile unter dem Seitenkopf: links die Quellen-Tags, rechtsbündig der Umschalter der Ansicht. Sie steht in
 * jeder Ansicht und jedem Modus an derselben Stelle (direkt unter dem Seitenkopf) und hat eine feste
 * Mindesthöhe, damit der Inhalt darunter nicht springt, wenn ein Umschalter fehlt.
 */
export function PageToolbar({ filters, actions }: PageToolbarProps) {
  return (
    <div data-testid="page-toolbar" className="mt-4 flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
      <div data-testid="page-toolbar-filters" className="min-w-0">
        {filters === undefined ? <SourceFilterChips className="" /> : filters}
      </div>
      <div data-testid="page-toolbar-actions" className="ml-auto flex shrink-0 items-center gap-2">
        {actions}
      </div>
    </div>
  );
}

export interface SegmentedToggleProps<T extends string> {
  /** Name der Gruppe für Hilfstechnik. */
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onChange: (value: T) => void;
}

/** Umschalter in Kapselform (Alben | Titel, Kacheln | Liste): ein Design für alle Ansichten. */
export function SegmentedToggle<T extends string>({ label, value, options, onChange }: SegmentedToggleProps<T>) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-full border border-coda-border bg-coda-sunken/60 p-0.5">
      {options.map(({ id, label: optionLabel }) => {
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(id)}
            className={`rounded-full px-4 py-1 text-sm transition-colors duration-150 ${FOCUS_RING} ${
              active ? 'bg-coda-raised font-medium text-coda-text shadow-card' : 'text-coda-textMuted hover:text-coda-text'
            }`}
          >
            {optionLabel}
          </button>
        );
      })}
    </div>
  );
}
