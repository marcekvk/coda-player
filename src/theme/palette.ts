/**
 * Farbpalette je Erscheinungsbild als Hex-Werte. Quelle der Wahrheit für Tests (Kontrast, Abgleich
 * mit index.css) und für die Farbe der Browser-/Fensterleiste (`<meta name="theme-color">`).
 *
 * Die tatsächlichen Farben der Oberfläche kommen aus CSS-Variablen in src/index.css
 * (`--coda-<name>` als RGB-Tripel); ein Test hält beide Stellen synchron. Das Dunkel-Schema
 * entspricht exakt der ursprünglichen Palette aus tailwind.config.ts.
 */
export const PALETTE_KEYS = [
  'base',
  'surface',
  'border',
  'accent',
  'accentHover',
  'accentText',
  'text',
  'textMuted',
  'sunken',
  'raised',
  'borderSoft',
  'onAccent',
  'danger',
  'scrim',
] as const;

export type PaletteKey = (typeof PALETTE_KEYS)[number];
export type Palette = Record<PaletteKey, string>;

export const DARK_PALETTE: Palette = {
  base: '#16202A',
  surface: '#1E2B38',
  border: '#2B3B4C',
  accent: '#C69453',
  accentHover: '#D4A76A',
  // Akzent als TEXT/Icon/Rahmen/Fokusring: im Dunkelmodus identisch mit dem Akzent (nichts ändert sich).
  accentText: '#C69453',
  text: '#F3F4F6',
  textMuted: '#9CA3AF',
  sunken: '#111A23',
  raised: '#263646',
  borderSoft: '#243344',
  // Text auf Akzentflächen (Knöpfe): im Dunkelmodus wie bisher die Grundfarbe.
  onAccent: '#16202A',
  // Fehlertext (bisher text-red-300).
  danger: '#FCA5A5',
  // Abdunklung hinter Dialogen (bisher bg-black/60).
  scrim: '#000000',
};

export const LIGHT_PALETTE: Palette = {
  // Kühles, sehr helles Neutral-Grau statt Beige; Flächen weiß, Abstufungen in kühlem Grau.
  base: '#F4F6F9',
  surface: '#FFFFFF',
  border: '#E2E7EE',
  // Akzent als FLÄCHE (Knöpfe, aktive Chips, Fortschrittsbalken, Badges): Neon-Gelb mit dunklem
  // Text darauf (onAccent, 15,3:1). Als Fläche gegen die hellen Hintergründe liegt der Kontrast
  // nur bei ca. 1,1:1 (Leuchtdichte ~0,89 gegen ~0,92); das ist bei Neon-Gelb nicht zu ändern.
  // Darum tragen Rahmen, Fokusringe und die Kante dünner Balken `accentText`.
  accent: '#DDFF1F',
  // Hover der Fläche: satteres, dunkleres Gelbgrün, dunkler Text darauf (12,3:1).
  accentHover: '#C9E600',
  // Akzent als TEXT/Icon/Rahmen/Fokusring: dunkles Olivgrün. 5,45:1 auf base, 5,90:1 auf surface,
  // 5,12:1 auf sunken, 4,80:1 auf raised. Einzige Quelle für Textakzente im Hellmodus.
  accentText: '#5C6B00',
  text: '#131A24',
  textMuted: '#5B6675',
  sunken: '#ECEFF4',
  raised: '#E4E8EF',
  borderSoft: '#EAEEF3',
  // Dunkles Blau-Grau (wie text) auf der Neon-Fläche.
  onAccent: '#131A24',
  danger: '#B42318',
  scrim: '#131A24',
};

/** Farbe der Browser-/Fensterleiste je wirksamem Theme. */
export const THEME_COLOR = {
  dark: DARK_PALETTE.base,
  light: LIGHT_PALETTE.base,
} as const;
