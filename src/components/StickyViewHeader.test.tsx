import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StickyViewHeader } from './StickyViewHeader';

const setScrollY = (value: number) => {
  Object.defineProperty(window, 'scrollY', { value, configurable: true, writable: true });
  act(() => {
    window.dispatchEvent(new Event('scroll'));
  });
};

const stubReducedMotion = (reduced: boolean) => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reduced && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })),
  );
};

let scrollTo: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true, writable: true });
  scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('StickyViewHeader', () => {
  it('ist am Seitenanfang verborgen und erscheint nach ca. 300 px Scroll-Tiefe', () => {
    render(<StickyViewHeader title="Kollektion" />);
    expect(screen.queryByTestId('sticky-view-header')).toBeNull();
    setScrollY(300);
    expect(screen.queryByTestId('sticky-view-header')).toBeNull();
    setScrollY(301);
    expect(screen.getByTestId('sticky-view-header')).toBeTruthy();
    expect(screen.getByText('Kollektion').className).toContain('truncate');
  });

  it('verschwindet wieder, wenn man nach oben zurückscrollt', () => {
    render(<StickyViewHeader title="Kollektion" />);
    setScrollY(800);
    expect(screen.getByTestId('sticky-view-header')).toBeTruthy();
    setScrollY(10);
    expect(screen.queryByTestId('sticky-view-header')).toBeNull();
  });

  it('ist schon sichtbar, wenn die Seite beim Einhängen tiefer steht', () => {
    Object.defineProperty(window, 'scrollY', { value: 900, configurable: true, writable: true });
    render(<StickyViewHeader title="Playlists" />);
    expect(screen.getByTestId('sticky-view-header')).toBeTruthy();
  });

  it('hört passiv auf scroll und räumt den Listener beim Entfernen auf', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { unmount } = render(<StickyViewHeader title="Kollektion" />);
    const call = add.mock.calls.find(([type]) => type === 'scroll');
    expect(call?.[2]).toEqual({ passive: true });
    unmount();
    expect(remove.mock.calls.some(([type]) => type === 'scroll')).toBe(true);
  });

  it('"Nach oben" hat aria-label, scrollt weich nach top 0 und gibt den Fokus an den Hauptbereich', () => {
    stubReducedMotion(false);
    render(
      <main tabIndex={-1}>
        <StickyViewHeader title="Kollektion" />
      </main>,
    );
    setScrollY(1000);
    const button = screen.getByRole('button', { name: 'Nach oben' });
    fireEvent.click(button);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  it('scrollt bei "Bewegung reduzieren" ohne Animation', () => {
    stubReducedMotion(true);
    render(<StickyViewHeader title="Kollektion" />);
    setScrollY(1000);
    fireEvent.click(screen.getByRole('button', { name: 'Nach oben' }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  it('klebt mit dem übergebenen Abstand unter der Suchleiste und liegt auf z-30 (unter Ziehstreifen z-50 und Player z-40)', () => {
    render(<StickyViewHeader title="Kollektion" top={96} />);
    setScrollY(500);
    const header = screen.getByTestId('sticky-view-header');
    expect(header.style.top).toBe('96px');
    expect(header.className).toContain('sticky');
    expect(header.className).toContain('z-30');
  });

  it('ist eine normale Tab-Station (keine Fokusfalle, kein tabindex)', () => {
    render(<StickyViewHeader title="Kollektion" />);
    setScrollY(500);
    const button = screen.getByRole('button', { name: 'Nach oben' });
    expect(button.getAttribute('tabindex')).toBeNull();
    button.focus();
    expect(document.activeElement).toBe(button);
  });
});
