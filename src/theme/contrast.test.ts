import { describe, expect, it } from 'vitest';
import indexCss from '../index.css?raw';
import tailwindConfig from '../../tailwind.config.ts?raw';
import { WCAG_AA_LARGE_OR_UI, WCAG_AA_TEXT, contrastRatio, relativeLuminance } from './contrast';
import { DARK_PALETTE, LIGHT_PALETTE, PALETTE_KEYS } from './palette';
import type { Palette } from './palette';

/** Die ursprüngliche Palette aus tailwind.config.ts vor der Umstellung auf CSS-Variablen (nicht ändern). */
const ORIGINAL_DARK_TOKENS: ReadonlyArray<readonly [string, string]> = [
  ['base', '#16202A'],
  ['surface', '#1E2B38'],
  ['border', '#2B3B4C'],
  ['accent', '#C69453'],
  ['accentHover', '#D4A76A'],
  ['text', '#F3F4F6'],
  ['textMuted', '#9CA3AF'],
  ['sunken', '#111A23'],
  ['raised', '#263646'],
  ['borderSoft', '#243344'],
];

const ORIGINAL_DARK_SHADOWS = {
  card: '0 1px 2px rgb(0 0 0 / 0.25), 0 8px 20px -8px rgb(0 0 0 / 0.45)',
  cover: '0 20px 44px -14px rgb(0 0 0 / 0.65), 0 4px 12px rgb(0 0 0 / 0.3)',
  pop: '0 28px 72px -18px rgb(0 0 0 / 0.75)',
};

const BACKGROUNDS = ['base', 'surface', 'sunken', 'raised'] as const;

function triplet(hex: string): string {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
}

/** Variablen-Block zu einem Selektor-Anfang aus index.css, z. B. ":root[data-theme='light']". */
function cssBlock(selectorStart: string): Record<string, string> {
  const start = indexCss.indexOf(selectorStart);
  if (start < 0) {
    throw new Error(`Selektor nicht gefunden: ${selectorStart}`);
  }
  const body = indexCss.slice(indexCss.indexOf('{', start) + 1, indexCss.indexOf('}', start));
  const result: Record<string, string> = {};
  for (const match of body.matchAll(/--coda-([A-Za-z-]+):\s*([^;]+);/g)) {
    result[match[1]] = match[2].trim();
  }
  return result;
}

describe('Kontrast-Funktionen', () => {
  it('liefert die bekannten Grenzwerte', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });

  it('weist ungültige Farben ab', () => {
    expect(() => relativeLuminance('red')).toThrow();
  });
});

describe.each([
  ['Dunkel', DARK_PALETTE],
  ['Hell', LIGHT_PALETTE],
] as Array<[string, Palette]>)('Kontrast %s (WCAG AA)', (_name, palette) => {
  for (const background of BACKGROUNDS) {
    it(`Text auf ${background}: mindestens 4,5:1`, () => {
      expect(contrastRatio(palette.text, palette[background])).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
    });
    it(`gedämpfter Text auf ${background}: mindestens 4,5:1`, () => {
      expect(contrastRatio(palette.textMuted, palette[background])).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
    });
    it(`Akzenttext (Text, Icons, Rahmen, Fokusring) auf ${background}: mindestens 4,5:1`, () => {
      expect(contrastRatio(palette.accentText, palette[background])).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
    });
    it(`Fehlertext auf ${background}: mindestens 4,5:1`, () => {
      expect(contrastRatio(palette.danger, palette[background])).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
    });
  }

  it('Text auf Akzentfläche (Knöpfe): mindestens 4,5:1, auch im Hover', () => {
    expect(contrastRatio(palette.onAccent, palette.accent)).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
    expect(contrastRatio(palette.onAccent, palette.accentHover)).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
  });

  it('Akzenttext/Rahmen gegen die Grundfläche (UI): mindestens 3:1', () => {
    expect(contrastRatio(palette.accentText, palette.base)).toBeGreaterThanOrEqual(WCAG_AA_LARGE_OR_UI);
  });
});

describe('Hell: Neon-Gelb als Fläche, Olivgrün als Text', () => {
  const light = LIGHT_PALETTE;

  it('onAccent ist dunkel und lesbar auf der Neon-Fläche und im Hover (≥ 4,5:1, tatsächlich > 12:1)', () => {
    expect(light.onAccent).toBe('#131A24');
    expect(contrastRatio(light.onAccent, light.accent)).toBeGreaterThan(12);
    expect(contrastRatio(light.onAccent, light.accentHover)).toBeGreaterThan(12);
  });

  it('der Akzent ist Neon-Gelb: Rot und Grün hoch, Blau niedrig, sehr hell', () => {
    const n = parseInt(light.accent.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    expect(r).toBeGreaterThanOrEqual(0xdd);
    expect(g).toBeGreaterThanOrEqual(0xf0);
    expect(b).toBeLessThanOrEqual(0x60);
    // Hover ist dunkler/satter als die Fläche.
    expect(relativeLuminance(light.accentHover)).toBeLessThan(relativeLuminance(light.accent));
  });

  it('Neon-Gelb ist als Textfarbe NICHT lesbar (Begründung für accentText): unter 1,5:1 auf allen Hintergründen', () => {
    for (const background of BACKGROUNDS) {
      expect(contrastRatio(light.accent, light[background]), background).toBeLessThan(1.5);
    }
  });

  it('accentText ist ein dunkles Olivgrün (Grün > Rot > Blau) und ≥ 4,5:1 auf base, surface, sunken und raised', () => {
    const n = parseInt(light.accentText.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    expect(g).toBeGreaterThan(r);
    expect(r).toBeGreaterThan(b);
    for (const background of BACKGROUNDS) {
      expect(contrastRatio(light.accentText, light[background]), background).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
    }
  });

  it('die Kante dünner Akzentbalken (accentText) hebt sich von der Grundfläche ab (≥ 3:1)', () => {
    expect(contrastRatio(light.accentText, light.base)).toBeGreaterThanOrEqual(WCAG_AA_LARGE_OR_UI);
    expect(contrastRatio(light.accentText, light.surface)).toBeGreaterThanOrEqual(WCAG_AA_LARGE_OR_UI);
  });
});

describe.each([
  ['Dunkel', DARK_PALETTE],
  ['Hell', LIGHT_PALETTE],
] as Array<[string, Palette]>)('Regler (Lautstärke) %s: Paare der Spur und des Griffs', (_name, palette) => {
  it('Füllung (accentText) gegen die ungefüllte Spur (border): mindestens 3:1 (UI-Bauteil)', () => {
    expect(contrastRatio(palette.accentText, palette.border)).toBeGreaterThanOrEqual(WCAG_AA_LARGE_OR_UI);
  });

  it('Griff: Kante (accentText) gegen die Grundfläche und die Seitenleiste (sunken): mindestens 3:1', () => {
    expect(contrastRatio(palette.accentText, palette.base)).toBeGreaterThanOrEqual(WCAG_AA_LARGE_OR_UI);
    expect(contrastRatio(palette.accentText, palette.sunken)).toBeGreaterThanOrEqual(WCAG_AA_LARGE_OR_UI);
  });
});

describe('Hell: Griff und Fortschrittsbalken auf Neon-Fläche', () => {
  it('die Olivkante hebt sich von der Neon-Füllung des Griffs ab (≥ 3:1)', () => {
    expect(contrastRatio(LIGHT_PALETTE.accentText, LIGHT_PALETTE.accent)).toBeGreaterThanOrEqual(WCAG_AA_LARGE_OR_UI);
  });
});

describe('Dunkel: Akzenttext entspricht dem bisherigen Akzent', () => {
  it('accentText = accent (nichts ändert sich im Dunkelmodus)', () => {
    expect(DARK_PALETTE.accentText).toBe(DARK_PALETTE.accent);
  });

  it('accentHover als Text auf der Grundfarbe: mindestens 4,5:1 (wie bisher)', () => {
    expect(contrastRatio(DARK_PALETTE.accentHover, DARK_PALETTE.base)).toBeGreaterThanOrEqual(WCAG_AA_TEXT);
  });

  it('Akzentfläche gegen die Grundfläche (Fortschrittsbalken, Marker): mindestens 3:1', () => {
    expect(contrastRatio(DARK_PALETTE.accent, DARK_PALETTE.base)).toBeGreaterThanOrEqual(WCAG_AA_LARGE_OR_UI);
  });
});

describe('Akzent als Text bleibt im Hellmodus lesbar (Quelltext-Wächter)', () => {
  const sources = import.meta.glob('../**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const files = Object.entries(sources).filter(([path]) => !path.includes('.test.'));

  it('keine Komponente nutzt den Flächen-Akzent als Text-, Rahmen-, Ring- oder Steuerelementfarbe', () => {
    expect(files.length).toBeGreaterThan(20);
    const offenders = files.flatMap(([path, code]) =>
      [...code.matchAll(/(?<![A-Za-z])((?:[a-z-]+:)*(?:text|border|ring|accent)-coda-accent)(?![A-Za-z])/g)].map(
        (m) => `${path}: ${m[1]}`,
      ),
    );
    expect(offenders).toEqual([]);
  });
});

describe('Dunkelmodus bleibt exakt wie bisher', () => {
  it('Hex-Werte entsprechen den ursprünglichen Tokens', () => {
    for (const [key, hex] of ORIGINAL_DARK_TOKENS) {
      expect(DARK_PALETTE[key as keyof Palette], key).toBe(hex);
    }
  });

  it('der Standard-CSS-Block (Dunkel) enthält exakt diese Werte als RGB-Tripel und die alten Schatten', () => {
    const dark = cssBlock(':root,');
    for (const [key, hex] of ORIGINAL_DARK_TOKENS) {
      expect(dark[key], key).toBe(triplet(hex));
    }
    expect(dark['shadow-card']).toBe(ORIGINAL_DARK_SHADOWS.card);
    expect(dark['shadow-cover']).toBe(ORIGINAL_DARK_SHADOWS.cover);
    expect(dark['shadow-pop']).toBe(ORIGINAL_DARK_SHADOWS.pop);
  });
});

describe('CSS und Palette bleiben synchron', () => {
  const blocks: Array<[string, string, Palette]> = [
    ['dunkel', ':root,', DARK_PALETTE],
    ['hell', ":root[data-theme='light']", LIGHT_PALETTE],
    ['hell (System)', ":root:not([data-theme='dark'])", LIGHT_PALETTE],
  ];

  for (const [name, selector, palette] of blocks) {
    it(`Block ${name}: jedes Token entspricht der Palette`, () => {
      const block = cssBlock(selector);
      for (const key of PALETTE_KEYS) {
        expect(block[key], `${name}/${key}`).toBe(triplet(palette[key]));
      }
    });
  }

  it('Hell (explizit) und Hell (System) haben identische Schatten', () => {
    const explicit = cssBlock(":root[data-theme='light']");
    const system = cssBlock(":root:not([data-theme='dark'])");
    expect(system).toEqual(explicit);
  });

  it('Tailwind nutzt für jedes Token die CSS-Variable mit Deckkraft-Platzhalter', () => {
    for (const key of PALETTE_KEYS) {
      expect(tailwindConfig).toContain(`${key}: 'rgb(var(--coda-${key}) / <alpha-value>)'`);
    }
    for (const shadow of ['card', 'cover', 'pop']) {
      expect(tailwindConfig).toContain(`${shadow}: 'var(--coda-shadow-${shadow})'`);
    }
  });
});
