import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useCodaStore } from '../store/useCodaStore';
import { useProfileStore } from '../profile/useProfileStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { loadLocalCover, loadLocalFile, saveLocalCover, saveLocalFile } from '../adapters/localFileStore';
import { LocalSourcePane, RecordsSourcePane } from './SourcesSection';

beforeEach(() => resetStore([makeTrack('l1', { sources: ['local'], activeSource: 'local' }), makeTrack('l2', { sources: ['local'], activeSource: 'local' })]));

describe('Lokal-Seite im Browser', () => {
  it('zeigt die Anzahl der gespeicherten Titel und entfernt sie nach Bestätigung', async () => {
    render(<LocalSourcePane />);
    expect(screen.getByTestId('local-browser-count').textContent).toContain('2');
    fireEvent.click(screen.getByRole('button', { name: 'Lokal vergessen' }));
    const dialog = within(screen.getByRole('alertdialog'));
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Lokal' } });
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Vergessen' }));
    });
    await waitFor(() => expect(useCodaStore.getState().tracks.filter((t) => t.sources.includes('local'))).toHaveLength(0));
  });
});

describe('Lokal vergessen: Titel mit weiterer Quelle', () => {
  it('behält das Cover des Titels und löscht nur die Audiodatei', async () => {
    resetStore([makeTrack('m1', { sources: ['local', 'spotify'], activeSource: 'local', coverUrl: 'coda-cover:m1#1' })]);
    await saveLocalFile('m1', new Blob(['audio']));
    await saveLocalCover('m1', new Blob(['cover']));
    render(<LocalSourcePane />);
    fireEvent.click(screen.getByRole('button', { name: 'Lokal vergessen' }));
    const dialog = within(screen.getByRole('alertdialog'));
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Lokal' } });
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Vergessen' }));
    });
    await waitFor(() => expect(useCodaStore.getState().tracks[0].sources).toEqual(['spotify']));
    expect(await loadLocalFile('m1')).toBeNull();
    expect(await loadLocalCover('m1')).not.toBeNull();
  });
});

describe('Plattensammlung-Seite', () => {
  it('eingerichtet: Vergessen leert die Sammlung und richtet sie ab (wie Spotify)', async () => {
    useProfileStore.setState({ recordsEnabled: true });
    useCodaStore.setState({ records: [{ id: 'r1', artist: 'A', album: 'B', addedAt: '2026-01-01T00:00:00.000Z' } as never] });
    render(<RecordsSourcePane />);
    fireEvent.click(screen.getByRole('button', { name: 'Plattensammlung vergessen' }));
    const dialog = within(screen.getByRole('alertdialog'));
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Plattensammlung' } });
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Vergessen' }));
    });
    await waitFor(() => expect(useCodaStore.getState().records).toHaveLength(0));
    expect(useProfileStore.getState().recordsEnabled).toBe(false);
  });

  it('nicht eingerichtet: "einrichten" schaltet sie ein', () => {
    render(<RecordsSourcePane />);
    fireEvent.click(screen.getByRole('button', { name: 'Plattensammlung einrichten' }));
    expect(useProfileStore.getState().recordsEnabled).toBe(true);
  });
});
