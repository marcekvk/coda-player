import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProfileStore } from '../profile/useProfileStore';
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
import { applyScanBatch, markFilesMissing } from './localLibrary';
import {
  STARTUP_CHECK_DELAY_MS,
  addFolderSource,
  cancelLocalScan,
  removeFolderSource,
  runStartupCheck,
  scanLocalSource,
  useLocalScanStore,
} from './scanService';
import { LocalBridgeError } from './tauriLocal';
import type { ScanEvent } from './tauriLocal';

const state = () => useCodaStore.getState();
const progress = (scannedCount: number, found = 0): ScanEvent => ({
  type: 'progress',
  scanned: scannedCount,
  found,
  unchanged: scannedCount - found,
  ignored: 2,
  errors: 0,
});

beforeEach(() => {
  resetStore();
  resetLocalSources([makeSource()]);
  setTauri(true);
});

afterEach(() => resetBridge());

describe('scanLocalSource', () => {
  it('schreibt die Batches in den Store und merkt Zeitpunkt und Ergebnis', async () => {
    const bridge = fakeBridge({
      events: [
        { type: 'batch', tracks: [scanned(`${ROOT}/a.mp3`, { title: 'A' }), scanned(`${ROOT}/b.mp3`, { title: 'B' })] },
        progress(2, 2),
        { type: 'batch', tracks: [scanned(`${ROOT}/c.mp3`, { title: 'C' })] },
      ],
      summary: emptySummary({ scanned: 3, found: 3, ignored: 4 }),
    });
    installBridge(bridge);

    const outcome = await scanLocalSource('src_1');
    expect(outcome).toMatchObject({ added: 3, updated: 0, error: null, cancelled: false });
    expect(outcome?.counts).toEqual({ scanned: 3, found: 3, unchanged: 0, ignored: 4, errors: 0 });
    expect(state().tracks.map((t) => t.title)).toEqual(['A', 'B', 'C']);
    expect(state().localSources[0].lastScanAt).not.toBeNull();
    expect(useLocalScanStore.getState().running).toBeNull();
    expect(useLocalScanStore.getState().outcomes.src_1).toBe(outcome);
  });

  it('übergibt Quelle, bekannte Dateien und Scan-ID an Rust', async () => {
    applyScanBatch('src_1', [scanned(`${ROOT}/a.mp3`, { size: 11, mtimeMs: 22 })]);
    markFilesMissing([`${ROOT}/a.mp3`]);
    const bridge = fakeBridge();
    installBridge(bridge);
    await scanLocalSource('src_1', { force: true });
    expect(bridge.scan).toHaveBeenCalledTimes(1);
    const args = bridge.scan.mock.calls[0][0];
    expect(args.root).toBe(ROOT);
    expect(args.force).toBe(true);
    expect(args.scanId).toMatch(/^scan_/);
    expect(args.known).toEqual([{ path: `${ROOT}/a.mp3`, size: 11, mtimeMs: 22, missing: true }]);
  });

  it('zeigt während des Scans den Fortschritt', async () => {
    let seen: unknown = null;
    const bridge = fakeBridge();
    bridge.scan.mockImplementation(async ({ onEvent }) => {
      onEvent(progress(40, 5));
      seen = useLocalScanStore.getState().running;
      return emptySummary();
    });
    installBridge(bridge);
    await scanLocalSource('src_1');
    expect(seen).toMatchObject({
      sourceId: 'src_1',
      kind: 'manual',
      cancelling: false,
      counts: { scanned: 40, found: 5, unchanged: 35, ignored: 2 },
    });
  });

  it('markiert fehlende Dateien und hebt die Markierung wiederkehrender Dateien auf', async () => {
    applyScanBatch('src_1', [scanned(`${ROOT}/a.mp3`), scanned(`${ROOT}/b.mp3`), scanned(`${ROOT}/c.mp3`)]);
    markFilesMissing([`${ROOT}/c.mp3`]);
    installBridge(
      fakeBridge({ summary: emptySummary({ missing: [`${ROOT}/a.mp3`], restored: [`${ROOT}/c.mp3`], unchanged: 2 }) }),
    );
    const outcome = await scanLocalSource('src_1');
    expect(outcome).toMatchObject({ missing: 1, restored: 1 });
    const byPath = Object.fromEntries(state().tracks.map((t) => [t.localPath, t.missing === true]));
    expect(byPath).toEqual({ [`${ROOT}/a.mp3`]: true, [`${ROOT}/b.mp3`]: false, [`${ROOT}/c.mp3`]: false });
    // Nichts wurde gelöscht.
    expect(state().tracks).toHaveLength(3);
  });

  it('ein abgebrochener Scan setzt keinen Scan-Zeitpunkt', async () => {
    installBridge(
      fakeBridge({
        events: [{ type: 'batch', tracks: [scanned(`${ROOT}/a.mp3`)] }],
        summary: emptySummary({ cancelled: true, scanned: 1, found: 1 }),
      }),
    );
    const outcome = await scanLocalSource('src_1');
    expect(outcome?.cancelled).toBe(true);
    expect(state().tracks).toHaveLength(1); // bis dahin gelesene Titel bleiben
    expect(state().localSources[0].lastScanAt).toBeNull();
  });

  it('Abbruch: meldet den Wunsch an Rust und merkt ihn in der Anzeige', async () => {
    const bridge = fakeBridge();
    let release: () => void = () => undefined;
    bridge.scan.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(emptySummary({ cancelled: true }));
        }),
    );
    installBridge(bridge);
    const pending = scanLocalSource('src_1');
    const scanId = useLocalScanStore.getState().running?.scanId;
    await cancelLocalScan();
    expect(bridge.cancelScan).toHaveBeenCalledWith(scanId);
    expect(useLocalScanStore.getState().running?.cancelling).toBe(true);
    await cancelLocalScan(); // zweiter Klick: kein zweiter Aufruf
    expect(bridge.cancelScan).toHaveBeenCalledTimes(1);
    release();
    await pending;
    expect(useLocalScanStore.getState().running).toBeNull();
  });

  it('meldet einen nicht erreichbaren Ordner als Fehler und markiert nichts als fehlend', async () => {
    applyScanBatch('src_1', [scanned(`${ROOT}/a.mp3`)]);
    installBridge(fakeBridge({ scanError: 'root_unavailable' }));
    const outcome = await scanLocalSource('src_1');
    expect(outcome?.error).toBe('root_unavailable');
    expect(state().tracks[0].missing).toBeUndefined();
    expect(state().localSources[0].lastScanAt).toBeNull();
    expect(useLocalScanStore.getState().running).toBeNull();
  });

  it.each([
    ['not_authorized', 'not_authorized'],
    ['scan_busy', 'scan_busy'],
    ['etwas_anderes', 'unknown'],
  ])('übersetzt den Rust-Fehler %s', async (code, expected) => {
    const bridge = fakeBridge();
    bridge.scan.mockRejectedValue(new LocalBridgeError(code));
    installBridge(bridge);
    expect((await scanLocalSource('src_1'))?.error).toBe(expected);
  });

  it('lässt höchstens einen Scan gleichzeitig zu und ignoriert unbekannte Quellen', async () => {
    resetLocalSources([makeSource(), makeSource({ id: 'src_2', path: '/Volumes/X', name: 'X' })]);
    const bridge = fakeBridge();
    let release: () => void = () => undefined;
    bridge.scan.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(emptySummary());
        }),
    );
    installBridge(bridge);
    const first = scanLocalSource('src_1');
    expect(await scanLocalSource('src_2')).toBeNull();
    expect(await scanLocalSource('unbekannt')).toBeNull();
    expect(bridge.scan).toHaveBeenCalledTimes(1);
    release();
    await first;
  });
});

describe('addFolderSource', () => {
  beforeEach(() => resetLocalSources([]));

  it('legt die Quelle an, ohne zu scannen', async () => {
    const bridge = fakeBridge();
    bridge.pickFolder.mockResolvedValue({ path: '/Volumes/Archiv/Musik', name: 'Musik' });
    installBridge(bridge);
    const result = await addFolderSource('Titel');
    expect(result).toMatchObject({ status: 'added', name: 'Musik' });
    expect(bridge.pickFolder).toHaveBeenCalledWith('Titel');
    expect(bridge.scan).not.toHaveBeenCalled();
    expect(state().localSources).toHaveLength(1);
  });

  it('bei abgebrochenem Dialog passiert nichts', async () => {
    installBridge(fakeBridge());
    expect(await addFolderSource('t')).toEqual({ status: 'cancelled' });
    expect(state().localSources).toHaveLength(0);
  });

  it('meldet Dialogfehler', async () => {
    const bridge = fakeBridge();
    bridge.pickFolder.mockRejectedValue(new LocalBridgeError('root_unavailable'));
    installBridge(bridge);
    expect(await addFolderSource('t')).toEqual({ status: 'error' });
  });

  it('erneute Auswahl desselben Ordners erneuert nur die Freigabe', async () => {
    resetLocalSources([makeSource()]);
    const bridge = fakeBridge();
    bridge.pickFolder.mockResolvedValue({ path: ROOT, name: 'iTunes' });
    installBridge(bridge);
    expect(await addFolderSource('t')).toMatchObject({ status: 'exists', sourceId: 'src_1' });
    expect(state().localSources).toHaveLength(1);
    expect(bridge.forgetRoot).not.toHaveBeenCalled();
  });

  it('verschachtelte Ordner werden abgelehnt und ihre Freigabe zurückgenommen', async () => {
    resetLocalSources([makeSource()]);
    const bridge = fakeBridge();
    bridge.pickFolder.mockResolvedValue({ path: `${ROOT}/Rock`, name: 'Rock' });
    installBridge(bridge);
    expect(await addFolderSource('t')).toEqual({ status: 'inside', otherName: 'iTunes' });
    expect(bridge.forgetRoot).toHaveBeenCalledWith(`${ROOT}/Rock`);
    expect(state().localSources).toHaveLength(1);
  });
});

describe('removeFolderSource', () => {
  it('entfernt Quelle und Titel und nimmt die Freigabe zurück; die Dateien bleiben unberührt', async () => {
    applyScanBatch('src_1', [scanned(`${ROOT}/a.mp3`), scanned(`${ROOT}/b.mp3`)]);
    const bridge = fakeBridge();
    installBridge(bridge);
    const result = await removeFolderSource('src_1');
    expect(result).toEqual({ removed: 2, detached: 0 });
    expect(state().tracks).toHaveLength(0);
    expect(state().localSources).toHaveLength(0);
    expect(bridge.forgetRoot).toHaveBeenCalledWith(ROOT);
    // Rust bekommt nur "Freigabe zurücknehmen"; es gibt gar keinen Lösch-Befehl für Dateien.
    // Die Import-Befehle (Verbinden, Kopieren, Verschieben) laufen nur über den Dateidialog des Nutzers.
    expect(Object.keys(bridge).sort()).toEqual(
      ['cancelScan', 'fileStatus', 'forgetRoot', 'importFiles', 'listRoots', 'pickAudioFiles', 'pickFolder', 'scan'].sort(),
    );
  });

  it('bricht einen laufenden Scan der Quelle vorher ab', async () => {
    const bridge = fakeBridge();
    let release: () => void = () => undefined;
    bridge.scan.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(emptySummary({ cancelled: true }));
        }),
    );
    installBridge(bridge);
    const scan = scanLocalSource('src_1');
    await removeFolderSource('src_1');
    expect(bridge.cancelScan).toHaveBeenCalled();
    release();
    await scan;
    expect(state().localSources).toHaveLength(0);
  });

  it('unbekannte Quelle: null', async () => {
    installBridge(fakeBridge());
    expect(await removeFolderSource('nope')).toBeNull();
  });
});

describe('Start-Check', () => {
  it('scannt alle Quellen nacheinander im Hintergrund-Modus', async () => {
    resetLocalSources([makeSource(), makeSource({ id: 'src_2', path: '/Volumes/X', name: 'X' })]);
    const bridge = fakeBridge();
    bridge.listRoots.mockResolvedValue([ROOT, '/Volumes/X']);
    installBridge(bridge);
    const result = await runStartupCheck();
    expect(result.ran).toBe(true);
    expect(result.outcomes.map((o) => [o.sourceId, o.kind])).toEqual([
      ['src_1', 'startup'],
      ['src_2', 'startup'],
    ]);
    expect(bridge.scan.mock.calls.map((c) => c[0].root)).toEqual([ROOT, '/Volumes/X']);
    // Der Check nutzt den inkrementellen Scan, keinen Vollscan.
    expect(bridge.scan.mock.calls.every((c) => c[0].force === false)).toBe(true);
  });

  it('läuft nur einmal pro Sitzung', async () => {
    const bridge = fakeBridge();
    installBridge(bridge);
    await runStartupCheck();
    expect((await runStartupCheck()).ran).toBe(false);
    expect(bridge.scan).toHaveBeenCalledTimes(1);
  });

  it('läuft nicht, wenn der Schalter im Profil aus ist', async () => {
    useProfileStore.getState().setScanOnStart(false);
    const bridge = fakeBridge();
    installBridge(bridge);
    expect((await runStartupCheck()).ran).toBe(false);
    expect(bridge.scan).not.toHaveBeenCalled();
    useProfileStore.getState().setScanOnStart(true);
  });

  it('läuft im Browser nicht', async () => {
    setTauri(false);
    const bridge = fakeBridge();
    installBridge(bridge);
    expect((await runStartupCheck()).ran).toBe(false);
    expect(bridge.scan).not.toHaveBeenCalled();
  });

  it('überspringt Quellen ohne Freigabe und meldet sie', async () => {
    const bridge = fakeBridge();
    bridge.listRoots.mockResolvedValue(['/anderer/Ordner']);
    installBridge(bridge);
    const result = await runStartupCheck();
    expect(bridge.scan).not.toHaveBeenCalled();
    expect(result.outcomes[0]).toMatchObject({ sourceId: 'src_1', error: 'not_authorized' });
    expect(useLocalScanStore.getState().outcomes.src_1.error).toBe('not_authorized');
  });

  it('ohne Quellen passiert nichts', async () => {
    resetLocalSources([]);
    const bridge = fakeBridge();
    installBridge(bridge);
    expect(await runStartupCheck()).toEqual({ ran: true, outcomes: [] });
    expect(bridge.listRoots).not.toHaveBeenCalled();
  });

  it('markiert beim Check fehlende Dateien, ohne etwas zu löschen', async () => {
    applyScanBatch('src_1', [scanned(`${ROOT}/a.mp3`)]);
    installBridge(fakeBridge({ summary: emptySummary({ missing: [`${ROOT}/a.mp3`] }) }));
    await runStartupCheck();
    expect(state().tracks).toHaveLength(1);
    expect(state().tracks[0].missing).toBe(true);
  });

  it('die Startverzögerung ist kurz, aber vorhanden', () => {
    expect(STARTUP_CHECK_DELAY_MS).toBeGreaterThan(0);
    expect(STARTUP_CHECK_DELAY_MS).toBeLessThanOrEqual(3000);
  });
});

describe('Hook useLocalStartupCheck', () => {
  it('startet den Check erst nach der Verzögerung und nur in der App', async () => {
    vi.useFakeTimers();
    try {
      const bridge = fakeBridge();
      installBridge(bridge);
      const { renderHook } = await import('@testing-library/react');
      const { useLocalStartupCheck } = await import('./useLocalStartupCheck');
      const { unmount } = renderHook(() => useLocalStartupCheck(100));
      expect(bridge.listRoots).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(150);
      expect(bridge.listRoots).toHaveBeenCalled();
      unmount();

      resetLocalSources([makeSource()]);
      setTauri(false);
      const browser = fakeBridge();
      installBridge(browser);
      renderHook(() => useLocalStartupCheck(100));
      await vi.advanceTimersByTimeAsync(500);
      expect(browser.listRoots).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
