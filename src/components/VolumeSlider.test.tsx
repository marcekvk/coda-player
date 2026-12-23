import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import indexCss from '../index.css?raw';
import { useCodaStore } from '../store/useCodaStore';
import { resetStore } from '../test/fixtures';
import { PlayerBar } from './PlayerBar';

const volumeInput = () => screen.getByLabelText('Lautstärke') as HTMLInputElement;

/** Regelblock zu einem Selektor aus index.css. */
function rule(selector: string): string {
  const start = indexCss.indexOf(`${selector} {`);
  if (start < 0) {
    throw new Error(`Regel nicht gefunden: ${selector}`);
  }
  return indexCss.slice(indexCss.indexOf('{', start) + 1, indexCss.indexOf('}', start));
}

beforeEach(() => resetStore());

describe('Lautstärkeregler folgt dem Theme', () => {
  it('nutzt die Klasse coda-range, kein festes accent-color und keine Farbwerte im style', () => {
    render(<PlayerBar onOpenQueue={() => undefined} />);
    const input = volumeInput();
    expect(input.className).toContain('coda-range');
    expect(input.className).not.toMatch(/accent-coda|#|rgb|hsl/);
    // Im style steht nur der Füllstand als Prozentwert, nie eine Farbe.
    expect(input.getAttribute('style')).toMatch(/^--fill:\s*\d+%;?$/);
  });

  it('die Füllung (--fill) folgt der Lautstärke', () => {
    render(<PlayerBar onOpenQueue={() => undefined} />);
    fireEvent.change(volumeInput(), { target: { value: '0.35' } });
    expect(volumeInput().style.getPropertyValue('--fill')).toBe('35%');
    act(() => useCodaStore.getState().setVolume(1));
    expect(volumeInput().style.getPropertyValue('--fill')).toBe('100%');
    act(() => useCodaStore.getState().setVolume(0));
    expect(volumeInput().style.getPropertyValue('--fill')).toBe('0%');
  });

  it('CSS: Spur, Füllung und Griff nutzen ausschließlich --coda-*-Variablen (WebKit und Firefox), keine festen Farben', () => {
    const selectors = [
      '.coda-range',
      '.coda-range::-webkit-slider-runnable-track',
      '.coda-range::-webkit-slider-thumb',
      '.coda-range::-moz-range-track',
      '.coda-range::-moz-range-progress',
      '.coda-range::-moz-range-thumb',
    ];
    for (const selector of selectors) {
      const body = rule(selector);
      expect(body, selector).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(body, selector).not.toMatch(/(?:rgba?|hsla?)\(\s*\d/);
      // rgb(...) kommt nur als rgb(var(--coda-…)) vor.
      expect(body.replace(/rgb\(var\(--coda-[A-Za-z]+\)\)/g, ''), selector).not.toMatch(/rgb\(/);
    }
    expect(rule('.coda-range::-webkit-slider-runnable-track')).toContain('var(--fill)');
    expect(rule('.coda-range::-webkit-slider-runnable-track')).toContain('var(--coda-accentText)');
    expect(rule('.coda-range::-webkit-slider-thumb')).toContain('var(--coda-accent)');
    expect(rule('.coda-range::-moz-range-progress')).toContain('var(--coda-accentText)');
  });

  it('keine Komponente setzt eine Akzentfarbe fest (Hex/rgb/hsl in style oder Arbitrary-Klassen)', () => {
    const sources = import.meta.glob('./*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const offenders = Object.entries(sources)
      .filter(([path]) => !path.includes('.test.'))
      .flatMap(([path, code]) =>
        [...code.matchAll(/(?:\[#[0-9a-fA-F]{3,8}\]|accentColor\s*:|accent-color\s*:|style=\{\{[^}]*#[0-9a-fA-F]{3,8})/g)].map(
          (m) => `${path}: ${m[0]}`,
        ),
      );
    expect(offenders).toEqual([]);
  });
});
