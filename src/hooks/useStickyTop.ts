import { useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

const DESKTOP_QUERY = '(min-width: 768px)';

/**
 * Abstand (px), den ein klebender Kopf im Hauptbereich zum oberen Rand braucht, um unter dem bereits
 * klebenden Element zu hängen: ab `md` ist das die Kopfzeile mit der Suche (die Seitenleiste steht
 * daneben), darunter die Seitenleiste, die dort als obere Leiste klebt. Gemessen statt festgeschrieben,
 * damit Umbrüche der Kopfzeile und Schriftgrößen keine feste Höhe voraussetzen.
 */
export function useStickyTop(headerRef: RefObject<HTMLElement>, enabled = true): number {
  const [top, setTop] = useState(0);

  useLayoutEffect(() => {
    if (!enabled) {
      return;
    }
    const sidebar = () => document.querySelector<HTMLElement>('[data-app-sidebar]');
    const measure = () => {
      const desktop = typeof window.matchMedia === 'function' && window.matchMedia(DESKTOP_QUERY).matches;
      const element = desktop ? headerRef.current : sidebar();
      setTop(element ? Math.round(element.getBoundingClientRect().height) : 0);
    };
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    for (const element of [headerRef.current, sidebar()]) {
      if (element) {
        observer?.observe(element);
      }
    }
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [headerRef, enabled]);

  return top;
}
