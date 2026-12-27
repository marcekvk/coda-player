import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveLocale } from '../i18n';
import { makeTrack, resetStore } from '../test/fixtures';
import { waitForHydration } from '../test/persist';
import { useCodaStore } from '../store/useCodaStore';
import { buildBackup, serializeBackup } from '../store/backup';
import { DataBackupSection } from './DataBackupSection';

const downloads: { fileName: string; text: string }[] = [];
vi.mock('../utils/download', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/download')>()),
  downloadTextFile: (fileName: string, text: string) => void downloads.push({ fileName, text }),
}));

const state = () => useCodaStore.getState();
/** Der Abschnitt ist standardmäßig zugeklappt: für Tests am Inhalt aufklappen. */
const renderBackup = () => {
  const view = render(<DataBackupSection />);
  fireEvent.click(screen.getByRole('button', { expanded: false }));
  return view;
};
const fileInput = () => screen.getByLabelText('Backup-Datei auswählen') as HTMLInputElement;
const chooseFile = (content: string) =>
  fireEvent.change(fileInput(), { target: { files: [new File([content], 'backup.json', { type: 'application/json' })] } });

beforeEach(async () => {
  downloads.length = 0;
  await waitForHydration();
  resetStore([makeTrack('a'), makeTrack('b')]);
});

describe('Abschnitt „Backup“ (aufklappbar)', () => {
  it('ist zugeklappt: Titel und Kurzstatus sichtbar, Knöpfe und Beschreibung verborgen', () => {
    render(<DataBackupSection />);
    const header = screen.getByRole('button', { name: 'Backup' });
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('heading', { name: 'Backup' })).toBeTruthy();
    expect(screen.getByTestId('backup-summary').textContent).toBe('Als JSON-Datei erstellen und wiederherstellen');
    expect(screen.queryByRole('button', { name: 'Backup erstellen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Backup wiederherstellen' })).toBeNull();
    expect(document.getElementById(header.getAttribute('aria-controls') ?? '')?.hidden).toBe(true);
  });

  it('der Knopf klappt auf: Beschreibung und Bedienelemente sind da, aria-expanded folgt', () => {
    render(<DataBackupSection />);
    const header = screen.getByRole('button', { name: 'Backup' });
    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Ein Backup enthält Kollektion, Playlists, Ordner und Warteschlange/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Backup erstellen' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Backup wiederherstellen' })).toBeTruthy();
    fireEvent.click(header);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Backup erstellen' })).toBeNull();
  });

  it('heißt nicht mehr „Daten sichern“: keine alten Bezeichnungen in Titel und Knöpfen', () => {
    renderBackup();
    expect(screen.queryByText(/Daten sichern|Daten exportieren|Daten importieren|Sicherungsdatei/)).toBeNull();
  });
});

describe('Backup erstellen', () => {
  it('lädt den Gesamtstand als JSON-Datei herunter und bestätigt es', async () => {
    state().createPlaylist('Mix');
    renderBackup();
    fireEvent.click(screen.getByRole('button', { name: 'Backup erstellen' }));
    expect(downloads).toHaveLength(1);
    expect(downloads[0].fileName).toMatch(/^coda-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const file = JSON.parse(downloads[0].text);
    expect(file.state.tracks).toHaveLength(2);
    expect(file.state.playlists).toHaveLength(1);
    expect((await screen.findByRole('status')).textContent).toContain('Backup erstellt als coda-backup-');
    expect(screen.getByRole('status').textContent).toContain('2 Titel, 1 Playlist');
  });

  it('speichert alle Playlists als CSV; ohne Playlists gesperrt', async () => {
    const { unmount } = renderBackup();
    expect((screen.getByRole('button', { name: 'Alle Playlists als CSV' }) as HTMLButtonElement).disabled).toBe(true);
    unmount();
    state().addTrackToPlaylist(state().createPlaylist('Mix'), 'a');
    renderBackup();
    fireEvent.click(screen.getByRole('button', { name: 'Alle Playlists als CSV' }));
    expect((await screen.findByRole('status')).textContent).toContain('CSV-Datei gespeichert');
    expect(downloads[0].fileName).toBe('coda-playlists.csv');
    expect(downloads[0].text).toContain('Mix;Coda;1;');
  });
});

describe('Backup wiederherstellen', () => {
  const backupOf = (ids: string[]) => {
    const tracks = ids.map((id) => makeTrack(id));
    return serializeBackup(buildBackup({ ...useCodaStore.getInitialState(), tracks } as never));
  };

  it('ersetzt den Stand erst nach Bestätigung', async () => {
    renderBackup();
    chooseFile(backupOf(['x', 'y', 'z']));
    const confirm = await screen.findByRole('group', { name: 'Aktuellen Stand ersetzen?' });
    expect(confirm.textContent).toContain('3 Titel');
    expect(confirm.textContent).toContain('2 Titel'); // aktueller Stand
    expect(state().tracks.map((t) => t.id)).toEqual(['a', 'b']); // noch unverändert

    fireEvent.click(screen.getByRole('button', { name: 'Stand ersetzen' }));
    expect(state().tracks.map((t) => t.id)).toEqual(['x', 'y', 'z']);
    expect(screen.queryByRole('group', { name: 'Aktuellen Stand ersetzen?' })).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Stand wiederhergestellt');
  });

  it('Abbrechen lässt den Stand unverändert', async () => {
    renderBackup();
    chooseFile(backupOf(['x']));
    await screen.findByRole('group', { name: 'Aktuellen Stand ersetzen?' });
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('group')).toBeNull();
    expect(state().tracks.map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('eine ungültige Datei zeigt eine verständliche Meldung und ändert nichts', async () => {
    renderBackup();
    chooseFile('{kaputt');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Die Datei ist keine gültige JSON-Datei.'));
    expect(screen.queryByRole('group')).toBeNull();
    expect(state().tracks.map((t) => t.id)).toEqual(['a', 'b']);

    chooseFile(JSON.stringify({ hallo: 'welt' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Die Datei ist kein Coda-Backup.'));
  });
});

describe('Englisch', () => {
  it('zeigt die Texte auf Englisch', async () => {
    setActiveLocale('en');
    try {
      renderBackup();
      expect(screen.getByRole('button', { name: 'Backup' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Create backup' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Restore backup' })).toBeTruthy();
      fireEvent.change(screen.getByLabelText('Choose backup file'), {
        target: { files: [new File(['{bad'], 'b.json')] },
      });
      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('The file is not valid JSON.'));
    } finally {
      setActiveLocale('de');
    }
  });
});
