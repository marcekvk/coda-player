import { vi } from 'vitest';
import { useCodaStore } from '../store/useCodaStore';
import type { LocalSource } from '../types/music';
import { resetStartupCheck, setLocalBridge, useLocalScanStore } from '../localSources/scanService';
import { LocalBridgeError } from '../localSources/tauriLocal';
import type { LocalBridge, ScanEvent, ScanSummary, ScannedTrack } from '../localSources/tauriLocal';

export const ROOT = '/Users/test/Music/iTunes';

export function scanned(path: string, overrides: Partial<ScannedTrack> = {}): ScannedTrack {
  return { path, size: 1000, mtimeMs: 1_700_000_000_000, durationSec: 200, ...overrides };
}

export function makeSource(overrides: Partial<LocalSource> = {}): LocalSource {
  return {
    id: 'src_1',
    path: ROOT,
    name: 'iTunes',
    addedAt: '2026-01-01T00:00:00.000Z',
    lastScanAt: null,
    ...overrides,
  };
}

export function emptySummary(overrides: Partial<ScanSummary> = {}): ScanSummary {
  return {
    cancelled: false,
    scanned: 0,
    found: 0,
    unchanged: 0,
    ignored: 0,
    errors: 0,
    missing: [],
    restored: [],
    errorPaths: [],
    durationMs: 5,
    ...overrides,
  };
}

export type FakeBridge = {
  [K in keyof LocalBridge]: ReturnType<typeof vi.fn<LocalBridge[K]>>;
};

/** Brücke ohne Rust: `scan` spielt die übergebenen Ereignisse ab und liefert `summary`. */
export function fakeBridge(
  options: { events?: ScanEvent[]; summary?: ScanSummary; scanError?: string } = {},
): FakeBridge {
  const bridge: FakeBridge = {
    pickAudioFiles: vi.fn(async () => null),
    importFiles: vi.fn(async () => []),
    pickFolder: vi.fn(async () => null),
    forgetRoot: vi.fn(async () => undefined),
    listRoots: vi.fn(async () => [ROOT]),
    fileStatus: vi.fn(async () => 'ok' as const),
    scan: vi.fn(async ({ onEvent }) => {
      if (options.scanError) {
        throw new LocalBridgeError(options.scanError);
      }
      for (const event of options.events ?? []) {
        onEvent(event);
      }
      return options.summary ?? emptySummary();
    }),
    cancelScan: vi.fn(async () => undefined),
  };
  return bridge;
}

export function installBridge(bridge: LocalBridge): void {
  setLocalBridge(bridge);
}

export function setTauri(on: boolean): void {
  if (on) {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
  } else {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
}

export function resetLocalSources(sources: LocalSource[] = []): void {
  useCodaStore.setState({ localSources: sources });
  useLocalScanStore.setState({ running: null, outcomes: {} });
  resetStartupCheck();
}

export function resetBridge(): void {
  setLocalBridge(null);
  setTauri(false);
}
