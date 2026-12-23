import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';
import { DEFAULT_START_VIEW, PROFILE_STORAGE_KEY } from './profile/profile';
import { useProfileStore } from './profile/useProfileStore';

describe('Startansicht', () => {
  it('ohne Wahl startet die App auf Home', () => {
    expect(DEFAULT_START_VIEW).toBe('discover');
    localStorage.removeItem(PROFILE_STORAGE_KEY);
    useProfileStore.getState().reload();
    useProfileStore.setState({ startView: DEFAULT_START_VIEW });
    render(<App />);
    expect(screen.getByRole('heading', { level: 2, name: 'Home' })).toBeTruthy();
    expect(within(screen.getByRole('navigation', { name: 'Hauptnavigation' })).getByRole('button', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
  });

  it('die gewählte Startansicht wird gespeichert und beim nächsten Start verwendet', () => {
    useProfileStore.getState().setStartView('playlists');
    expect(JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? '{}')).toEqual({ displayName: '', startView: 'playlists' });
    useProfileStore.getState().reload();
    expect(useProfileStore.getState().startView).toBe('playlists');
  });

  it('im Profil lässt sich die Startansicht wählen', () => {
    useProfileStore.setState({ startView: DEFAULT_START_VIEW });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Einstellungen' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Künstler' }));
    expect(useProfileStore.getState().startView).toBe('artists');
    expect(dialog.getByRole('button', { name: 'Künstler', pressed: true })).toBeTruthy();
  });
});
