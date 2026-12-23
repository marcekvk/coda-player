import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { groupTracksByAlbum } from '../utils/albums';
import { AlbumCard } from './AlbumCard';
import { TrackMenu } from './TrackMenu';
import { TrackTable } from './TrackTable';

const invoke = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

const setTauri = (on: boolean) => {
  if (on) {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
  } else {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
};

const local = makeTrack('l1', { title: 'Lokal', artist: 'Anna', album: 'Erstes', localPath: '/Musik/Anna/Erstes/01.flac' });
const remote = makeTrack('r1', { title: 'Streaming', artist: 'Bob', album: 'Zweites', sources: ['spotify'], activeSource: 'spotify' });

const openTrackMenu = (title: string) => {
  fireEvent.click(screen.getByRole('button', { name: `Weitere Aktionen für ${title}` }));
  return within(screen.getByRole('menu'));
};

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore([local, remote]);
  invoke.mockClear();
});

afterEach(() => setTauri(false));

describe('"Im Finder zeigen" im Titelmenü', () => {
  it('in der macOS-App und mit localPath: Eintrag vorhanden; Klick ruft das Backend mit dem Pfad', () => {
    setTauri(true);
    render(<TrackMenu track={local} />);
    const menu = openTrackMenu('Lokal');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Im Finder zeigen' }));
    return vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('local_reveal', { path: '/Musik/Anna/Erstes/01.flac' }));
  });

  it('im Browser (kein Tauri): auch mit localPath kein Eintrag', () => {
    setTauri(false);
    render(<TrackMenu track={local} />);
    expect(openTrackMenu('Lokal').queryByRole('menuitem', { name: 'Im Finder zeigen' })).toBeNull();
  });

  it('in der App, aber ohne localPath (Streaming-Titel): kein Eintrag', () => {
    setTauri(true);
    render(<TrackMenu track={remote} />);
    expect(openTrackMenu('Streaming').queryByRole('menuitem', { name: 'Im Finder zeigen' })).toBeNull();
  });

  it('Englisch: "Show in Finder"', async () => {
    const { useProfileStore } = await import('../profile/useProfileStore');
    useProfileStore.getState().setLocale('en');
    try {
      setTauri(true);
      render(<TrackMenu track={local} />);
      fireEvent.click(screen.getByRole('button', { name: 'More actions for Lokal' }));
      expect(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Show in Finder' })).toBeTruthy();
    } finally {
      useProfileStore.getState().setLocale('de');
    }
  });

  it('die Tabellenzeile hat keinen zweiten, eigenen Finder-Knopf mehr (der Eintrag steht im Menü)', () => {
    setTauri(true);
    useCodaStore.setState({ tracks: [local] });
    render(<TrackTable tracks={[local]} title="T" subtitle="" emptyText="leer" />);
    expect(screen.queryByRole('button', { name: /im Finder zeigen/i })).toBeNull();
    expect(openTrackMenu('Lokal').getByRole('menuitem', { name: 'Im Finder zeigen' })).toBeTruthy();
  });
});

describe('"Im Finder zeigen" im Albummenü', () => {
  const albumGroup = (tracks: typeof local[]) => groupTracksByAlbum(tracks)[0] as ReturnType<typeof groupTracksByAlbum>[number];
  const openAlbumMenu = (title: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Weitere Aktionen für Album ${title}` }));
    return within(screen.getByRole('menu'));
  };

  it('in der App und mit lokalen Dateien: Eintrag mit dem Pfad des ersten lokalen Titels', () => {
    setTauri(true);
    render(<AlbumCard group={albumGroup([local])} onOpen={() => undefined} />);
    fireEvent.click(openAlbumMenu('Erstes').getByRole('menuitem', { name: 'Im Finder zeigen' }));
    return vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('local_reveal', { path: '/Musik/Anna/Erstes/01.flac' }));
  });

  it('im Browser oder ohne lokale Dateien: kein Eintrag', () => {
    setTauri(false);
    const { unmount } = render(<AlbumCard group={albumGroup([local])} onOpen={() => undefined} />);
    expect(openAlbumMenu('Erstes').queryByRole('menuitem', { name: 'Im Finder zeigen' })).toBeNull();
    unmount();
    setTauri(true);
    render(<AlbumCard group={albumGroup([remote])} onOpen={() => undefined} />);
    expect(openAlbumMenu('Zweites').queryByRole('menuitem', { name: 'Im Finder zeigen' })).toBeNull();
  });
});
