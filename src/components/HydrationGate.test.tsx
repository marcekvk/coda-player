import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { idbSet } from '../store/idbKv';
import { patchPersistStatus, resetPersistStatus } from '../store/persistStatus';
import { STORE_KEY, persistStorage, useCodaStore } from '../store/useCodaStore';
import { resetStore } from '../test/fixtures';
import { resetPersistedStorage, waitForHydration } from '../test/persist';
import { HydrationGate } from './HydrationGate';

const Child = () => <p>App-Inhalt</p>;

beforeEach(async () => {
  await waitForHydration();
  await resetPersistedStorage();
  resetStore();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(async () => {
  vi.restoreAllMocks();
  // Nach einem Hydrationsfehler wieder in einen geladenen Zustand bringen.
  await resetPersistedStorage();
  await useCodaStore.persist.rehydrate();
  resetPersistStatus();
});

describe('HydrationGate', () => {
  it('zeigt bis zum Ende des Ladens nur einen neutralen Ladezustand, danach die App', async () => {
    await idbSet(STORE_KEY, JSON.stringify({ version: 6, state: { tracks: [], playlists: [] } }));
    const loading = useCodaStore.persist.rehydrate(); // setzt hasHydrated() auf false
    expect(useCodaStore.persist.hasHydrated()).toBe(false);

    render(
      <HydrationGate>
        <Child />
      </HydrationGate>,
    );
    expect(screen.getByRole('status').textContent).toBe('Kollektion wird geladen …');
    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByText('App-Inhalt')).toBeNull();

    await act(async () => {
      await loading;
    });
    expect(await screen.findByText('App-Inhalt')).toBeTruthy();
    expect(screen.queryByText('Kollektion wird geladen …')).toBeNull();
  });

  it('bei nicht lesbarem Bestand bleibt die App gesperrt und es erscheint eine Meldung', async () => {
    await idbSet(STORE_KEY, '{kaputt');
    render(
      <HydrationGate>
        <Child />
      </HydrationGate>,
    );
    await act(async () => {
      await useCodaStore.persist.rehydrate();
    });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Die gespeicherte Kollektion konnte nicht gelesen werden');
    expect(alert.textContent).toContain('Es wurde nichts überschrieben');
    expect(screen.queryByText('App-Inhalt')).toBeNull();
    expect(persistStorage.isReady()).toBe(false); // Schreibsperre bleibt zu
  });

  describe('Hinweise', () => {
    const renderReady = () =>
      render(
        <HydrationGate>
          <Child />
        </HydrationGate>,
      );

    it('meldet die erfolgreiche Übernahme (schließbar)', async () => {
      patchPersistStatus({ migration: 'migrated' });
      renderReady();
      expect((await screen.findByRole('status')).textContent).toContain('in den neuen, größeren Speicher übernommen');
      act(() => screen.getByRole('button', { name: 'Meldung schließen' }).click());
      expect(screen.queryByRole('status')).toBeNull();
    });

    it('meldet eine gescheiterte Übernahme verständlich', async () => {
      patchPersistStatus({ migration: 'failed', backend: 'localStorage', failureReason: 'quota' });
      renderReady();
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('konnte nicht in den neuen Speicher übernommen werden');
      expect(alert.textContent).toContain('bleibt im alten Speicher erhalten');
    });

    it('meldet nicht gespeicherte Änderungen', async () => {
      patchPersistStatus({ writeFailed: true });
      renderReady();
      expect((await screen.findByRole('alert')).textContent).toContain('konnten nicht gespeichert werden');
    });

    it('zeigt ohne Besonderheiten keinen Hinweis', () => {
      patchPersistStatus({ migration: 'not-needed' });
      renderReady();
      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });
});
