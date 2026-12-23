import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMiniMode } from '../platform/useMiniMode';
import { useCodaStore } from '../store/useCodaStore';
import { useNoticeStore } from '../store/useNoticeStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { MiniPlayer } from './MiniPlayer';

vi.mock('../platform/window', () => ({
  enterMiniWindow: vi.fn(async () => true),
  exitMiniWindow: vi.fn(async () => true),
  setWindowAlwaysOnTop: vi.fn(async () => undefined),
}));

const a = makeTrack('a', { title: 'Nachtfahrt', artist: 'Lena', durationSec: 200 });
const b = makeTrack('b');
const state = () => useCodaStore.getState();

beforeEach(() => {
  resetStore([a, b]);
  Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
  useMiniMode.setState({ mini: true, busy: false, alwaysOnTop: false });
});

describe('MiniPlayer', () => {
  it('zeigt Titel, Künstler und Cover des laufenden Titels', () => {
    state().play(a, ['a', 'b']);
    render(<MiniPlayer />);
    expect(screen.getByRole('region', { name: 'Mini-Player' })).toBeTruthy();
    expect(screen.getByText('Nachtfahrt')).toBeTruthy();
    expect(screen.getByText('Lena')).toBeTruthy();
  });

  it('das Cover füllt die ganze Fläche als Hintergrund hinter allem', () => {
    state().play(makeTrack('c', { title: 'Mit Cover', album: 'Album c', coverUrl: 'https://example.test/cover.jpg' }), ['c']);
    render(<MiniPlayer />);
    const cover = screen.getByTestId('mini-cover');
    expect(cover.className).toContain('mini-cover');
    expect(cover.className).toContain('absolute');
    expect(cover.className).toContain('inset-0');
    const img = cover.querySelector('img') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('https://example.test/cover.jpg');
    expect(img.className).toContain('object-cover');
    expect(cover.firstElementChild?.className).toContain('rounded-none');
    // Verlauf zur Lesbarkeit liegt über dem Cover, unter den Inhalten.
    const scrim = screen.getByTestId('mini-scrim');
    expect(scrim.className).toContain('inset-0');
    expect(scrim.className).toContain('pointer-events-none');
    expect(cover.compareDocumentPosition(scrim) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('ohne Cover erscheint der Platzhalter-Verlauf als Hintergrund', () => {
    state().play(a, ['a', 'b']);
    render(<MiniPlayer />);
    const frame = screen.getByTestId('mini-cover').firstElementChild as HTMLElement;
    expect(screen.getByTestId('mini-cover').querySelector('img')).toBeNull();
    expect(frame.style.backgroundImage).toContain('linear-gradient');
    expect(screen.getByTestId('mini-cover').querySelector('svg.lucide-disc3')).not.toBeNull();
  });

  it('enthält nur Steuerung, keine Seitenleiste, Listen oder Navigation', () => {
    state().play(a, ['a', 'b']);
    render(<MiniPlayer />);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    for (const name of ['Vorheriger Titel', 'Pause', 'Nächster Titel', 'Wiedergabeposition']) {
      expect(screen.getByLabelText(name)).toBeTruthy();
    }
  });

  it('steuert denselben Store: Weiter, Zurück, Play/Pause', () => {
    state().play(a, ['a', 'b']);
    render(<MiniPlayer />);
    fireEvent.click(screen.getByLabelText('Nächster Titel'));
    expect(state().currentTrack?.id).toBe('b');
    fireEvent.click(screen.getByLabelText('Vorheriger Titel'));
    expect(state().currentTrack?.id).toBe('a');
    expect(state().isPlaying).toBe(true);
    fireEvent.click(screen.getByLabelText('Pause'));
    expect(state().isPlaying).toBe(false);
    expect(screen.getByLabelText('Wiedergabe')).toBeTruthy();
  });

  it('Steuerung: eine Reihe nur aus Icon-Knöpfen in der Reihenfolge Zufällig, Zurück, Play, Weiter, Wiederholen', () => {
    state().play(a, ['a', 'b']);
    render(<MiniPlayer />);
    const names = ['Zufällige Wiedergabe', 'Vorheriger Titel', 'Pause', 'Nächster Titel', 'Wiederholen: aus'];
    const buttons = names.map((name) => screen.getByRole('button', { name }));
    const row = buttons[0].closest('div.flex') as HTMLElement;
    for (const button of buttons) {
      expect(row.contains(button)).toBe(true);
      expect(button.textContent).toBe('');
      expect(button.querySelector('svg')).not.toBeNull();
    }
    for (let i = 1; i < buttons.length; i += 1) {
      expect(buttons[i - 1].compareDocumentPosition(buttons[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // Play ist der größte Knopf, Akzentfläche mit onAccent-Symbol.
    const play = buttons[2];
    expect(play.className).toContain('bg-coda-accent');
    expect(play.className).toContain('text-coda-onAccent');
    expect(play.className).toContain('h-14');
    expect(buttons[1].className).not.toContain('h-14');
  });

  it('Zufällig und Wiederholen zeigen ihren Zustand und schalten den Store um', () => {
    state().play(a, ['a', 'b']);
    render(<MiniPlayer />);
    const shuffle = screen.getByRole('button', { name: 'Zufällige Wiedergabe' });
    expect(shuffle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(shuffle);
    expect(state().shuffle).toBe(true);
    expect(shuffle.getAttribute('aria-pressed')).toBe('true');
    expect(shuffle.className).toContain('text-[rgb(var(--coda-accent))]');

    const repeat = screen.getByRole('button', { name: 'Wiederholen: aus' });
    expect(repeat.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(repeat);
    expect(state().repeat).toBe('all');
    expect(screen.getByRole('button', { name: 'Wiederholen: alle Titel' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Wiederholen: alle Titel' }));
    expect(state().repeat).toBe('one');
    const one = screen.getByRole('button', { name: 'Wiederholen: aktueller Titel' });
    expect(one.querySelector('svg.lucide-repeat1')).not.toBeNull();
    fireEvent.click(one);
    expect(state().repeat).toBe('off');
  });

  it('Fortschritt: dünne Leiste mit Akzentfüllung, Klick springt, Pfeiltasten suchen', () => {
    state().play(a, ['a']);
    state().setProgress(50);
    render(<MiniPlayer />);
    const slider = screen.getByRole('slider', { name: 'Wiedergabeposition' });
    expect(slider.querySelector('.h-1')).not.toBeNull();
    expect(slider.querySelector('.rounded-full')).not.toBeNull();
    const fill = screen.getByTestId('mini-progress-fill');
    expect(fill.className).toContain('bg-coda-accent');
    expect(fill.style.width).toBe('25%');

    slider.getBoundingClientRect = () => ({ left: 0, right: 300, width: 300, top: 0, bottom: 4, height: 4, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(slider, { clientX: 150 });
    expect(state().progressSec).toBe(100);
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(state().progressSec).toBe(105);
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(state().progressSec).toBe(100);
  });

  it('Play ist ein Icon-Knopf mit aria-label (kein Text)', () => {
    state().play(a, ['a']);
    render(<MiniPlayer />);
    const pause = screen.getByRole('button', { name: 'Pause' });
    expect(pause.textContent).toBe('');
    expect(pause.querySelector('svg.lucide-pause')).not.toBeNull();
    fireEvent.click(pause);
    const play = screen.getByRole('button', { name: 'Wiedergabe' });
    expect(play.querySelector('svg.lucide-play')).not.toBeNull();
  });

  it('deaktiviert die Steuerung ohne Titel und zeigt "Nichts läuft"', () => {
    render(<MiniPlayer />);
    expect(screen.getByText('Nichts läuft')).toBeTruthy();
    expect(screen.getByTestId('mini-cover').querySelector('img')).toBeNull();
    expect((screen.getByLabelText('Vorheriger Titel') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('Wiedergabe') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('Nächster Titel') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByLabelText('Wiedergabeposition').getAttribute('aria-disabled')).toBe('true');
  });

  it('der Fortschrittsregler hat ARIA-Werte und lässt sich per Tastatur bedienen', () => {
    state().play(a, ['a']);
    state().setProgress(30);
    render(<MiniPlayer />);
    const slider = screen.getByRole('slider', { name: 'Wiedergabeposition' });
    expect(slider.getAttribute('aria-valuemax')).toBe('200');
    expect(slider.getAttribute('aria-valuetext')).toMatch(/von/);
    fireEvent.keyDown(slider, { key: 'End' });
    expect(state().progressSec).toBe(200);
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(state().progressSec).toBe(0);
  });

  it('"Vollansicht" ist ein reiner Icon-Knopf (Symbol wie "Mini-Player") und verlässt den Mini-Modus', async () => {
    render(<MiniPlayer />);
    const exit = screen.getByRole('button', { name: 'Vollansicht' });
    expect(exit.textContent).toBe('');
    expect(exit.querySelector('svg.lucide-picture-in-picture2')).not.toBeNull();
    fireEvent.click(exit);
    await vi.waitFor(() => expect(useMiniMode.getState().mini).toBe(false));
  });

  it('"Immer im Vordergrund" ist ein Umschalter mit aria-pressed', async () => {
    render(<MiniPlayer />);
    const pin = screen.getByRole('button', { name: 'Immer im Vordergrund' });
    expect(pin.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(pin);
    await vi.waitFor(() => expect(pin.getAttribute('aria-pressed')).toBe('true'));
  });

  it('Kopf: runder Vollansicht-Knopf oben links, runder Pin oben rechts, beide nur Icons mit Tooltip', () => {
    render(<MiniPlayer />);
    const exit = screen.getByRole('button', { name: 'Vollansicht' });
    const pin = screen.getByRole('button', { name: 'Immer im Vordergrund' });
    const top = screen.getByTestId('mini-top');
    expect(top.contains(exit) && top.contains(pin)).toBe(true);
    expect(top.querySelectorAll('button')).toHaveLength(2);
    // Rechts oben wie in der Vollansicht: Pin, dann der Wechsel zur Vollansicht ganz rechts.
    expect(pin.compareDocumentPosition(exit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(top.className).toContain('justify-end');
    for (const button of [exit, pin]) {
      expect(button.textContent).toBe('');
      expect(button.className).toContain('rounded-full');
    }
    // Tooltips tragen die Beschriftung.
    const tips = screen.getAllByRole('tooltip', { hidden: true }).map((tip) => tip.textContent);
    expect(tips).toEqual(expect.arrayContaining(['Vollansicht', 'Immer im Vordergrund']));
  });

  describe('Ziehbereich (Tauri)', () => {
    const regions = () => [...document.querySelectorAll('[data-tauri-drag-region]')];

    it('rendert einen Kopfstreifen über die ganze Breite und das Cover als Ziehbereich', () => {
      state().play(a, ['a', 'b']);
      render(<MiniPlayer />);
      const strip = screen.getByTestId('mini-drag-strip');
      expect(strip.hasAttribute('data-tauri-drag-region')).toBe(true);
      expect(strip.className).toContain('inset-x-0');
      expect(strip.className).toContain('top-0');
      expect(strip.className).toContain('h-8');
      expect(screen.getByTestId('mini-cover').hasAttribute('data-tauri-drag-region')).toBe(true);
      expect(regions().some((el) => el.querySelector('img, [role="img"], svg'))).toBe(true);
      expect(regions()).toHaveLength(2);
      // Der Streifen liegt über dem Cover (und unter den Knöpfen), damit der obere Rand zum Verschieben bleibt.
      expect(strip.className).toContain('z-[2]');
    });

    it('kein Knopf und kein Regler liegt innerhalb eines Ziehbereichs', () => {
      state().play(a, ['a', 'b']);
      render(<MiniPlayer />);
      for (const region of regions()) {
        expect(region.querySelector('button, [role="slider"], a, input'), region.outerHTML).toBeNull();
        expect(region.closest('button, [role="slider"]')).toBeNull();
      }
    });

    it('Titel, Künstler, Cover und Verlauf sind für die Maus durchlässig, damit der Klick auf dem Träger landet', () => {
      state().play(a, ['a', 'b']);
      render(<MiniPlayer />);
      for (const el of [screen.getByText('Nachtfahrt'), screen.getByText('Lena'), screen.getByTestId('mini-scrim')]) {
        expect(el.closest('.pointer-events-none')).not.toBeNull();
        expect(el.closest('.pointer-events-auto')).toBeNull();
      }
      expect(screen.getByTestId('mini-cover').querySelector('img, svg')?.closest('.pointer-events-none')).not.toBeNull();
    });

    it('jeder Knopf und der Regler ist ausdrücklich klickbar (pointer-events-auto) und kein Ziehbereich', () => {
      state().play(a, ['a', 'b']);
      render(<MiniPlayer />);
      const controls = [...screen.getByRole('region', { name: 'Mini-Player' }).querySelectorAll('button, [role="slider"]')];
      expect(controls.length).toBeGreaterThanOrEqual(10);
      for (const control of controls) {
        expect(control.className, control.outerHTML).toContain('pointer-events-auto');
        expect(control.closest('[data-tauri-drag-region]')).toBeNull();
      }
    });

    it('ohne Tauri (Browser) gibt es keinen Ziehbereich', () => {
      Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
      render(<MiniPlayer />);
      expect(regions()).toHaveLength(0);
      expect(screen.getByRole('region', { name: 'Mini-Player' }).className).not.toContain('pt-8');
    });
  });

  it('zeigt einen Wiedergabefehler, auch ohne Titel', () => {
    state().setPlaybackError('Datei fehlt');
    render(<MiniPlayer />);
    expect(screen.getByRole('alert').textContent).toBe('Datei fehlt');
  });

  it('der Mini-Player ist unabhängig vom Erscheinungsbild dunkel (feste Farben statt Hellmodus-Tokens)', () => {
    state().play(a, ['a']);
    render(<MiniPlayer />);
    const root = screen.getByRole('region', { name: 'Mini-Player' });
    expect(root.className).toContain('bg-black');
    expect(root.className).toContain('text-white');
    expect(screen.getByText('Nachtfahrt').className).toContain('text-white');
    expect(screen.getByText('Lena').className).toContain('text-white/70');
  });
});

describe('MiniPlayer: Album, Like und Teilen', () => {
  const writeText = vi.fn(async () => undefined);
  beforeEach(() => {
    writeText.mockClear();
    useNoticeStore.setState({ message: null });
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__'); // Teilen ohne System-Menü: Zwischenablage
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });

  it('ohne laufenden Titel gibt es die drei Knöpfe nicht', () => {
    render(<MiniPlayer />);
    expect(screen.queryByRole('button', { name: 'Album öffnen (Vollansicht)' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Lieblingsliedern/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /teilen/ })).toBeNull();
  });

  it('Like (Stern wie in den übrigen Ansichten) und Teilen stehen rechts neben dem Titel, nichts überlappt', () => {
    state().play(a, ['a', 'b']);
    render(<MiniPlayer />);
    const like = screen.getByRole('button', { name: 'Nachtfahrt zu Lieblingsliedern hinzufügen' });
    const share = screen.getByRole('button', { name: 'Nachtfahrt teilen' });
    expect(like.querySelector('svg.lucide-star')).not.toBeNull();
    const title = screen.getByText('Nachtfahrt');
    for (const button of [share, like]) {
      expect(title.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(button.textContent).toBe('');
    }
    // Reihenfolge rechts: Teilen, Like (Like am äußersten Rand). Der Album-Knopf entfällt; Album über das Cover und die Platte.
    expect(screen.queryByRole('button', { name: 'Album öffnen (Vollansicht)' })).toBeNull();
    expect(share.compareDocumentPosition(like) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(like);
    expect(screen.getByRole('button', { name: 'Nachtfahrt aus Lieblingsliedern entfernen' }).className).toContain('text-[rgb(var(--coda-accent))]');
  });

  it('Like-Knopf: schaltet den laufenden Titel um (Herz gefüllt, aria-pressed)', () => {
    state().play(a, ['a', 'b']);
    render(<MiniPlayer />);
    fireEvent.click(screen.getByRole('button', { name: 'Nachtfahrt zu Lieblingsliedern hinzufügen' }));
    expect(state().playlists[0]).toMatchObject({ name: 'Lieblingslieder', trackIds: ['a'] });
    const liked = screen.getByRole('button', { name: 'Nachtfahrt aus Lieblingsliedern entfernen' });
    expect(liked.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(liked);
    expect(state().playlists[0].trackIds).toEqual([]);
  });

  it('Teilen-Knopf: kopiert "Interpret\nAlbum\nTitel" und meldet es im Mini-Fenster', async () => {
    state().play(a, ['a', 'b']);
    render(<MiniPlayer />);
    fireEvent.click(screen.getByRole('button', { name: 'Nachtfahrt teilen' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Lena\nAlbum a\nNachtfahrt'));
    await waitFor(() => expect(screen.getByText('In die Zwischenablage kopiert')).toBeTruthy());
    expect(within(screen.getByRole('region', { name: 'Mini-Player' })).getByText('In die Zwischenablage kopiert')).toBeTruthy();
  });

  it('die neuen Knöpfe liegen nicht im Ziehbereich', () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
    state().play(a, ['a', 'b']);
    render(<MiniPlayer />);
    for (const name of ['Nachtfahrt zu Lieblingsliedern hinzufügen', 'Nachtfahrt teilen']) {
      const button = screen.getByRole('button', { name });
      expect(button.closest('[data-tauri-drag-region]')).toBeNull();
    }
  });
});
