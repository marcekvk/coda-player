import { THEME_COLOR } from './palette';

/** Gewählte Einstellung; „system“ folgt der Systemeinstellung (prefers-color-scheme). */
export type ThemeChoice = 'system' | 'light' | 'dark';
/** Tatsächlich angezeigtes Erscheinungsbild. */
export type EffectiveTheme = 'light' | 'dark';

/** Reihenfolge des Ein-Klick-Schalters: Dunkel → Hell → System → Dunkel. */
export const THEME_CHOICES: readonly ThemeChoice[] = ['dark', 'light', 'system'];
/** Standard für neue Profile und Profile ohne gespeicherte Wahl (muss zu index.html passen). */
export const DEFAULT_THEME_CHOICE: ThemeChoice = 'dark';

/** Die nächste Wahl im Zyklus Dunkel → Hell → System → Dunkel. */
export function nextThemeChoice(choice: ThemeChoice): ThemeChoice {
  return THEME_CHOICES[(THEME_CHOICES.indexOf(choice) + 1) % THEME_CHOICES.length];
}
export const LIGHT_SCHEME_QUERY = '(prefers-color-scheme: light)';

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'system' || value === 'light' || value === 'dark';
}

/** Ob das System helle Farben wünscht; ohne matchMedia (alte Umgebungen, Tests) gilt dunkel. */
export function systemPrefersLight(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(LIGHT_SCHEME_QUERY).matches
    : false;
}

/** Wirksames Theme: die explizite Wahl, bei „system“ die Systemeinstellung. */
export function resolveTheme(choice: ThemeChoice, prefersLight: boolean): EffectiveTheme {
  if (choice === 'system') {
    return prefersLight ? 'light' : 'dark';
  }
  return choice;
}

/**
 * Setzt `data-theme` (die Wahl, nicht das Ergebnis: bei „system“ entscheidet die CSS-Medienabfrage,
 * das funktioniert auch ohne JavaScript) und die Farbe der Browserleiste.
 */
export function applyThemeToDocument(choice: ThemeChoice, effective: EffectiveTheme): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.setAttribute('data-theme', choice);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', THEME_COLOR[effective]);
}
