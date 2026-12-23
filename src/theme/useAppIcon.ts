import { useEffect } from 'react';
import { isTauri } from '../platform/isTauri';
import { useProfileStore } from '../profile/useProfileStore';
import { resolveAppIcon } from './appIcon';
import type { AppIconVariant } from './appIcon';
import { useTheme } from './useTheme';

/** Wirksame Logo-Variante: die Wahl aus dem Profil, bei „auto“ das wirksame Erscheinungsbild. */
export function useAppIconVariant(): AppIconVariant {
  const choice = useProfileStore((s) => s.appIcon);
  const { effective } = useTheme();
  return resolveAppIcon(choice, effective);
}

/** Setzt das Dock-Icon über den Rust-Befehl `set_app_icon` (nur in der App); Fehler sind nicht kritisch. */
export async function setDockIcon(variant: AppIconVariant): Promise<void> {
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_app_icon', { variant });
  } catch {
    // Das Dock-Icon bleibt dann, wie es ist (Icon-Dateien des Builds).
  }
}

/** Wendet die Wahl auf das Dock-Icon an (einmal in App einhängen); im Browser ohne Wirkung. */
export function useApplyAppIcon(): void {
  const variant = useAppIconVariant();
  useEffect(() => {
    if (isTauri()) {
      void setDockIcon(variant);
    }
  }, [variant]);
}
