import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../App';
import { PROFILE_STORAGE_KEY } from '../profile/profile';
import { useProfileStore } from '../profile/useProfileStore';
import { resetStore } from '../test/fixtures';
import { ThemeToggle } from './ThemeToggle';
import { useApplyTheme } from '../theme/useTheme';

function Harness() {
  useApplyTheme();
  return <ThemeToggle />;
}

const toggle = (name: string) => screen.getByRole('button', { name });
const stored = () => JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? 'null') as { theme?: string } | null;
const icon = () => document.querySelector('button[aria-label^="Erscheinungsbild"] svg, button[aria-label^="Appearance"] svg');

afterEach(() => document.documentElement.removeAttribute('data-theme'));

describe('ThemeToggle', () => {
  it('ist EIN Icon-Knopf ohne aria-pressed und ohne Gruppe; Standard ist Dunkel (Mond)', () => {
    render(<Harness />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('group')).toBeNull();
    const button = toggle('Erscheinungsbild: Dunkel');
    expect(button.hasAttribute('aria-pressed')).toBe(false);
    expect(button.textContent).toBe('');
    expect(icon()?.classList.contains('lucide-moon')).toBe(true);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(stored()?.theme).toBeUndefined();
  });

  it('Klick schaltet Dunkel → Hell → System → Dunkel, wechselt das Symbol und speichert im Profil', () => {
    render(<Harness />);
    fireEvent.click(toggle('Erscheinungsbild: Dunkel'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(icon()?.classList.contains('lucide-sun')).toBe(true);
    expect(stored()?.theme).toBe('light');

    fireEvent.click(toggle('Erscheinungsbild: Hell'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('system');
    expect(icon()?.classList.contains('lucide-monitor')).toBe(true);
    expect(stored()?.theme).toBe('system');

    fireEvent.click(toggle('Erscheinungsbild: Systemfarben'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(icon()?.classList.contains('lucide-moon')).toBe(true);
    expect(stored()?.theme).toBe('dark');
  });

  it('der Tooltip nennt den aktuellen Zustand und „Klicken zum Wechseln“', () => {
    render(<Harness />);
    const button = toggle('Erscheinungsbild: Dunkel');
    fireEvent.focus(button);
    expect(screen.getByRole('tooltip', { hidden: true }).textContent).toBe('Dunkel · Klicken zum Wechseln');
  });

  it('übernimmt eine gespeicherte Wahl nach dem Neuladen', () => {
    localStorage.setItem(PROFILE_STORAGE_KEY, '{"displayName":"","theme":"light"}');
    useProfileStore.getState().reload();
    render(<Harness />);
    expect(toggle('Erscheinungsbild: Hell')).toBeTruthy();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('ist englisch beschriftet, wenn die Sprache Englisch ist', () => {
    useProfileStore.getState().setLocale('en');
    render(<Harness />);
    const button = toggle('Appearance: Dark');
    fireEvent.focus(button);
    expect(screen.getByRole('tooltip', { hidden: true }).textContent).toBe('Dark · Click to switch');
    fireEvent.click(button);
    expect(toggle('Appearance: Light')).toBeTruthy();
  });

  it('steht in der Kopfzeile direkt vor dem +-Menü „Hinzufügen“ (ohne „Lokale Dateien“-Knopf)', () => {
    resetStore();
    render(<App />);
    const group = screen.getByRole('button', { name: 'Erscheinungsbild: Dunkel' });
    const add = screen.getByRole('button', { name: 'Hinzufügen' });
    expect(screen.queryByRole('button', { name: 'Lokale Dateien' })).toBeNull();
    expect(group.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group.parentElement?.parentElement).toBe(add.parentElement?.parentElement?.parentElement);
  });
});
