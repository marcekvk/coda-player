import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const ITEM_HEIGHT_PX = 36;
const MENU_PADDING_PX = 12;
const PLAYER_BAR_PX = 90;
const EDGE_PX = 8;

export interface PopupMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Zusätzliche Klassen des Eintrags, z. B. `sm:hidden` für Punkte, die nur auf schmalen Bildschirmen nötig sind. */
  className?: string;
  /** Bekommt den Auslöser des Menüs (für die Rückgabe des Fokus, z. B. beim Öffnen eines Dialogs). */
  onSelect: (trigger: HTMLElement | null) => void;
}

export interface PopupMenuProps {
  /** Zugänglicher Name des Auslösers (nennt das Objekt, z. B. den Titel). */
  buttonLabel: string;
  /** Sichtbarer Kurztext (Tooltip) des Auslösers. */
  tooltip?: string;
  /** Name des Menüs für Hilfstechnik; Standard: `buttonLabel`. */
  menuLabel?: string;
  items: readonly PopupMenuItem[];
  buttonClassName?: string;
  /** Klassen des Wrappers um Auslöser und Tooltip, z. B. zur Positionierung über einem Cover. */
  className?: string;
  /** Inhalt des Auslösers; Standard: drei Punkte. */
  buttonContent?: ReactNode;
}

type Placement = { right: number; top: number } | { right: number; bottom: number };

/**
 * Menü-Auslöser mit Popover (WAI-ARIA "menu button"): Pfeil nach unten/oben oder Enter öffnet und fokussiert
 * einen Eintrag, Pfeile/Pos1/Ende bewegen den Fokus, Enter wählt, Escape schließt und gibt den Fokus an den
 * Auslöser zurück, Tab schließt ebenfalls. Das Menü liegt per Portal im `body` mit fester Position, damit es
 * weder in Scrollreihen noch in Dialogen abgeschnitten wird; Klicks im Menü erreichen die Zeile dahinter nicht.
 */
export function PopupMenu({
  buttonLabel,
  tooltip,
  menuLabel,
  items,
  buttonClassName,
  className = 'inline-flex',
  buttonContent,
}: PopupMenuProps) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement>({ right: EDGE_PX, top: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusOnOpen = useRef<'first' | 'last'>('first');
  const menuId = useId();

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      buttonRef.current?.focus();
    }
  }, []);

  const openMenu = (focus: 'first' | 'last') => {
    const button = buttonRef.current;
    if (button) {
      const rect = button.getBoundingClientRect();
      const height = items.length * ITEM_HEIGHT_PX + MENU_PADDING_PX;
      const spaceBelow = window.innerHeight - rect.bottom - PLAYER_BAR_PX;
      const right = Math.max(EDGE_PX, window.innerWidth - rect.right);
      setPlacement(
        spaceBelow < height && rect.top > spaceBelow
          ? { right, bottom: window.innerHeight - rect.top + 4 }
          : { right, top: rect.bottom + 4 },
      );
    }
    focusOnOpen.current = focus;
    setOpen(true);
  };

  // Beim Öffnen den ersten (bzw. letzten) Eintrag fokussieren.
  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const entries = menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
    if (entries && entries.length > 0) {
      entries[focusOnOpen.current === 'last' ? entries.length - 1 : 0].focus();
    }
  }, [open]);

  // Klick außerhalb sowie Scrollen oder Größenänderung schließen das Menü (feste Position würde sonst abdriften).
  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const handleScroll = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleResize = () => setOpen(false);
    document.addEventListener('mousedown', handlePointer);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [open]);

  const handleButtonKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      event.stopPropagation();
      openMenu(event.key === 'ArrowUp' ? 'last' : 'first');
    }
  };

  const handleMenuKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const entries = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const index = entries.indexOf(document.activeElement as HTMLElement);
    const focusAt = (next: number) => entries[(next + entries.length) % entries.length]?.focus();
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusAt(index + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusAt(index === -1 ? entries.length - 1 : index - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusAt(0);
        break;
      case 'End':
        event.preventDefault();
        focusAt(entries.length - 1);
        break;
      case 'Escape':
        // Nur das Menü schließt sich; ein Dialog oder die Suche dahinter bleiben offen.
        event.preventDefault();
        event.stopPropagation();
        close(true);
        break;
      case 'Tab':
        event.preventDefault();
        close(true);
        break;
      default:
        break;
    }
  };

  const select = (item: PopupMenuItem) => {
    const trigger = buttonRef.current;
    close(true);
    item.onSelect(trigger);
  };

  const style: CSSProperties = { position: 'fixed', ...placement };

  return (
    <span className={className} onClick={(event) => event.stopPropagation()}>
      {/* Kein `suppress`: das tauscht den Wrapper und setzt den Knopf neu ein (Fokus und Verweis auf den Auslöser gingen verloren). */}
      <Tooltip label={tooltip ?? buttonLabel} align="end" tipClassName={open ? 'hidden' : ''}>
        <button
          ref={buttonRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-label={buttonLabel}
          onClick={() => (open ? close(false) : openMenu('first'))}
          onKeyDown={handleButtonKey}
          className={
            buttonClassName ??
            `rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`
          }
        >
          {buttonContent ?? <MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
        </button>
      </Tooltip>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              aria-label={menuLabel ?? buttonLabel}
              data-popup-menu=""
              style={style}
              onKeyDown={handleMenuKey}
              // Die Zeile oder Karte hinter dem Menü darf diese Klicks nicht sehen.
              onClick={(event) => event.stopPropagation()}
              className="z-[60] min-w-[12rem] max-w-[calc(100vw-1rem)] rounded-lg border border-coda-border bg-coda-surface p-1.5 shadow-pop"
            >
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => select(item)}
                  className={`flex w-full items-center gap-2.5 rounded px-2.5 py-2 text-left text-sm text-coda-text hover:bg-coda-raised focus:bg-coda-raised ${FOCUS_RING} ${item.className ?? ''}`}
                >
                  {item.icon ? <span className="shrink-0 text-coda-textMuted">{item.icon}</span> : null}
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}
