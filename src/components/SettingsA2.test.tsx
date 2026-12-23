import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { AddMenu } from './AddMenu';

const state = () => useCodaStore.getState();

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore([makeTrack('t1')]);
  document.body.innerHTML = '';
  window.confirm = vi.fn(() => true);
});

describe('+-Menü: „Platte hinzufügen“', () => {
  const menuNames = () => screen.getAllByRole('menuitem').map((item) => item.querySelector('span span')?.textContent);

  it('ohne eingeschaltete Plattensammlung nicht vorhanden', () => {
    render(<AddMenu onSelect={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    expect(menuNames()).not.toContain('Platte hinzufügen');
    expect(menuNames()).toHaveLength(5);
  });

  it('mit eingeschalteter Plattensammlung vorhanden (vor „Connector hinzufügen“) und meldet die Aktion', () => {
    useProfileStore.getState().setRecordsEnabled(true);
    const onSelect = vi.fn();
    render(<AddMenu onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    expect(menuNames()).toEqual([
      'Titel hinzufügen',
      'Playlist erstellen',
      'Ordner erstellen',
      'Lokale Dateien hinzufügen',
      'Platte hinzufügen',
      'Connector hinzufügen',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: /^Platte hinzufügen/ }));
    expect(onSelect).toHaveBeenCalledWith('record');
  });

  it('Ausschalten blendet den Eintrag wieder aus', () => {
    useProfileStore.getState().setRecordsEnabled(true);
    const { rerender } = render(<AddMenu onSelect={() => undefined} />);
    useProfileStore.getState().setRecordsEnabled(false);
    rerender(<AddMenu onSelect={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    expect(menuNames()).not.toContain('Platte hinzufügen');
  });

  it('Englisch: „Add record“', () => {
    useProfileStore.getState().setRecordsEnabled(true);
    useProfileStore.getState().setLocale('en');
    try {
      render(<AddMenu onSelect={() => undefined} />);
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
      expect(menuNames()).toContain('Add record');
    } finally {
      useProfileStore.getState().setLocale('de');
    }
  });

  it('in der App öffnet er das bestehende Platten-Formular, ohne die Ansicht zu wechseln; Speichern legt die Platte an', () => {
    useProfileStore.getState().setRecordsEnabled(true);
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Platte hinzufügen/ }));
    const dialog = screen.getByRole('dialog', { name: 'Platte hinzufügen' });
    // Die Kollektion bleibt die aktive Ansicht.
    expect(screen.getByRole('heading', { level: 2, name: 'Kollektion' })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Künstler'), { target: { value: 'Abba' } });
    fireEvent.change(within(dialog).getByLabelText('Album'), { target: { value: 'Arrival' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hinzufügen' }));
    expect(state().records).toHaveLength(1);
    expect(screen.queryByRole('dialog', { name: 'Platte hinzufügen' })).toBeNull();
  });
});
