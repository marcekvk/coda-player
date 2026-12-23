/** WCAG-2.x-Kontrast (reine Funktionen, ohne Abhängigkeiten). */

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Relative Leuchtdichte einer Farbe als `#RRGGBB`. */
export function relativeLuminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) {
    throw new Error(`Ungültige Hex-Farbe: ${hex}`);
  }
  const n = parseInt(match[1], 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** Kontrastverhältnis zweier Farben (1 bis 21). */
export function contrastRatio(a: string, b: string): number {
  const x = relativeLuminance(a);
  const y = relativeLuminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Schwellen nach WCAG 2.x, Stufe AA. */
export const WCAG_AA_TEXT = 4.5;
export const WCAG_AA_LARGE_OR_UI = 3;
