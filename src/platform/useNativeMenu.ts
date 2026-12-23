import { useEffect, useRef } from 'react';
import { isTauri } from './isTauri';

/** IDs der eigenen Menüpunkte aus src-tauri/src/menu.rs. */
export const MENU_ACTIONS = ['import-local', 'play-pause', 'next', 'previous', 'focus-search'] as const;
export type MenuActionId = (typeof MENU_ACTIONS)[number];

export function isMenuActionId(value: unknown): value is MenuActionId {
  return typeof value === 'string' && (MENU_ACTIONS as readonly string[]).includes(value);
}

/** Elemente, auf denen die Leertaste ihre eigentliche Aufgabe behält (Eingabe, Knöpfe, Regler, Dialoge). */
const SPACE_OWNERS =
  'input, textarea, select, button, a[href], [role="slider"], [role="dialog"], [role="menu"], [role="listbox"], [role="combobox"], [contenteditable="true"]';

/** Leertaste = Wiedergabe/Pause, außer der Fokus liegt auf etwas, das die Taste selbst braucht. */
export function isPlayPauseKey(event: KeyboardEvent): boolean {
  if (event.key !== ' ' || event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
    return false;
  }
  const target = event.target;
  if (!(target instanceof Element)) {
    return true;
  }
  if (target instanceof HTMLElement && target.isContentEditable) {
    return false;
  }
  return target.closest(SPACE_OWNERS) === null;
}

/**
 * Hört in der App auf die Menüaktionen (native macOS-Menüleiste). Im Browser passiert nichts; dort gibt es
 * keine Menüleiste. Der Callback darf sich ändern, ohne dass neu abonniert wird.
 */
export function useNativeMenu(onAction: (id: MenuActionId) => void): void {
  const latest = useRef(onAction);
  latest.current = onAction;

  useEffect(() => {
    if (!isTauri()) {
      return;
    }
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/event').then(({ listen }) =>
      listen<unknown>('menu-action', (event) => {
        if (isMenuActionId(event.payload)) {
          latest.current(event.payload);
        }
      }).then((stop) => {
        if (cancelled) {
          stop();
        } else {
          unlisten = stop;
        }
      }),
    ).catch(() => {
      // Ohne Tauri-Brücke (z. B. in Tests mit vorgetäuschter Umgebung) gibt es keine Menüaktionen; die App läuft weiter.
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);
}

/** Leertaste im Fenster: ruft `onToggle` auf, wenn `isPlayPauseKey` zutrifft. */
export function usePlayPauseKey(onToggle: () => void): void {
  const latest = useRef(onToggle);
  latest.current = onToggle;

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (isPlayPauseKey(event)) {
        event.preventDefault();
        latest.current();
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);
}
