import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MusicProvider } from '../providers/types';
import { useCodaStore } from '../store/useCodaStore';
import type { AddTrackInput } from '../store/useCodaStore';
import { importWithReview } from '../sync/libraryImport';
import { reviewWithUser, syncPlaylists } from '../sync/playlistSync';
import { SyncCancelledError, useSyncReviewStore } from '../sync/useSyncReviewStore';
import { resetStore } from '../test/fixtures';
import { SyncReviewDialog } from './SyncReviewDialog';

const { save } = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('../utils/saveTextFile', () => ({ saveTextFile: save }));

const state = () => useCodaStore.getState();
const input = (id: string, album = `Album ${id}`): AddTrackInput => ({
  isrc: `DEABC24000${id.charCodeAt(0)}`,
  title: `Titel ${id}`,
  artist: 'Lena',
  album,
  durationSec: 100,
  coverUrl: '',
  source: 'tidal',
  sourceId: id,
});
const provider = (lists: Record<string, string[] | Error>): MusicProvider => ({
  source: 'tidal',
  listPlaylists: async () => Object.keys(lists).map((id) => ({ externalId: id, name: `Liste ${id}`, trackCount: null, isOwn: true })),
  getPlaylistTracks: async (id) => {
    const entry = lists[id];
    if (entry instanceof Error) {
      throw entry;
    }
    return { tracks: entry.map((track) => input(track)), skipped: 0 };
  },
});
const sync = (lists: Record<string, string[] | Error>) => syncPlaylists(provider(lists), { review: reviewWithUser('tidal') });
const click = async (name: string) => {
  const button = await screen.findByRole('button', { name });
  await act(async () => void fireEvent.click(button));
};

beforeEach(() => {
  save.mockReset().mockResolvedValue(true);
  resetStore();
  useSyncReviewStore.setState({ pending: null });
  render(<SyncReviewDialog />);
});

describe('Hinweis vor dem Playlist-Sync', () => {
  it('fragt nicht, wenn nichts fehlt, auch wenn sich eine Playlist nicht laden ließ', async () => {
    await sync({ p1: ['a', 'b'] });
    await sync({ p1: ['b', 'a', 'c'] });
    await sync({ p1: new Error('403') });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('nennt fehlende Titel und Playlists; Abbrechen ändert nichts, auch nichts Neues', async () => {
    await sync({ p1: ['a', 'b'], p2: ['c'] });
    const before = { tracks: state().tracks, playlists: state().playlists };
    const run = sync({ p1: ['a', 'neu'] }).catch((error: unknown) => error);
    const dialog = await screen.findByRole('alertdialog', { name: 'Bei Tidal fehlt etwas' });
    expect(dialog.textContent).toContain('Titel b · Lena (in „Liste p1“)');
    expect(dialog.textContent).toContain('Liste p2');
    await click('Abbrechen');
    expect(await run).toBeInstanceOf(SyncCancelledError);
    expect(state().tracks).toBe(before.tracks);
    expect(state().playlists).toBe(before.playlists);
  });

  it('sichert vor dem Übernehmen den alten Stand und meldet dasselbe nicht noch einmal', async () => {
    await sync({ p1: ['a', 'b'] });
    const run = sync({ p1: ['a'] });
    await click('Backup erstellen');
    await screen.findByText(/Backup gespeichert: coda-backup-/);
    expect(JSON.parse(save.mock.calls[0][1] as string).state.playlists[0]).not.toHaveProperty('goneTrackIds');
    await click('Sync fortsetzen');
    expect((await run).keptTracks).toBe(1);
    await sync({ p1: ['a'] });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('ein abgebrochener Sichern-Dialog lässt die Rückfrage offen', async () => {
    save.mockResolvedValue(false);
    await sync({ p1: ['a'] });
    const run = sync({ p1: [] });
    await click('Backup erstellen');
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.queryByText(/Backup gespeichert/)).toBeNull();
    await click('Sync fortsetzen');
    await run;
  });
});

describe('Hinweis vor dem Import der Mediathek', () => {
  const run = (inputs: AddTrackInput[]) =>
    importWithReview('tidal', inputs, () => inputs.forEach((entry) => state().addTrackToCoda(entry)));

  it('vergleicht mit dem letzten Import und fasst fehlende Alben zusammen', async () => {
    const library = [input('a', 'Weg'), input('b', 'Weg'), input('c', 'Rest'), input('d', 'Rest')];
    await run(library); // erster Import: nichts zu vergleichen
    expect(screen.queryByRole('alertdialog')).toBeNull();
    const second = run([library[2]]);
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Alben (1)');
    expect(dialog.textContent).toContain('Weg · Lena');
    expect(dialog.textContent).toContain('Titel (1)');
    expect(dialog.textContent).toContain('Titel d · Lena');
    await click('Sync fortsetzen');
    await second;
    expect(state().tracks).toHaveLength(4); // nichts gelöscht
    await run([library[2]]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('nach dem Vergessen der Quelle gibt es keinen Vergleichsstand mehr', async () => {
    await run([input('a')]);
    state().forgetSource('tidal');
    await run([]);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });
});
