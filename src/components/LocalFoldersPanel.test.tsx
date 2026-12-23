import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useProfileStore } from '../profile/useProfileStore';
import { applyScanBatch, markFilesMissing } from '../localSources/localLibrary';
import { useLocalScanStore } from '../localSources/scanService';
import { useCodaStore } from '../store/useCodaStore';
import { resetStore } from '../test/fixtures';
import {
  ROOT,
  emptySummary,
  fakeBridge,
  installBridge,
  makeSource,
  resetBridge,
  resetLocalSources,
  scanned,
  setTauri,
} from '../test/localSources';
import { LocalFoldersPanel, shortenPath } from './LocalFoldersPanel';
import { LocalPanel } from './LocalPanel';

const state = () => useCodaStore.getState();

beforeEach(() => {
  resetStore();
  resetLocalSources([]);
});

afterEach(() => resetBridge());

describe('shortenPath', () => {
  it('lässt kurze Pfade unverändert und kürzt lange in der Mitte', () => {
    expect(shortenPath('/Users/a/Musik')).toBe('/Users/a/Musik');
    const long = '/Users/joanna/Music/iTunes/iTunes Media/Music/Ein sehr langer Künstlername/Album/Lied.m4a';
    const short = shortenPath(long, 40);
    expect(Array.from(short)).toHaveLength(40);
    expect(short).toContain('…');
    expect(short.startsWith('/Users')).toBe(true);
    expect(short.endsWith('Lied.m4a')).toBe(true);
  });
});

describe('im Browser', () => {
  it('blendet die Ordner-Abschnitte aus; der Dateiimport bleibt sichtbar', () => {
    setTauri(false);
    resetLocalSources([makeSource()]);
    render(<LocalPanel />);
    expect(screen.queryByTestId('local-folders')).toBeNull();
    expect(screen.queryByText('Ordner hinzufügen')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByRole('button', { name: 'Metadaten aus Dateien lesen' })).toBeTruthy();
  });

  it('LocalFoldersPanel rendert allein nichts', () => {
    setTauri(false);
    const { container } = render(<LocalFoldersPanel />);
    expect(container.innerHTML).toBe('');
  });
});

describe('in der App', () => {
  beforeEach(() => setTauri(true));

  it('zeigt den Dateiimport weiter an und zusätzlich die Ordner-Quellen', () => {
    render(<LocalPanel />);
    expect(screen.getByTestId('local-folders')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ordner hinzufügen' })).toBeTruthy();
    expect(screen.getByText('Noch keine Ordner hinzugefügt.')).toBeTruthy();
  });

  it('listet Quellen mit Name, gekürztem Pfad, Titelzahl, fehlenden Dateien und letztem Scan', () => {
    const long = '/Users/joanna/Music/iTunes/iTunes Media/Music/Archiv alt/Noch tiefer';
    resetLocalSources([makeSource({ path: long, lastScanAt: '2026-12-01T10:30:00.000Z' })]);
    applyScanBatch('src_1', [scanned(`${long}/a.mp3`), scanned(`${long}/b.mp3`), scanned(`${long}/c.mp3`)]);
    markFilesMissing([`${long}/b.mp3`]);
    installBridge(fakeBridge());
    render(<LocalFoldersPanel />);
    const list = screen.getByRole('list', { name: 'Ordner-Quellen' });
    expect(within(list).getByText('iTunes')).toBeTruthy();
    const pathNode = within(list).getByTitle(long);
    expect(pathNode.textContent).toContain('…');
    expect(pathNode.textContent?.length).toBeLessThan(long.length);
    expect(list.textContent).toContain('3 Titel');
    expect(list.textContent).toContain('1 Datei fehlt');
    expect(list.textContent).toMatch(/Letzter Scan: .*2026/);
  });

  it('zeigt "Noch nie gescannt", solange kein Scan lief', () => {
    resetLocalSources([makeSource()]);
    render(<LocalFoldersPanel />);
    expect(screen.getByText(/Noch nie gescannt/)).toBeTruthy();
  });

  it('fügt einen Ordner über den Dialog hinzu', async () => {
    const bridge = fakeBridge();
    bridge.pickFolder.mockResolvedValue({ path: '/Volumes/Archiv/Musik', name: 'Musik' });
    installBridge(bridge);
    render(<LocalFoldersPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Ordner hinzufügen' }));
    await screen.findByText(/Ordner „Musik“ hinzugefügt/);
    expect(bridge.pickFolder).toHaveBeenCalledWith('Musikordner auswählen');
    expect(state().localSources).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Ordner „Musik“ jetzt scannen' })).toBeTruthy();
  });

  it('erklärt abgelehnte verschachtelte Ordner', async () => {
    resetLocalSources([makeSource()]);
    const bridge = fakeBridge();
    bridge.pickFolder.mockResolvedValue({ path: `${ROOT}/Rock`, name: 'Rock' });
    installBridge(bridge);
    render(<LocalFoldersPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Ordner hinzufügen' }));
    expect((await screen.findByRole('alert')).textContent).toContain('liegt bereits in der Quelle „iTunes“');
  });

  it('zeigt Fortschritt und Abbrechen-Knopf während des Scans und danach das Ergebnis', async () => {
    resetLocalSources([makeSource()]);
    const bridge = fakeBridge();
    let release: () => void = () => undefined;
    bridge.scan.mockImplementation(
      ({ onEvent }) =>
        new Promise((resolve) => {
          onEvent({ type: 'progress', scanned: 120, found: 20, unchanged: 100, ignored: 7, errors: 1 });
          release = () => resolve(emptySummary({ scanned: 120, found: 20, unchanged: 100, ignored: 7, errors: 1, missing: [] }));
        }),
    );
    installBridge(bridge);
    render(<LocalFoldersPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Ordner „iTunes“ jetzt scannen' }));
    const status = await screen.findByText(/Scan „iTunes“: 120 geprüft · 20 neu oder geändert · 100 unverändert · 7 andere Dateien ignoriert · 1 Fehler/);
    expect(status).toBeTruthy();
    // Während des Scans sind die übrigen Aktionen gesperrt.
    expect((screen.getByRole('button', { name: 'Ordner hinzufügen' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Ordner „iTunes“ jetzt scannen' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Scan abbrechen' }));
    await waitFor(() => expect(bridge.cancelScan).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Breche ab …' })).toBeTruthy();

    await act(async () => {
      release();
    });
    await screen.findByText(/„iTunes“ gescannt: 20 neu oder geändert, 0 fehlen/);
    expect(useLocalScanStore.getState().running).toBeNull();
  });

  it('meldet einen nicht erreichbaren Ordner verständlich', async () => {
    resetLocalSources([makeSource()]);
    installBridge(fakeBridge({ scanError: 'root_unavailable' }));
    render(<LocalFoldersPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Ordner „iTunes“ jetzt scannen' }));
    expect((await screen.findByRole('alert')).textContent).toContain('nicht erreichbar');
  });

  it('entfernt eine Quelle erst nach Bestätigung und nennt die Zahl der Titel', async () => {
    resetLocalSources([makeSource()]);
    applyScanBatch('src_1', [scanned(`${ROOT}/a.mp3`), scanned(`${ROOT}/b.mp3`)]);
    const bridge = fakeBridge();
    installBridge(bridge);
    render(<LocalFoldersPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Ordner „iTunes“ entfernen' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('Quelle „iTunes“ entfernen?');
    expect(dialog.textContent).toContain('2 Titel verschwinden aus deiner Kollektion');
    expect(dialog.textContent).toContain('Deine Dateien im Ordner bleiben unangetastet');
    expect(state().tracks).toHaveLength(2); // noch nichts passiert

    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(state().localSources).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Ordner „iTunes“ entfernen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quelle entfernen' }));
    await screen.findByText('Quelle „iTunes“ entfernt: 2 Titel aus der Kollektion genommen.');
    expect(state().tracks).toHaveLength(0);
    expect(state().localSources).toHaveLength(0);
    expect(bridge.forgetRoot).toHaveBeenCalledWith(ROOT);
  });

  it('Schalter "Beim Start auf Änderungen prüfen": Standard an, erklärt, wirkt aufs Profil', () => {
    render(<LocalFoldersPanel />);
    const toggle = screen.getByRole('switch', { name: 'Beim Start auf Änderungen prüfen' }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    expect(screen.getByText(/Es gibt keinen Vollscan|es gibt keinen Vollscan/)).toBeTruthy();
    fireEvent.click(toggle);
    expect(useProfileStore.getState().scanOnStart).toBe(false);
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    expect(useProfileStore.getState().scanOnStart).toBe(true);
  });
});
