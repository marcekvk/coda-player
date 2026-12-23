import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useProfileStore } from '../profile/useProfileStore';
import { AddMenu } from './AddMenu';
import type { AddAction } from './AddMenu';

const trigger = () => screen.getByRole('button', { name: 'Hinzufügen' });
const open = () => fireEvent.click(trigger());
const items = () => screen.getAllByRole('menuitem');

describe('+-Menü', () => {
  it('ist ein Plus-Knopf mit Tooltip „Hinzufügen“ und Menü-Attributen', () => {
    render(<AddMenu onSelect={() => undefined} />);
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('tooltip', { hidden: true }).textContent).toBe('Hinzufügen');
    expect(screen.queryByRole('menu')).toBeNull();
    open();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(trigger().getAttribute('aria-controls')).toBe(screen.getByRole('menu').id);
  });

  it('enthält alle fünf Wege, jeweils mit Icon, Titel und Beschreibung', () => {
    render(<AddMenu onSelect={() => undefined} />);
    open();
    const entries = items().map((item) => ({
      text: item.textContent,
      icon: item.querySelector('svg') !== null,
    }));
    expect(entries).toEqual([
      { text: 'Titel hinzufügenEinen Titel per Suche oder von Hand anlegen', icon: true },
      { text: 'Playlist erstellenEine neue Playlist anlegen', icon: true },
      { text: 'Ordner erstellenPlaylists in einem Ordner bündeln', icon: true },
      { text: 'Lokale Dateien hinzufügenAudiodateien von diesem Gerät importieren', icon: true },
      { text: 'Connector hinzufügenSpotify verbinden · Apple Music folgt', icon: true },
    ]);
  });

  it.each([
    ['Titel hinzufügen', 'track'],
    ['Playlist erstellen', 'playlist'],
    ['Ordner erstellen', 'folder'],
    ['Lokale Dateien hinzufügen', 'local'],
    ['Connector hinzufügen', 'connector'],
  ] as [string, AddAction][])('„%s“ meldet die Aktion %s, schließt das Menü und gibt dem Knopf den Fokus zurück', (name, action) => {
    const onSelect = vi.fn();
    render(<AddMenu onSelect={onSelect} />);
    open();
    fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(`^${name}`) }));
    expect(onSelect).toHaveBeenCalledWith(action);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('Englisch', () => {
    useProfileStore.getState().setLocale('en');
    render(<AddMenu onSelect={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Add' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(items().map((item) => item.querySelector('span span')?.textContent)).toEqual([
      'Add track',
      'Create playlist',
      'Create folder',
      'Add local files',
      'Add connector',
    ]);
    expect(within(screen.getByRole('menu')).getByText('Connect Spotify · Apple Music coming soon')).toBeTruthy();
  });

  describe('Tastatur', () => {
    it('Pfeil nach unten am Knopf öffnet das Menü und fokussiert den ersten Eintrag', () => {
      render(<AddMenu onSelect={() => undefined} />);
      trigger().focus();
      fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
      expect(screen.getByRole('menu')).toBeTruthy();
      expect(document.activeElement).toBe(items()[0]);
    });

    it('Pfeile laufen zyklisch, Pos1/Ende springen, Enter wählt', () => {
      const onSelect = vi.fn();
      render(<AddMenu onSelect={onSelect} />);
      open();
      const menu = screen.getByRole('menu');
      fireEvent.keyDown(menu, { key: 'ArrowDown' });
      expect(document.activeElement).toBe(items()[1]);
      fireEvent.keyDown(menu, { key: 'ArrowUp' });
      fireEvent.keyDown(menu, { key: 'ArrowUp' });
      expect(document.activeElement).toBe(items()[4]); // von oben zyklisch nach unten
      fireEvent.keyDown(menu, { key: 'ArrowDown' });
      expect(document.activeElement).toBe(items()[0]);
      fireEvent.keyDown(menu, { key: 'End' });
      expect(document.activeElement).toBe(items()[4]);
      fireEvent.keyDown(menu, { key: 'Home' });
      expect(document.activeElement).toBe(items()[0]);
      // Enter löst auf einem fokussierten Knopf den Klick aus (Browserstandard); hier direkt als Klick.
      fireEvent.click(document.activeElement as HTMLElement);
      expect(onSelect).toHaveBeenCalledWith('track');
    });

    it('Escape schließt das Menü und gibt dem Knopf den Fokus zurück', () => {
      render(<AddMenu onSelect={() => undefined} />);
      open();
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(trigger());
      expect(trigger().getAttribute('aria-expanded')).toBe('false');
    });

    it('Klick außerhalb schließt das Menü; Klick auf den Knopf schaltet um', () => {
      render(
        <>
          <AddMenu onSelect={() => undefined} />
          <p>Außerhalb</p>
        </>,
      );
      open();
      fireEvent.mouseDown(screen.getByText('Außerhalb'));
      expect(screen.queryByRole('menu')).toBeNull();
      open();
      expect(screen.getByRole('menu')).toBeTruthy();
      open();
      expect(screen.queryByRole('menu')).toBeNull();
    });
  });
});
