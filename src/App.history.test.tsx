import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { useCodaStore } from './store/useCodaStore';
import { makeTrack, resetStore } from './test/fixtures';

const tracks = [
  makeTrack('1', { title: 'Where Is The Love', artist: 'Black Eyed Peas', album: 'Elephunk' }),
  makeTrack('2', { title: 'Hello', artist: 'Adele', album: '25' }),
];

const nav = () => within(screen.getByRole('navigation'));
const goTo = (name: string | RegExp) => fireEvent.click(nav().getByRole('button', { name }));
const headerEl = () => screen.getByTestId('app-header');
const header = () => within(headerEl());
const back = () => header().getByRole('button', { name: 'Zurück' }) as HTMLButtonElement;
const forward = () => header().getByRole('button', { name: 'Vor' }) as HTMLButtonElement;
const current = () => nav().getByRole('button', { current: 'page' }).textContent;
const setScrollY = (value: number) => {
  Object.defineProperty(window, 'scrollY', { value, configurable: true, writable: true });
  act(() => {
    window.dispatchEvent(new Event('scroll'));
  });
};

beforeEach(() => {
  resetStore(tracks);
  document.body.innerHTML = '';
  setScrollY(0);
});

describe('Kopfzeile: Zurück und Vor', () => {
  it('stehen ganz links in der Kopfzeile (vor der Suche), haben aria-label, Kurzbefehl und sind zu Beginn deaktiviert', () => {
    render(<App />);
    const group = header().getByRole('group', { name: 'Verlauf' });
    expect(headerEl().firstElementChild?.tagName).toBe('H1'); // nur die unsichtbare Überschrift davor
    expect(headerEl().children[1]).toBe(group);
    expect(group.contains(back())).toBe(true);
    expect(group.compareDocumentPosition(document.getElementById('global-search') as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(back().disabled).toBe(true);
    expect(forward().disabled).toBe(true);
    expect(back().getAttribute('aria-keyshortcuts')).toBe('Alt+ArrowLeft');
    expect(forward().getAttribute('aria-keyshortcuts')).toBe('Alt+ArrowRight');
    // Tooltip (Sprechblase) mit demselben Text wie das aria-label
    expect(within(group).getByRole('tooltip', { name: 'Zurück' })).toBeTruthy();
  });

  it('folgen dem Verlauf nach Wechseln zwischen den Hauptbereichen; an den Enden deaktiviert', () => {
    render(<App />);
    const start = current();
    goTo('Home');
    goTo('Künstler');
    goTo('Playlists');
    expect(current()).toBe('Playlists');
    expect(back().disabled).toBe(false);
    expect(forward().disabled).toBe(true);

    fireEvent.click(back());
    expect(current()).toBe('Künstler');
    expect(forward().disabled).toBe(false);
    fireEvent.click(back());
    expect(current()).toBe('Home');
    fireEvent.click(back());
    expect(current()).toBe(start);
    expect(back().disabled).toBe(true);

    fireEvent.click(forward());
    fireEvent.click(forward());
    fireEvent.click(forward());
    expect(current()).toBe('Playlists');
    expect(forward().disabled).toBe(true);
    expect(back().disabled).toBe(false);
  });

  it('ein neuer Wechsel nach einem Schritt zurück verwirft "Vor"', () => {
    render(<App />);
    goTo('Home');
    goTo('Künstler');
    fireEvent.click(back());
    expect(forward().disabled).toBe(false);
    goTo('Warteschlange');
    expect(forward().disabled).toBe(true);
    fireEvent.click(back());
    expect(current()).toBe('Home');
  });

  it('derselbe Bereich noch einmal angeklickt erzeugt keinen Verlaufseintrag', () => {
    render(<App />);
    goTo('Home');
    goTo('Home');
    goTo('Home');
    fireEvent.click(back());
    expect(current()).toBe('Kollektion');
    expect(back().disabled).toBe(true);
  });

  it('das Öffnen eines Albums ist ein Schritt: Zurück schließt es, Vor öffnet es wieder', () => {
    render(<App />);
    goTo('Kollektion');
    fireEvent.click(screen.getAllByRole('button', { name: /^Album Elephunk/ })[0]);
    expect(screen.getByRole('dialog', { name: 'Elephunk' })).toBeTruthy();
    expect(back().disabled).toBe(false);

    fireEvent.click(back());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(current()).toBe('Kollektion');
    expect(back().disabled).toBe(true);

    fireEvent.click(forward());
    expect(screen.getByRole('dialog', { name: 'Elephunk' })).toBeTruthy();
    expect(forward().disabled).toBe(true);
  });

  it('das Schließen des Albums mit dem Kreuz zählt als Schritt zurück (kein doppelter Eintrag)', () => {
    render(<App />);
    goTo('Kollektion');
    fireEvent.click(screen.getAllByRole('button', { name: /^Album Elephunk/ })[0]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dialog schließen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(back().disabled).toBe(true);
    expect(forward().disabled).toBe(false);
  });

  it('das Öffnen eines Künstlers und einer Playlist sind Schritte; Zurück führt zur Übersicht davor', () => {
    useCodaStore.getState().createPlaylist('Mix');
    render(<App />);
    goTo('Künstler');
    fireEvent.click(within(screen.getByRole('list', { name: 'Künstlerliste' })).getByRole('button', { name: 'Künstler Adele öffnen' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Adele' })).toBeTruthy();
    fireEvent.click(back());
    expect(screen.getByRole('list', { name: 'Künstlerliste' })).toBeTruthy();
    fireEvent.click(forward());
    expect(screen.getByRole('heading', { level: 2, name: 'Adele' })).toBeTruthy();

    goTo('Playlists');
    fireEvent.click(screen.getAllByRole('button', { name: /^Mix/ })[0]);
    expect(screen.getByRole('heading', { level: 2, name: 'Mix' })).toBeTruthy();
    fireEvent.click(back());
    expect(screen.queryByRole('heading', { level: 2, name: 'Mix' })).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Playlists' })).toBeTruthy();
    fireEvent.click(back());
    expect(screen.getByRole('heading', { level: 2, name: 'Adele' })).toBeTruthy();
  });

  it('ein Künstler aus einer offenen Albumansicht: Zurück führt zum Album, nicht daran vorbei', () => {
    render(<App />);
    goTo('Kollektion');
    fireEvent.click(screen.getAllByRole('button', { name: /^Album Elephunk/ })[0]);
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getAllByRole('button', { name: /Black Eyed Peas/ })[0]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Black Eyed Peas' })).toBeTruthy();
    fireEvent.click(back());
    expect(screen.getByRole('dialog', { name: 'Elephunk' })).toBeTruthy();
  });

  describe('Tastatur', () => {
    const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.body) =>
      fireEvent.keyDown(target, { key, altKey: true, ...init });

    it('Alt + Pfeil links/rechts geht zurück und vor', () => {
      render(<App />);
      goTo('Home');
      goTo('Künstler');
      press('ArrowLeft');
      expect(current()).toBe('Home');
      press('ArrowRight');
      expect(current()).toBe('Künstler');
      // am Ende passiert nichts
      press('ArrowRight');
      expect(current()).toBe('Künstler');
    });

    it('ohne Alt, mit zusätzlicher Umschalt-/Strg-Taste und in Eingabefeldern bleibt der Verlauf unberührt', () => {
      render(<App />);
      goTo('Home');
      press('ArrowLeft', { altKey: false });
      press('ArrowLeft', { shiftKey: true });
      press('ArrowLeft', { ctrlKey: true });
      press('ArrowLeft', {}, document.getElementById('global-search') as HTMLElement);
      expect(current()).toBe('Home');
      press('ArrowLeft');
      expect(current()).toBe('Kollektion');
    });
  });
});

describe('Kopfzeile: feste Plätze rechts', () => {
  /** Die Plätze rechts in Reihenfolge, mit Klassen: so sieht man, ob etwas verrutscht. */
  const actions = () => screen.getByTestId('header-actions');
  const layout = () => Array.from(actions().children).map((child) => `${child.tagName}.${child.className}`);

  it('Nach oben, Lupe, Erscheinungsbild und + haben immer dieselbe Reihenfolge und dieselben Plätze', () => {
    render(<App />);
    const before = layout();
    expect(before).toHaveLength(4);
    expect(actions().children[0].getAttribute('data-slot')).toBe('back-to-top');
    expect(actions().children[1].getAttribute('data-slot')).toBe('search-toggle');
    expect(within(actions() as HTMLElement).getByRole('button', { name: /^Erscheinungsbild/ })).toBe(
      actions().children[2].querySelector('button'),
    );
    expect(actions().children[3].querySelector('button')).toBe(within(actions() as HTMLElement).getByRole('button', { name: 'Hinzufügen' }));

    setScrollY(500);
    expect(screen.getByRole('button', { name: 'Suche öffnen' })).toBeTruthy();
    expect(layout()).toEqual(before); // Klassen der Plätze unverändert: nichts verschiebt sich
    // Die Lupe liegt im reservierten Platz links vom Erscheinungsbild, nicht an dessen Stelle.
    expect(actions().children[1].contains(screen.getByRole('button', { name: 'Suche öffnen' }))).toBe(true);

    setScrollY(0);
    expect(layout()).toEqual(before);
    expect(screen.queryByRole('button', { name: 'Suche öffnen' })).toBeNull();
  });

  it('die Plätze sind feste Kästen (gleiche Breite wie die Knöpfe) und die Gruppe sitzt immer rechts (ml-auto, nicht md:ml-0)', () => {
    render(<App />);
    const slots = [actions().children[0], actions().children[1]];
    for (const slot of slots) {
      expect(slot.className).toContain('w-9');
      expect(slot.className).toContain('h-9');
      expect(slot.className).toContain('shrink-0');
    }
    expect(actions().className).toContain('ml-auto');
    expect(actions().className).not.toContain('md:ml-0');
    // Mit erscheinender Lupe (Suchfeld weg) bleibt die Gruppe rechts.
    setScrollY(500);
    expect(actions().className).toContain('ml-auto');
    expect(actions().className).not.toContain('md:ml-0');
  });

  it('die Kopfzeile bleibt beim Scrollen sichtbar (sticky) und trägt den Tauri-Ziehstreifen-Bereich', () => {
    render(<App />);
    expect(headerEl().className).toContain('sticky');
    expect(headerEl().className).toContain('top-0');
    expect(headerEl().className).toContain('pt-8');
    expect(headerEl().getAttribute('data-tauri-drag-region')).toBe('');
  });

  it('"Nach oben" erscheint nur, wenn gescrollt; er hat einen festen Platz und scrollt nach oben', () => {
    const spy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    render(<App />);
    const slot = actions().children[0];
    expect(screen.queryByRole('button', { name: 'Nach oben' })).toBeNull();
    expect(slot.children).toHaveLength(0);
    setScrollY(500);
    const button = screen.getByRole('button', { name: 'Nach oben' });
    expect(slot.contains(button)).toBe(true);
    fireEvent.click(button);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    setScrollY(0);
    expect(screen.queryByRole('button', { name: 'Nach oben' })).toBeNull();
    spy.mockRestore();
  });

  it('es gibt keinen klebenden Ansichtstitel mehr', () => {
    render(<App />);
    setScrollY(800);
    expect(screen.queryByTestId('sticky-view-header')).toBeNull();
  });
});
