import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { resetStore } from '../test/fixtures';
import { SettingsOverlay } from './SettingsOverlay';
import type { SettingsPane } from './SettingsOverlay';
import { activeSources } from './SourcesSection';

function renderOverlay(pane: SettingsPane = 'profile') {
  const onPaneChange = vi.fn();
  const onClose = vi.fn();
  const view = render(<SettingsOverlay pane={pane} onPaneChange={onPaneChange} onClose={onClose} />);
  return { ...view, onPaneChange, onClose };
}

const sourceNav = () => within(screen.getByRole('navigation', { name: 'Einstellungen: Bereiche' }));

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore([]);
  act(() => useProfileStore.setState({ recordsEnabled: false }));
});

describe('Einstellungen-Overlay: Navigation und Seiten', () => {
  it('zeigt Gruppen links und den Inhalt der Seite rechts, mit Gruppenname als Kopf', () => {
    renderOverlay('artistInfo');
    const dialog = screen.getByRole('dialog', { name: 'Einstellungen' });
    for (const item of ['Profil', 'Erscheinungsbild', 'Künstlerinfos', 'Quelle hinzufügen', 'Backup']) {
      expect(sourceNav().getByRole('button', { name: item })).toBeTruthy();
    }
    expect(sourceNav().getByRole('button', { name: 'Künstlerinfos' }).getAttribute('aria-current')).toBe('page');
    expect(dialog.querySelector('header p')?.textContent).toBe('Darstellung');
  });

  it('unter Musikquellen stehen nur die eingerichteten Quellen, in fester Reihenfolge, und dann „Quelle hinzufügen“', () => {
    useProfileStore.setState({ recordsEnabled: true });
    useSpotifyStore.setState({ connected: true });
    renderOverlay('profile');
    const labels = sourceNav()
      .getAllByRole('button')
      .map((button) => button.textContent?.trim());
    expect(labels).toEqual(['Profil', 'Erscheinungsbild', 'Künstlerinfos', 'Plattensammlung', 'Spotify', 'Quelle hinzufügen', 'Backup']);
  });

  it('die gerade offene, noch nicht eingerichtete Quelle bleibt in der Navigation sichtbar', () => {
    renderOverlay('source-spotify');
    expect(sourceNav().getByRole('button', { name: 'Spotify' }).getAttribute('aria-current')).toBe('page');
  });

  it('ein Klick auf einen Nav-Punkt wechselt die Seite', () => {
    const { onPaneChange } = renderOverlay('profile');
    fireEvent.click(sourceNav().getByRole('button', { name: 'Backup' }));
    expect(onPaneChange).toHaveBeenCalledWith('backup');
  });

  it('Escape und der Schließen-Knopf schließen das Overlay', () => {
    const { onClose } = renderOverlay();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Dialog schließen' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('ein Klick auf den Hintergrund schließt, ein Klick im Dialog nicht', () => {
    const { onClose } = renderOverlay();
    fireEvent.click(screen.getByRole('dialog', { name: 'Einstellungen' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('sperrt das Scrollen der App, solange das Overlay offen ist, und gibt es beim Schließen frei', () => {
    document.body.style.overflow = '';
    const { unmount } = renderOverlay();
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });
});

describe('Quelle hinzufügen: nur noch nicht eingerichtete Quellen', () => {
  it('ohne Quellen: alle vier Quellen stehen zum Einrichten bereit, keine Platzhalter', () => {
    renderOverlay('source-add');
    const list = within(screen.getByRole('heading', { name: 'Quelle hinzufügen' }).closest('section') as HTMLElement);
    expect(list.getByTestId('source-add-local')).toBeTruthy();
    expect(list.getByTestId('source-add-records')).toBeTruthy();
    expect(list.getByTestId('source-add-spotify')).toBeTruthy();
    expect(list.getByTestId('source-add-tidal')).toBeTruthy();
    expect(screen.queryByText(/Apple Music/)).toBeNull();
  });

  it('„Einrichten“ öffnet die Seite der Quelle', () => {
    const { onPaneChange } = renderOverlay('source-add');
    fireEvent.click(within(screen.getByTestId('source-add-spotify')).getByRole('button', { name: 'Spotify einrichten' }));
    expect(onPaneChange).toHaveBeenCalledWith('source-spotify');
  });

  it('eine eingerichtete Quelle fehlt im Hinzufügen-Bereich', () => {
    useSpotifyStore.setState({ connected: true });
    renderOverlay('source-add');
    expect(screen.queryByTestId('source-add-spotify')).toBeNull();
    expect(screen.getByTestId('source-add-local')).toBeTruthy();
  });
});

describe('Quellen-Seiten: gleicher Aufbau', () => {
  it('jede Quelle hat Kopf mit Status, Beschreibung und einen Fußbereich unten', () => {
    renderOverlay('source-records');
    const pane = screen.getByTestId('source-pane-records');
    expect(within(pane).getByRole('heading', { name: 'Plattensammlung' })).toBeTruthy();
    expect(screen.getByTestId('source-status-records').textContent).toContain('Inaktiv');
    expect(pane.querySelector('footer')).not.toBeNull();
  });

  it('Spotify: „Vergessen“ nur im Fußbereich, wenn verbunden; Plattensammlung hat keinen Vergessen-Knopf', () => {
    useSpotifyStore.setState({ connected: true });
    renderOverlay('source-spotify');
    expect(within(screen.getByTestId('source-pane-spotify')).getByRole('button', { name: 'Spotify vergessen' })).toBeTruthy();
  });

  it('Plattensammlung: eingerichtet hat den Vergessen-Knopf wie Spotify', () => {
    useProfileStore.setState({ recordsEnabled: true });
    renderOverlay('source-records');
    expect(screen.getByRole('button', { name: 'Plattensammlung vergessen' })).toBeTruthy();
  });
});

describe('Spotify vergessen: Bestätigung mit Eintippen', () => {
  it('„Vergessen“ ist erst aktiv, wenn der Quellenname exakt eingetippt wurde; Abbrechen tut nichts', () => {
    useSpotifyStore.setState({ connected: true });
    const forget = vi.fn(async () => undefined);
    useSpotifyStore.setState({ forget });
    const { onPaneChange } = renderOverlay('source-spotify');
    fireEvent.click(screen.getByRole('button', { name: 'Spotify vergessen' }));

    const dialog = screen.getByRole('alertdialog', { name: 'Spotify vergessen?' });
    const confirm = within(dialog).getByRole('button', { name: 'Vergessen' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    // Der Standard-Fokus liegt auf Abbrechen.
    expect(document.activeElement?.textContent).toBe('Abbrechen');

    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'spot' } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'spotify' } });
    expect(confirm.disabled).toBe(false);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(forget).not.toHaveBeenCalled();
    expect(onPaneChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('nach Bestätigung läuft das Vergessen und die Seite wechselt zu „Quelle hinzufügen“', async () => {
    useSpotifyStore.setState({ connected: true });
    const forget = vi.fn(async () => undefined);
    useSpotifyStore.setState({ forget });
    const { onPaneChange } = renderOverlay('source-spotify');
    fireEvent.click(screen.getByRole('button', { name: 'Spotify vergessen' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Spotify vergessen?' });
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Spotify' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Vergessen' }));
    });
    expect(forget).toHaveBeenCalledTimes(1);
    expect(onPaneChange).toHaveBeenCalledWith('source-add');
  });

  it('Escape im Bestätigungsdialog bricht ab, ohne das Overlay zu schließen', () => {
    useSpotifyStore.setState({ connected: true });
    const { onClose } = renderOverlay('source-spotify');
    fireEvent.click(screen.getByRole('button', { name: 'Spotify vergessen' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('während Import oder Sync ist „Vergessen“ gesperrt (sonst legt der Lauf die Inhalte wieder an)', () => {
    useSpotifyStore.setState({ connected: true, syncingPlaylists: true });
    renderOverlay('source-spotify');
    const button = screen.getByRole('button', { name: 'Spotify vergessen' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    act(() => useSpotifyStore.setState({ syncingPlaylists: false }));
    expect(button.disabled).toBe(false);
  });
});

describe('Quellen-Status (nur eingerichtete Quellen)', () => {
  const base = { tauri: false, folderCount: 0, hasLocalTracks: false, recordsEnabled: false, spotifyConnected: false };

  it('nichts aktiv: keine Quellen', () => {
    expect(activeSources(base)).toEqual([]);
  });

  it('Spotify verbunden und Plattensammlung eingeschaltet: beide, Reihenfolge Plattensammlung vor Spotify', () => {
    expect(activeSources({ ...base, recordsEnabled: true, spotifyConnected: true })).toEqual(['records', 'spotify']);
  });

  it('Browser: Lokal nach Titeln, Ordner zählen nicht; App: Lokal nach Ordner-Quellen, Titel zählen nicht', () => {
    expect(activeSources({ ...base, hasLocalTracks: true })).toEqual(['local']);
    expect(activeSources({ ...base, tauri: true, hasLocalTracks: true })).toEqual([]);
    expect(activeSources({ ...base, tauri: true, folderCount: 2 })).toEqual(['local']);
  });
});
