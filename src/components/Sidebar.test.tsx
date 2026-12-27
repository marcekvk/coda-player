import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROFILE_STORAGE_KEY } from '../profile/profile';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { Sidebar } from './Sidebar';
import type { ViewId } from './Sidebar';

const stored = () => JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? 'null') as Record<string, unknown> | null;
const aside = () => document.querySelector('aside') as HTMLElement;

function renderSidebar(
  activeView: ViewId = 'library',
  onNavigate: (view: ViewId) => void = () => undefined,
  { settingsOpen = false, onOpenSettings = () => undefined }: { settingsOpen?: boolean; onOpenSettings?: () => void } = {},
) {
  return render(
    <Sidebar activeView={activeView} onNavigate={onNavigate} onOpenSettings={onOpenSettings} settingsOpen={settingsOpen} />,
  );
}

beforeEach(() => resetStore());

describe('Namen und Reihenfolge', () => {
  it('zeigt Home, Kollektion, Playlists, Künstler, Warteschlange und darunter das Zahnrad für die Einstellungen', () => {
    renderSidebar();
    const names = within(screen.getByRole('navigation', { name: 'Hauptnavigation' }))
      .getAllByRole('button')
      .map((button) => button.textContent?.trim());
    expect(names).toEqual(['Home', 'Kollektion', 'Playlists', 'Künstler', 'Wunschliste', 'Warteschlange', 'Einstellungen']);
  });

  it('die alten Namen sind weg', () => {
    renderSidebar();
    expect(screen.queryByText('Home / Entdecken')).toBeNull();
    expect(screen.queryByText('Meine Bibliothek')).toBeNull();
    expect(screen.queryByText(/Quellen/)).toBeNull(); // Musikquellen stehen in den Einstellungen
  });

  it('Englisch: Home, Collection, Playlists, Artists, Queue, Settings', () => {
    useProfileStore.getState().setLocale('en');
    renderSidebar();
    expect(
      within(screen.getByRole('navigation')).getAllByRole('button').map((button) => button.textContent?.trim()),
    ).toEqual(['Home', 'Collection', 'Playlists', 'Artists', 'Wishlist', 'Queue', 'Settings']);
  });

  it('markiert die aktive Ansicht und meldet Klicks', () => {
    const onNavigate = vi.fn();
    renderSidebar('artists', onNavigate);
    expect(screen.getByRole('button', { name: 'Künstler' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'Kollektion' }).getAttribute('aria-current')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Künstler' }));
    expect(onNavigate.mock.calls).toEqual([['artists']]);
  });
});

describe('Einstellungen ganz unten (Zahnrad)', () => {
  it('steht als letzter Eintrag, abgesetzt durch Trennlinie und nach unten gedrückt', () => {
    renderSidebar();
    const gear = screen.getByRole('button', { name: 'Einstellungen' });
    const wrapper = gear.closest('div.md\\:mt-auto');
    expect(wrapper).not.toBeNull();
    expect(wrapper?.className).toContain('md:border-t');
    const buttons = within(screen.getByRole('navigation')).getAllByRole('button');
    expect(buttons[buttons.length - 1]).toBe(gear);
    expect(within(screen.getByRole('list')).queryByRole('button', { name: 'Einstellungen' })).toBeNull();
  });

  it('ist kein Profil-Avatar mehr: das Zahnrad zeigt die Beschriftung „Einstellungen“ und öffnet das Overlay', () => {
    act(() => useProfileStore.getState().setDisplayName('Mia Lee'));
    const onOpenSettings = vi.fn();
    renderSidebar('library', () => undefined, { onOpenSettings });
    expect(screen.queryByTestId('nav-avatar')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mia Lee' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('ist aktiv markiert, solange die Einstellungen offen sind', () => {
    renderSidebar('library', () => undefined, { settingsOpen: true });
    expect(screen.getByRole('button', { name: 'Einstellungen' }).getAttribute('aria-current')).toBe('page');
  });
});

describe('Einklappen', () => {
  const toggle = () => screen.getByRole('button', { name: 'Seitenleiste' });

  it('startet aufgeklappt mit aria-expanded und Tooltip „Seitenleiste einklappen“', () => {
    renderSidebar();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(aside().getAttribute('data-collapsed')).toBe('false');
    expect(aside().className).toContain('md:w-64');
    expect(screen.getByRole('tooltip', { name: 'Seitenleiste einklappen', hidden: true })).toBeTruthy();
  });

  it('klappt auf die Icon-Leiste zusammen (64 px), Beschriftungen bleiben für Hilfstechnik, Tooltips tragen die Namen', () => {
    renderSidebar();
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(aside().getAttribute('data-collapsed')).toBe('true');
    expect(aside().className).toContain('md:w-16');
    expect(aside().className).not.toContain('md:w-64');
    // Beschriftung nur noch sr-only
    const label = within(screen.getByRole('button', { name: 'Kollektion' })).getByText('Kollektion');
    expect(label.className).toBe('sr-only');
    // Tooltip mit Namen (rechts neben dem Icon)
    const tips = screen.getAllByRole('tooltip', { hidden: true }).map((tip) => tip.textContent);
    expect(tips).toEqual(expect.arrayContaining(['Home', 'Kollektion', 'Playlists', 'Künstler', 'Wunschliste', 'Warteschlange', 'Einstellungen']));
    expect(screen.getByRole('tooltip', { name: 'Seitenleiste ausklappen', hidden: true })).toBeTruthy();
    // Wortmarke ausgeblendet
    expect(screen.getByText('Coda').parentElement?.className).toContain('md:hidden');
  });

  it('speichert den Zustand im Profil (nur eingeklappt) und stellt ihn nach dem Neuladen wieder her', () => {
    const { unmount } = renderSidebar();
    expect(stored()).toBeNull();
    fireEvent.click(toggle());
    expect(stored()).toMatchObject({ displayName: '', sidebarCollapsed: true });
    unmount();
    act(() => useProfileStore.getState().reload());
    renderSidebar();
    expect(aside().getAttribute('data-collapsed')).toBe('true');
    fireEvent.click(toggle());
    expect(stored()).toMatchObject({ displayName: '' }); // aufgeklappt = Standard, nichts gespeichert
    expect(aside().getAttribute('data-collapsed')).toBe('false');
  });

  it('ist per Tastatur bedienbar (ein Knopf, Fokus bleibt)', () => {
    renderSidebar();
    toggle().focus();
    fireEvent.click(toggle()); // Enter/Leertaste lösen bei einem Button den Klick aus
    expect(document.activeElement).toBe(toggle());
    expect(toggle().tagName).toBe('BUTTON');
  });

  it('die Warteschlangen-Anzeige bleibt auch eingeklappt sichtbar (kleiner Badge)', () => {
    resetStore([makeTrack('a'), makeTrack('b')]);
    useCodaStore.getState().addToQueue('a');
    useCodaStore.getState().addToQueue('b');
    renderSidebar();
    expect(screen.getByTestId('queue-badge').textContent).toBe('2');
    fireEvent.click(toggle());
    const badge = screen.getByTestId('queue-badge');
    expect(badge.textContent).toBe('2');
    // Der Badge liegt als Pille über dem Icon (absolut), auch unter md: er verbreitert die Kopfleiste nicht.
    expect(badge.className).toContain('absolute');
    expect(badge.className).not.toContain('md:static');
    // Der Name der Schaltfläche enthält die Zahl weiterhin (Hilfstechnik).
    expect(screen.getByRole('button', { name: /^Warteschlange/ }).textContent).toContain('2');
  });

  it('aufgeklappt (ab md) steht der Badge wieder inline neben der Beschriftung', () => {
    resetStore([makeTrack('a')]);
    useCodaStore.getState().addToQueue('a');
    renderSidebar();
    const badge = screen.getByTestId('queue-badge');
    expect(badge.className).toContain('md:static');
    expect(badge.className).toContain('md:ml-auto');
  });

  it('schmale Breite: Kopfleiste ohne Wortmarke unter sm und mit kompaktem Abstand, damit sie bei 360 px nicht überläuft', () => {
    renderSidebar();
    expect(aside().className).toContain('min-w-0');
    expect(aside().className).toContain('px-2');
    expect(aside().className).toContain('sm:px-4');
    const wordmark = screen.getByText('Coda').parentElement as HTMLElement;
    expect(wordmark.className).toContain('hidden');
    expect(wordmark.className).toContain('sm:flex');
    const nav = within(screen.getByRole('navigation'));
    for (const button of nav.getAllByRole('button')) {
      expect(button.className, button.getAttribute('aria-label') ?? button.textContent ?? '').toContain('px-2');
    }
  });

  it('ohne Einträge in der Warteschlange gibt es keinen Badge', () => {
    renderSidebar();
    expect(screen.queryByTestId('queue-badge')).toBeNull();
  });
});
