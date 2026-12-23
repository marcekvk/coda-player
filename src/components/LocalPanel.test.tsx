import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RereadSummary } from '../adapters/localMetadata';
import { makeTrack, resetStore } from '../test/fixtures';
import { LocalPanel, describeRereadSummary } from './LocalPanel';

const summary = (overrides: Partial<RereadSummary> = {}): RereadSummary => ({
  total: 4,
  updated: 3,
  unchanged: 1,
  missingFile: 0,
  merged: 0,
  failed: [],
  ...overrides,
});

describe('describeRereadSummary', () => {
  it('fasst das Ergebnis zusammen', () => {
    expect(describeRereadSummary(summary())).toBe('3 von 4 Titeln aktualisiert · 1 unverändert');
    expect(describeRereadSummary(summary({ merged: 1, missingFile: 2, failed: ['A', 'B'] }))).toBe(
      '3 von 4 Titeln aktualisiert · 1 unverändert · 1 mit einem Titel gleicher ISRC zusammengeführt · 2 ohne Datei in diesem Browser · Tags nicht lesbar: A, B',
    );
    expect(describeRereadSummary(summary({ total: 0 }))).toBe('Keine lokalen Titel vorhanden.');
  });
});

describe('LocalPanel', () => {
  beforeEach(() => resetStore([makeTrack('l')]));

  it('liest Metadaten neu und zeigt Fortschritt und Ergebnis', async () => {
    const reread = vi.fn(async ({ onProgress }: { onProgress?: (d: number, t: number) => void }) => {
      onProgress?.(1, 4);
      return summary();
    });
    render(<LocalPanel reread={reread as never} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadaten aus Dateien lesen' }));
    expect(reread).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('3 von 4 Titeln aktualisiert · 1 unverändert'),
    );
  });

  it('meldet Fehler', async () => {
    const reread = vi.fn(async () => {
      throw new Error('IndexedDB nicht verfügbar.');
    });
    render(<LocalPanel reread={reread as never} />);
    fireEvent.click(screen.getByRole('button', { name: 'Metadaten aus Dateien lesen' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('IndexedDB nicht verfügbar.'));
  });

  it('deaktiviert die Aktion ohne lokale Titel', () => {
    resetStore([makeTrack('s', { sources: ['spotify'], activeSource: 'spotify' })]);
    render(<LocalPanel />);
    expect(
      (screen.getByRole('button', { name: 'Metadaten aus Dateien lesen' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
