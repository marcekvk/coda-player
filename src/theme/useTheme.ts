import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { isTauri } from '../platform/isTauri';
import { setWindowTheme } from '../platform/window';
import { useProfileStore } from '../profile/useProfileStore';
import type { ThemeChoice } from './theme';
import { LIGHT_SCHEME_QUERY, applyThemeToDocument, resolveTheme, systemPrefersLight } from './theme';
import type { EffectiveTheme } from './theme';

/** Ob das System helle Farben wünscht; reagiert live auf Änderungen der Systemeinstellung. */
export function useSystemPrefersLight(): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    const list = typeof window.matchMedia === 'function' ? window.matchMedia(LIGHT_SCHEME_QUERY) : null;
    list?.addEventListener('change', onChange);
    return () => list?.removeEventListener('change', onChange);
  }, []);
  return useSyncExternalStore(subscribe, systemPrefersLight, () => false);
}

export interface ThemeState {
  choice: ThemeChoice;
  effective: EffectiveTheme;
  setChoice: (choice: ThemeChoice) => void;
}

/** Aktuelles Erscheinungsbild (Wahl aus dem Profil, wirksames Theme) ohne Nebenwirkungen. */
export function useTheme(): ThemeState {
  const choice = useProfileStore((s) => s.theme);
  const setChoice = useProfileStore((s) => s.setTheme);
  const prefersLight = useSystemPrefersLight();
  return { choice, effective: resolveTheme(choice, prefersLight), setChoice };
}

/**
 * Wendet das Erscheinungsbild an (einmal in App einhängen): `data-theme` und Farbe der Browserleiste
 * am Dokument, in der Tauri-App zusätzlich Fenster und Titelleiste (bei „system“ folgt das Fenster macOS).
 */
export function useApplyTheme(): void {
  const { choice, effective } = useTheme();

  useEffect(() => {
    applyThemeToDocument(choice, effective);
  }, [choice, effective]);

  useEffect(() => {
    if (isTauri()) {
      void setWindowTheme(choice === 'system' ? null : choice);
    }
  }, [choice]);
}
