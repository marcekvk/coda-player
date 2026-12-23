import { cloneElement, useId, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';

export type TooltipPlacement = 'top' | 'bottom';
export type TooltipAlign = 'start' | 'center' | 'end';

export interface TooltipProps {
  /** Sichtbarer Text; ergänzt das aria-label des Elements, ersetzt es nicht. */
  label: string;
  /** Genau ein Element (Button, Link, Badge), das die Beschreibung per aria-describedby erhält. */
  children: ReactElement<{ 'aria-describedby'?: string }>;
  placement?: TooltipPlacement;
  /** Ausrichtung der Sprechblase am Element; "end" verhindert Überlauf am rechten Rand. */
  align?: TooltipAlign;
  /** Klassen für den Wrapper (Standard: "inline-flex"). */
  className?: string;
  /** Zusätzliche Klassen für die Sprechblase, z. B. um sie ab einer Breite auszublenden. */
  tipClassName?: string;
  /**
   * Reiner Maushinweis ohne aria-describedby (Bubble ist für Hilfstechnik verborgen). Sinnvoll, wenn
   * der Text nur wiederholt, was das Element ohnehin ausspricht, oder der Badge in einem Button liegt.
   */
  decorative?: boolean;
  /** Unterdrückt den Tooltip komplett, z. B. solange ein zugehöriges Menü geöffnet ist. */
  suppress?: boolean;
}

const PLACEMENT_CLASS: Record<TooltipPlacement, string> = {
  top: 'bottom-full mb-1.5',
  bottom: 'top-full mt-1.5',
};

const ALIGN_CLASS: Record<TooltipAlign, string> = {
  start: 'left-0',
  center: 'left-1/2 -translate-x-1/2',
  end: 'right-0',
};

// Anzeige erst nach kurzer Verzögerung (delay-150), Ausblenden sofort. Hover nur bei Geräten mit
// echtem Hover, damit der Tooltip auf Touch nach einem Tippen nicht hängen bleibt. Tastaturfokus
// (focus-visible) zeigt ihn immer.
const VISIBLE_CLASS = [
  '[@media(hover:hover)]:group-hover/tip:opacity-100',
  '[@media(hover:hover)]:group-hover/tip:delay-150',
  'group-has-[:focus-visible]/tip:opacity-100',
  'group-has-[:focus-visible]/tip:delay-150',
].join(' ');

/**
 * Eigener Tooltip statt des nativen title-Attributs (dessen Verzögerung ist lang und nicht
 * steuerbar). Reines CSS für Hover/Fokus; die Bubble blockiert keine Klicks. Escape blendet sie aus.
 */
export function Tooltip({
  label,
  children,
  placement = 'top',
  align = 'center',
  className = 'inline-flex',
  tipClassName = '',
  decorative = false,
  suppress = false,
}: TooltipProps) {
  const id = useId();
  const [dismissed, setDismissed] = useState(false);

  if (suppress) {
    return children;
  }

  const existing = children.props['aria-describedby'];
  const trigger = decorative
    ? children
    : cloneElement(children, {
        'aria-describedby': existing ? `${existing} ${id}` : id,
      });

  const handleKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key === 'Escape') {
      setDismissed(true);
    }
  };

  return (
    <span
      className={`group/tip relative ${className}`}
      onKeyDown={handleKeyDown}
      onMouseLeave={() => setDismissed(false)}
      onBlur={() => setDismissed(false)}
    >
      {trigger}
      <span
        id={id}
        role="tooltip"
        aria-hidden={decorative ? true : undefined}
        className={`pointer-events-none absolute z-50 w-max max-w-[16rem] rounded-md border border-coda-border bg-coda-surface px-2 py-1 text-left text-xs font-normal normal-case leading-snug tracking-normal text-coda-text opacity-0 shadow-lg transition-opacity duration-100 ${PLACEMENT_CLASS[placement]} ${ALIGN_CLASS[align]} ${VISIBLE_CLASS} ${dismissed ? 'invisible' : ''} ${tipClassName}`}
      >
        {label}
      </span>
    </span>
  );
}
