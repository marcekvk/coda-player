import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProfileStore } from '../profile/useProfileStore';
import type { EffectiveTheme } from '../theme/theme';
import indexHtml from '../../index.html?raw';
import { AppLogo, LOGO_SRC } from './AppLogo';
import { Sidebar } from './Sidebar';

let mockedTheme: EffectiveTheme = 'dark';
vi.mock('../theme/useTheme', () => ({
  useTheme: () => ({ choice: mockedTheme, effective: mockedTheme, setChoice: () => undefined }),
}));

const logo = (container: HTMLElement) => container.querySelector('img[data-logo]') as HTMLImageElement;

beforeEach(() => {
  mockedTheme = 'dark';
  act(() => useProfileStore.setState({ appIcon: 'auto' }));
});
afterEach(() => cleanup());

describe('AppLogo (Automatisch folgt dem Erscheinungsbild)', () => {
  it('Dunkel: das dunkle Logo, ohne zusätzliche Kontur', () => {
    const { container } = render(<AppLogo className="h-10 w-10" />);
    expect(logo(container).getAttribute('src')).toBe('/brand/coda-logo-dark-512.png');
    expect(logo(container).getAttribute('data-logo')).toBe('dark');
    expect(logo(container).className).toBe('h-10 w-10');
    expect(logo(container).getAttribute('aria-hidden')).toBe('true');
    expect(logo(container).getAttribute('alt')).toBe('');
  });

  it('Hell: das helle Logo mit feiner Kontur über Klassen (nicht im Bild)', () => {
    mockedTheme = 'light';
    const { container } = render(<AppLogo className="h-10 w-10" />);
    expect(logo(container).getAttribute('src')).toBe('/brand/coda-logo-light-512.png');
    expect(logo(container).getAttribute('data-logo')).toBe('light');
    expect(logo(container).className).toContain('ring-1');
    expect(logo(container).className).toContain('ring-coda-text/10');
  });

  it('wechselt beim Theme-Wechsel sofort die Quelle (ohne Neuladen)', () => {
    const { container, rerender } = render(<AppLogo />);
    expect(logo(container).getAttribute('src')).toBe(LOGO_SRC.dark);
    mockedTheme = 'light';
    rerender(<AppLogo />);
    expect(logo(container).getAttribute('src')).toBe(LOGO_SRC.light);
    mockedTheme = 'dark';
    rerender(<AppLogo />);
    expect(logo(container).getAttribute('src')).toBe(LOGO_SRC.dark);
  });

  it('die Seitenleiste nutzt das Logo je Theme', () => {
    const { container, rerender } = render(<Sidebar activeView="library" onNavigate={() => undefined} onOpenSettings={() => undefined} settingsOpen={false} />);
    expect(logo(container).getAttribute('src')).toBe('/brand/coda-logo-dark-512.png');
    mockedTheme = 'light';
    rerender(<Sidebar activeView="library" onNavigate={() => undefined} onOpenSettings={() => undefined} settingsOpen={false} />);
    expect(logo(container).getAttribute('src')).toBe('/brand/coda-logo-light-512.png');
  });
});

describe('AppLogo (feste Wahl im Profil)', () => {
  it('„Hell“ zeigt das helle Logo auch im Dunkelmodus (ohne Kontur), „Dunkel“ das dunkle im Hellmodus (mit Kontur)', () => {
    act(() => useProfileStore.getState().setAppIcon('light'));
    const { container, rerender } = render(<AppLogo />);
    expect(logo(container).getAttribute('src')).toBe(LOGO_SRC.light);
    expect(logo(container).className).not.toContain('ring-1');

    act(() => useProfileStore.getState().setAppIcon('dark'));
    mockedTheme = 'light';
    rerender(<AppLogo />);
    expect(logo(container).getAttribute('src')).toBe(LOGO_SRC.dark);
    expect(logo(container).className).toContain('ring-1');
  });

  it('die Wahl wirkt sofort und „Automatisch“ stellt die Theme-Abhängigkeit wieder her', () => {
    const { container } = render(<AppLogo />);
    act(() => useProfileStore.getState().setAppIcon('light'));
    expect(logo(container).getAttribute('src')).toBe(LOGO_SRC.light);
    act(() => useProfileStore.getState().setAppIcon('auto'));
    expect(logo(container).getAttribute('src')).toBe(LOGO_SRC.dark);
  });
});

describe('Logo-Dateien', () => {
  // import.meta.glob listet nur Dateien, die wirklich existieren (kein node:fs nötig, tsconfig ohne Node-Typen).
  const brandPng = Object.keys(import.meta.glob('../../public/brand/*.png')).map((path) => path.replace('../../public', ''));
  const publicPng = Object.keys(import.meta.glob('../../public/*.png')).map((path) => path.replace('../../public/', '/'));

  it('beide Varianten existieren als PNG in public/brand (512 px für die Oberfläche, 1024 px als Icon-Vorlage)', () => {
    for (const src of Object.values(LOGO_SRC)) {
      expect(brandPng, src).toContain(src);
    }
    expect(brandPng).toEqual(expect.arrayContaining(['/brand/coda-logo-dark.png', '/brand/coda-logo-light.png']));
    expect(LOGO_SRC.dark).not.toBe(LOGO_SRC.light);
  });

  it('Favicon und apple-touch-icon bleiben unverändert (Gold) und sind in index.html verlinkt', () => {
    expect(publicPng).toEqual(expect.arrayContaining(['/favicon-32.png', '/apple-touch-icon.png']));
    expect(indexHtml).toContain('href="/favicon-32.png"');
    expect(indexHtml).toContain('href="/apple-touch-icon.png"');
    expect(indexHtml).not.toContain('neon');
    expect(indexHtml).not.toContain('brand/');
  });
});
