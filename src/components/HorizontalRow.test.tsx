import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HorizontalRow, HorizontalRowItem } from './HorizontalRow';

const items = (count: number) =>
  Array.from({ length: count }, (_, i) => (
    <HorizontalRowItem key={i}>
      <button type="button">Karte {i + 1}</button>
    </HorizontalRowItem>
  ));

const list = () => screen.getByRole('list', { name: 'Reihe' });

/** jsdom hat kein Layout: Größen und Scrollstand der Liste vorgeben und die Messung auslösen. */
function setLayout(element: HTMLElement, { scrollWidth, clientWidth, scrollLeft = 0 }: { scrollWidth: number; clientWidth: number; scrollLeft?: number }) {
  Object.defineProperty(element, 'scrollWidth', { configurable: true, value: scrollWidth });
  Object.defineProperty(element, 'clientWidth', { configurable: true, value: clientWidth });
  Object.defineProperty(element, 'scrollLeft', { configurable: true, writable: true, value: scrollLeft });
  act(() => {
    fireEvent.scroll(element);
  });
}

describe('HorizontalRow: Aufbau', () => {
  it('zeigt Überschrift (h3), Untertitel und die Einträge als benannte Liste', () => {
    render(
      <HorizontalRow title="Reihe" subtitle="Ein Untertitel">
        {items(3)}
      </HorizontalRow>,
    );
    expect(screen.getByRole('heading', { level: 3, name: 'Reihe' })).toBeTruthy();
    expect(screen.getByText('Ein Untertitel')).toBeTruthy();
    expect(within(list()).getAllByRole('listitem')).toHaveLength(3);
    // Die Region ist über die Überschrift benannt.
    expect(screen.getByRole('region', { name: 'Reihe' })).toBeTruthy();
  });

  it('die Überschriftenebene und der Listenname sind wählbar', () => {
    render(
      <HorizontalRow title="Reihe" headingLevel={2} listLabel="Alle Karten">
        {items(1)}
      </HorizontalRow>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Reihe' })).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Alle Karten' })).toBeTruthy();
  });

  it('verbirgt die Scrollleiste, begrenzt den Überlauf auf die Liste und rastet Karten ein', () => {
    render(<HorizontalRow title="Reihe">{items(30)}</HorizontalRow>);
    const className = list().className;
    expect(className).toContain('no-scrollbar');
    expect(className).toContain('overflow-x-auto');
    expect(className).toContain('snap-x');
    expect(className).toContain('overscroll-x-contain'); // kein Zurück-Wischen der Seite beim Scrollen der Reihe
    // Nur die Liste scrollt; weder Abschnitt noch Karten erzeugen horizontalen Seitenüberlauf.
    const section = screen.getByRole('region', { name: 'Reihe' });
    expect(section.className).toContain('min-w-0');
    expect(section.className).not.toMatch(/overflow-x-(auto|scroll|visible)/);
    for (const item of within(list()).getAllByRole('listitem')) {
      expect(item.className).toContain('shrink-0');
      expect(item.className).toContain('snap-start');
    }
  });

  it('eine leere Reihe zeigt den Hinweis statt der Liste', () => {
    render(
      <HorizontalRow title="Reihe" empty={<p>Noch nichts da.</p>}>
        {null}
      </HorizontalRow>,
    );
    expect(screen.getByText('Noch nichts da.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByRole('button', { name: /blättern/ })).toBeNull();
  });

  it('"Alle anzeigen" steht in der Kopfzeile und ruft den Handler auf', () => {
    const onClick = vi.fn();
    render(
      <HorizontalRow title="Reihe" showAll={{ label: 'Alle Karten anzeigen', onClick }}>
        {items(2)}
      </HorizontalRow>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Alle Karten anzeigen' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('HorizontalRow: Pfeilknöpfe (nur wenn die Reihe überläuft)', () => {
  const arrows = () => ({
    prev: screen.queryByRole('button', { name: 'Reihe: nach links blättern' }) as HTMLButtonElement | null,
    next: screen.queryByRole('button', { name: 'Reihe: nach rechts blättern' }) as HTMLButtonElement | null,
  });

  it('ohne Überlauf gibt es keine Pfeile', () => {
    render(<HorizontalRow title="Reihe">{items(2)}</HorizontalRow>);
    setLayout(list(), { scrollWidth: 300, clientWidth: 300 });
    expect(arrows()).toEqual({ prev: null, next: null });
  });

  it('mit Überlauf: Pfeile erst ab md sichtbar; am Anfang ist "links" gesperrt, am Ende "rechts"', () => {
    render(<HorizontalRow title="Reihe">{items(20)}</HorizontalRow>);
    setLayout(list(), { scrollWidth: 2000, clientWidth: 500 });
    const { prev, next } = arrows();
    expect(prev?.disabled).toBe(true);
    expect(next?.disabled).toBe(false);
    expect(prev?.parentElement?.className).toContain('hidden');
    expect(prev?.parentElement?.className).toContain('md:inline-flex');

    setLayout(list(), { scrollWidth: 2000, clientWidth: 500, scrollLeft: 700 });
    expect(arrows().prev?.disabled).toBe(false);
    expect(arrows().next?.disabled).toBe(false);

    setLayout(list(), { scrollWidth: 2000, clientWidth: 500, scrollLeft: 1500 });
    expect(arrows().next?.disabled).toBe(true);
  });

  it('ein Klick blättert um einen Teil der sichtbaren Breite (nach rechts positiv, nach links negativ)', () => {
    render(<HorizontalRow title="Reihe">{items(20)}</HorizontalRow>);
    const scrollBy = vi.fn();
    (list() as HTMLElement & { scrollBy: typeof scrollBy }).scrollBy = scrollBy;
    setLayout(list(), { scrollWidth: 2000, clientWidth: 500, scrollLeft: 600 });
    fireEvent.click(arrows().next as HTMLElement);
    expect(scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ left: 400 }));
    fireEvent.click(arrows().prev as HTMLElement);
    expect(scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ left: -400 }));
  });

  it('ohne scrollBy (ältere Webviews) wird scrollLeft gesetzt', () => {
    render(<HorizontalRow title="Reihe">{items(20)}</HorizontalRow>);
    setLayout(list(), { scrollWidth: 2000, clientWidth: 500, scrollLeft: 0 });
    fireEvent.click(arrows().next as HTMLElement);
    expect((list() as HTMLElement).scrollLeft).toBe(400);
  });
});

describe('HorizontalRow: Tastatur', () => {
  it('Pfeil rechts/links springt zur Nachbarkarte; an den Enden bleibt der Fokus', () => {
    render(<HorizontalRow title="Reihe">{items(3)}</HorizontalRow>);
    const card = (n: number) => screen.getByRole('button', { name: `Karte ${n}` });
    card(1).focus();
    fireEvent.keyDown(card(1), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(card(1));
    fireEvent.keyDown(card(1), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(card(2));
    fireEvent.keyDown(card(2), { key: 'ArrowRight' });
    fireEvent.keyDown(card(3), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(card(3));
    fireEvent.keyDown(card(3), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(card(2));
  });

  it('mit Alt, Strg, Umschalt oder Cmd greift die Reihe nicht ein (z. B. Alt + Pfeil zum Umsortieren)', () => {
    render(<HorizontalRow title="Reihe">{items(2)}</HorizontalRow>);
    const first = screen.getByRole('button', { name: 'Karte 1' });
    first.focus();
    for (const modifier of ['altKey', 'ctrlKey', 'shiftKey', 'metaKey']) {
      const notPrevented = fireEvent.keyDown(first, { key: 'ArrowRight', [modifier]: true });
      expect(notPrevented, modifier).toBe(true);
      expect(document.activeElement).toBe(first);
    }
  });

  it('weitere Knöpfe innerhalb einer Karte behalten ihre Pfeiltasten', () => {
    render(
      <HorizontalRow title="Reihe">
        <HorizontalRowItem>
          <button type="button">Karte 1</button>
          <button type="button">Menü 1</button>
        </HorizontalRowItem>
        <HorizontalRowItem>
          <button type="button">Karte 2</button>
        </HorizontalRowItem>
      </HorizontalRow>,
    );
    const menu = screen.getByRole('button', { name: 'Menü 1' });
    menu.focus();
    expect(fireEvent.keyDown(menu, { key: 'ArrowRight' })).toBe(true); // nicht abgefangen
    expect(document.activeElement).toBe(menu);
  });
});
