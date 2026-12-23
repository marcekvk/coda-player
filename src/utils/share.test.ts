import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { anchorOf, shareText } from './share';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }));

const anchor = { x: 10, y: 20, width: 30, height: 40 };

function setClipboard(writeText: ((text: string) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, 'clipboard', { value: writeText ? { writeText } : undefined, configurable: true });
}

beforeEach(() => {
  invoke.mockReset();
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
});
afterEach(() => {
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('shareText', () => {
  it('Browser: kopiert den Text in die Zwischenablage ("copied"), ohne Tauri-Aufruf', async () => {
    const writeText = vi.fn(async () => undefined);
    setClipboard(writeText);
    expect(await shareText('Lena\nNachtfahrt', anchor)).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('Lena\nNachtfahrt');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('App: öffnet das System-Menü über share_text mit Text und Anker ("menu"), ohne Zwischenablage', async () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
    const writeText = vi.fn(async () => undefined);
    setClipboard(writeText);
    invoke.mockResolvedValue(undefined);
    expect(await shareText('Lena', anchor)).toBe('menu');
    expect(invoke).toHaveBeenCalledWith('share_text', { text: 'Lena', anchor });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('App: scheitert das System-Menü, kopiert der Fallback ("copied") – kein Scheinerfolg', async () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
    const writeText = vi.fn(async () => undefined);
    setClipboard(writeText);
    invoke.mockRejectedValue('unsupported');
    expect(await shareText('Lena', anchor)).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('Lena');
  });

  it('geht auch die Zwischenablage nicht, ist das Ergebnis "failed"', async () => {
    setClipboard(vi.fn(async () => Promise.reject(new Error('verweigert'))));
    document.execCommand = vi.fn(() => false);
    expect(await shareText('Lena', anchor)).toBe('failed');
  });

  it('ein leerer Text wird nicht geteilt', async () => {
    const writeText = vi.fn(async () => undefined);
    setClipboard(writeText);
    expect(await shareText('  \n ', anchor)).toBe('failed');
    expect(writeText).not.toHaveBeenCalled();
  });
});

describe('anchorOf', () => {
  it('liest das Rechteck des Elements; ohne Element ein 1x1-Punkt', () => {
    const el = document.createElement('button');
    el.getBoundingClientRect = () => ({ left: 5, top: 6, width: 7, height: 8 }) as DOMRect;
    expect(anchorOf(el)).toEqual({ x: 5, y: 6, width: 7, height: 8 });
    expect(anchorOf(null)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });
});
