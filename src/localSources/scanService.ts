/**
 * Scan-Ablauf der Ordner-Quellen (App): bekannte Dateien an Rust geben, Fortschritt und Titel-Batches
 * empfangen, Batches in den Store schreiben, am Ende fehlende/wieder vorhandene Dateien markieren.
 * Der Fortschritt liegt in einem kleinen, nicht persistierten Store für die Oberfläche.
 *
 * Es läuft höchstens ein Scan gleichzeitig (Festplatten-E/A; Rust erzwingt das ebenfalls).
 */
import { create } from 'zustand';
import { isTauri } from '../platform/isTauri';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import {
  addLocalSource,
  applyScanBatch,
  buildKnownFiles,
  markFilesMissing,
  markFilesRestored,
  removeLocalSource,
  touchLocalSourceScan,
} from './localLibrary';
import type { RemoveSourceResult } from './localLibrary';
import { LocalBridgeError, tauriLocalBridge } from './tauriLocal';
import type { LocalBridge, ScanCounts, ScanSummary } from './tauriLocal';

export type ScanKind = 'manual' | 'startup';

export const EMPTY_COUNTS: ScanCounts = { scanned: 0, found: 0, unchanged: 0, ignored: 0, errors: 0 };

export interface RunningScan {
  sourceId: string;
  scanId: string;
  kind: ScanKind;
  counts: ScanCounts;
  /** Der Abbruch wurde angefordert; der Scan beendet die laufende Datei und stoppt. */
  cancelling: boolean;
}

/** Fehlercodes aus Rust plus `unknown`. */
export type ScanErrorCode = 'root_unavailable' | 'not_authorized' | 'scan_busy' | 'unknown';

export interface ScanOutcome {
  sourceId: string;
  kind: ScanKind;
  counts: ScanCounts;
  cancelled: boolean;
  added: number;
  updated: number;
  merged: number;
  missing: number;
  restored: number;
  /** Gesetzt, wenn der Scan gar nicht lief (Ordner nicht erreichbar, keine Freigabe, anderer Scan aktiv). */
  error: ScanErrorCode | null;
}

interface ScanUiState {
  running: RunningScan | null;
  /** Ergebnis des letzten Laufs je Quelle (flüchtig). */
  outcomes: Record<string, ScanOutcome>;
}

export const useLocalScanStore = create<ScanUiState>()(() => ({ running: null, outcomes: {} }));

let bridge: LocalBridge = tauriLocalBridge;

/** Ersetzt die Rust-Brücke (Tests). Ohne Argument wird die echte Brücke wiederhergestellt. */
export function setLocalBridge(next: LocalBridge | null): void {
  bridge = next ?? tauriLocalBridge;
}

export function getLocalBridge(): LocalBridge {
  return bridge;
}

function newScanId(): string {
  return `scan_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function pickCounts(from: ScanCounts): ScanCounts {
  return {
    scanned: from.scanned,
    found: from.found,
    unchanged: from.unchanged,
    ignored: from.ignored,
    errors: from.errors,
  };
}

function errorCode(error: unknown): ScanErrorCode {
  const code = error instanceof LocalBridgeError ? error.code : '';
  return code === 'root_unavailable' || code === 'not_authorized' || code === 'scan_busy' ? code : 'unknown';
}

export interface ScanOptions {
  kind?: ScanKind;
  /** Alle Tags neu lesen, auch bei unveränderter Größe und Datum. */
  force?: boolean;
}

/**
 * Scannt eine Quelle. Gibt `null` zurück, wenn schon ein Scan läuft oder die Quelle unbekannt ist.
 * Fehler (Ordner nicht erreichbar, keine Freigabe) kommen als `outcome.error`, nicht als Ausnahme;
 * in dem Fall wird nichts als fehlend markiert.
 */
export async function scanLocalSource(sourceId: string, options: ScanOptions = {}): Promise<ScanOutcome | null> {
  const kind = options.kind ?? 'manual';
  const source = useCodaStore.getState().localSources.find((s) => s.id === sourceId);
  if (!source || useLocalScanStore.getState().running) {
    return null;
  }

  const scanId = newScanId();
  useLocalScanStore.setState({
    running: { sourceId, scanId, kind, counts: EMPTY_COUNTS, cancelling: false },
  });

  const totals = { added: 0, updated: 0, merged: 0 };
  let summary: ScanSummary | null = null;
  let error: ScanErrorCode | null = null;
  try {
    summary = await bridge.scan({
      scanId,
      root: source.path,
      known: buildKnownFiles(sourceId),
      force: options.force === true,
      onEvent: (event) => {
        if (event.type === 'batch') {
          const result = applyScanBatch(sourceId, event.tracks);
          totals.added += result.added;
          totals.updated += result.updated;
          totals.merged += result.merged;
        } else {
          const counts = pickCounts(event);
          useLocalScanStore.setState((state) =>
            state.running?.scanId === scanId ? { running: { ...state.running, counts } } : state,
          );
        }
      },
    });
  } catch (caught) {
    error = errorCode(caught);
  }

  let missing = 0;
  let restored = 0;
  if (summary) {
    // Nach dem Durchlauf: nur bei vollständigem Scan kommen fehlende Dateien (Rust meldet sie sonst nicht).
    missing = markFilesMissing(summary.missing);
    restored = markFilesRestored(summary.restored);
    if (!summary.cancelled) {
      touchLocalSourceScan(sourceId);
    }
  }
  const counts: ScanCounts = summary ? pickCounts(summary) : EMPTY_COUNTS;
  const outcome: ScanOutcome = {
    sourceId,
    kind,
    counts,
    cancelled: summary?.cancelled === true,
    ...totals,
    missing,
    restored,
    error,
  };
  useLocalScanStore.setState((state) => ({
    running: null,
    outcomes: { ...state.outcomes, [sourceId]: outcome },
  }));
  return outcome;
}

/** Bricht den laufenden Scan ab (Rust beendet die laufende Datei und stoppt). */
export async function cancelLocalScan(): Promise<void> {
  const running = useLocalScanStore.getState().running;
  if (!running || running.cancelling) {
    return;
  }
  useLocalScanStore.setState({ running: { ...running, cancelling: true } });
  await bridge.cancelScan(running.scanId).catch(() => undefined);
}

export type PickFolderOutcome =
  | { status: 'cancelled' }
  | { status: 'added' | 'exists'; sourceId: string; name: string }
  | { status: 'inside' | 'contains'; otherName: string }
  | { status: 'error' };

/**
 * Ordner wählen (nativer Dialog) und als Quelle anlegen. Der Scan startet nicht automatisch: der
 * Nutzer löst ihn mit "Jetzt scannen" aus.
 */
export async function addFolderSource(dialogTitle: string): Promise<PickFolderOutcome> {
  let picked;
  try {
    picked = await bridge.pickFolder(dialogTitle);
  } catch {
    return { status: 'error' };
  }
  if (!picked) {
    return { status: 'cancelled' };
  }
  const result = addLocalSource({ path: picked.path, name: picked.name });
  if (result.status === 'added' || result.status === 'exists') {
    return { status: result.status, sourceId: result.source.id, name: result.source.name };
  }
  // Verschachtelt: die eben erteilte Freigabe wieder zurücknehmen (außer sie gehört zu einer Quelle).
  const stillUsed = useCodaStore.getState().localSources.some((s) => s.path === picked.path);
  if (!stillUsed) {
    await bridge.forgetRoot(picked.path).catch(() => undefined);
  }
  return { status: result.status, otherName: result.other.name };
}

/** Entfernt die Quelle samt ihrer Titel aus der Kollektion und nimmt die Ordnerfreigabe zurück. */
export async function removeFolderSource(sourceId: string): Promise<RemoveSourceResult | null> {
  const source = useCodaStore.getState().localSources.find((s) => s.id === sourceId);
  if (!source) {
    return null;
  }
  if (useLocalScanStore.getState().running?.sourceId === sourceId) {
    await cancelLocalScan();
  }
  const result = removeLocalSource(sourceId);
  useLocalScanStore.setState((state) => {
    const { [sourceId]: _gone, ...outcomes } = state.outcomes;
    return { outcomes };
  });
  await bridge.forgetRoot(source.path).catch(() => undefined);
  return result;
}

// ---------------------------------------------------------------------------
// Start-Check
// ---------------------------------------------------------------------------

/** Verzögerung bis zum Start-Check, damit der erste Aufbau der Oberfläche nicht konkurriert. */
export const STARTUP_CHECK_DELAY_MS = 1500;

let startupCheckStarted = false;

/** Setzt die "einmal pro Sitzung"-Sperre zurück (Tests). */
export function resetStartupCheck(): void {
  startupCheckStarted = false;
}

export interface StartupCheckResult {
  ran: boolean;
  outcomes: ScanOutcome[];
}

/**
 * Hintergrund-Check beim Start: alle Quellen nacheinander mit demselben inkrementellen Scan wie
 * "Jetzt scannen" (nur neue, geänderte, fehlende Dateien nach Größe und Datum; Tags nur für Neues).
 * Nur in der App, nur einmal pro Sitzung und nur, wenn der Schalter im Profil an ist (Standard).
 */
export async function runStartupCheck(): Promise<StartupCheckResult> {
  if (startupCheckStarted || !isTauri() || !useProfileStore.getState().scanOnStart) {
    return { ran: false, outcomes: [] };
  }
  startupCheckStarted = true;
  const sources = useCodaStore.getState().localSources;
  if (sources.length === 0) {
    return { ran: true, outcomes: [] };
  }
  let roots: string[] = [];
  try {
    roots = await bridge.listRoots();
  } catch {
    // Ohne Liste scheitert der Scan einer Quelle ohne Freigabe selbst mit `not_authorized`.
  }
  const outcomes: ScanOutcome[] = [];
  for (const source of sources) {
    if (roots.length > 0 && !roots.includes(source.path)) {
      const outcome: ScanOutcome = {
        sourceId: source.id,
        kind: 'startup',
        counts: EMPTY_COUNTS,
        cancelled: false,
        added: 0,
        updated: 0,
        merged: 0,
        missing: 0,
        restored: 0,
        error: 'not_authorized',
      };
      useLocalScanStore.setState((state) => ({ outcomes: { ...state.outcomes, [source.id]: outcome } }));
      outcomes.push(outcome);
      continue;
    }
    // Der Nutzer kann inzwischen von Hand scannen; dann überspringt der Check diese Runde.
    const outcome = await scanLocalSource(source.id, { kind: 'startup' });
    if (outcome) {
      outcomes.push(outcome);
    }
  }
  return { ran: true, outcomes };
}
