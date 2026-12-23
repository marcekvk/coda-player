import type { EffectiveTheme } from './theme';

/**
 * App-Icon-Wahl: „auto“ folgt dem wirksamen Erscheinungsbild (Dunkel → dunkles Logo, Hell → helles Logo),
 * „dark“ und „light“ legen die Variante fest. Standard: „auto“.
 */
export type AppIconChoice = 'auto' | 'dark' | 'light';
/** Die beiden vorhandenen Logo-Varianten. */
export type AppIconVariant = 'dark' | 'light';

export const APP_ICON_CHOICES: readonly AppIconChoice[] = ['auto', 'dark', 'light'];
export const DEFAULT_APP_ICON_CHOICE: AppIconChoice = 'auto';

/**
 * Logo je Variante für die Oberfläche (512 px); die 1024-px-Dateien (`coda-logo-<variante>.png`) sind die Vorlagen
 * für die Icon-Dateien der App (`npm run tauri icon`). Favicon und apple-touch-icon bleiben davon unberührt.
 */
export const LOGO_SRC: Record<AppIconVariant, string> = {
  dark: '/brand/coda-logo-dark-512.png',
  light: '/brand/coda-logo-light-512.png',
};

export function isAppIconChoice(value: unknown): value is AppIconChoice {
  return value === 'auto' || value === 'dark' || value === 'light';
}

/** Wirksame Variante: die feste Wahl, bei „auto“ das wirksame Erscheinungsbild. */
export function resolveAppIcon(choice: AppIconChoice, effective: EffectiveTheme): AppIconVariant {
  return choice === 'auto' ? effective : choice;
}
