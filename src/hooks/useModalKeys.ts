import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Tasten eines Dialogs, der über einem anderen Dialog liegen kann: Escape schließt nur diesen, Tab bleibt darin.
 * Der Listener hängt in der Capture-Phase am Fenster und hält Escape an; Dialoge dahinter (Albumansicht, Einstellungen)
 * hören am Dokument bzw. Fenster in der Bubble-Phase und bekommen die Taste deshalb nicht mehr.
 */
export function useModalKeys(dialogRef: RefObject<HTMLElement>, onEscape: () => void): void {
  // Über eine Ref: ein neuer Funktionswert beim Neurendern hängt den Listener nicht um.
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;

  // Beim Schließen geht der Fokus zurück an das Element, das ihn vorher hatte. Bliebe er am `body`, hielten sich alle
  // Dialoge dahinter für zuständig und schlössen sich bei der nächsten Escape-Taste gemeinsam.
  useEffect(() => {
    const previous = document.activeElement;
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        escapeRef.current();
        return;
      }
      const dialog = dialogRef.current;
      if (event.key !== 'Tab' || !dialog) {
        return;
      }
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) {
        return;
      }
      const active = document.activeElement;
      const inside = dialog.contains(active);
      const edge = event.shiftKey ? items[0] : items[items.length - 1];
      if (!inside || active === edge) {
        event.preventDefault();
        (event.shiftKey ? items[items.length - 1] : items[0]).focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [dialogRef]);
}
