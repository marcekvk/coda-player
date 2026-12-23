import { createContext, useContext } from 'react';

/**
 * Sprünge, die jede Liste auslösen darf (z. B. aus dem Titelmenü): ein Album in der Detailansicht öffnen
 * oder zur Künstlerseite wechseln. Die App stellt sie bereit; ohne Anbieter (isolierte Komponenten, Tests)
 * entfallen die Menüpunkte.
 */
export interface AppNavigation {
  /** Öffnet die Album-Detailansicht; `trigger` bekommt beim Schließen den Fokus zurück. */
  openAlbum: (albumKey: string, trigger: HTMLElement | null) => void;
  /** Wechselt zur Künstlerseite. */
  openArtist: (artistKey: string) => void;
}

const AppNavigationContext = createContext<AppNavigation | null>(null);

export const AppNavigationProvider = AppNavigationContext.Provider;

export function useAppNavigation(): AppNavigation | null {
  return useContext(AppNavigationContext);
}
