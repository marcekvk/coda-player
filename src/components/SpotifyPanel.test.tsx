import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExternalPlaylist, ExternalPlaylistTracks, MusicProvider } from '../providers/types';
import { ProviderAuthError } from '../providers/types';
import { useCodaStore } from '../store/useCodaStore';
import { resetStore } from '../test/fixtures';
import { getActiveClientId } from '../spotify/clientId';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { PlaylistOriginBadge, originLabel } from './PlaylistOriginBadge';
import { SpotifyPanel, spotifyStatusText } from './SpotifyPanel';

const providerRef = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../providers/spotifyProvider', () => ({
  createSpotifyProvider: () => providerRef.current,
}));

const playlist = (externalId: string, name: string): ExternalPlaylist => ({
  externalId,
  name,
  trackCount: null,
  isOwn: true,
});
const content = (...ids: string[]): ExternalPlaylistTracks => ({
  tracks: ids.map((id) => ({
    isrc: `ISRC${id}`,
    title: `Song ${id}`,
    artist: 'Band',
    album: 'Album',
    durationSec: 100,
    coverUrl: '',
    source: 'spotify' as const,
    sourceId: id,
  })),
  skipped: 0,
});

function useProvider(provider: Partial<MusicProvider>): void {
  providerRef.current = { source: 'spotify', ...provider };
}

beforeEach(() => {
  resetStore();
  useSpotifyStore.setState({
    connected: true,
    importing: false,
    syncingPlaylists: false,
    playlistProgress: null,
    lastPlaylistSync: null,
    message: null,
  });
});

describe('SpotifyPanel: Playlists synchronisieren', () => {
  it('zeigt den Button nur bei bestehender Verbindung', () => {
    const { rerender } = render(<SpotifyPanel />);
    expect(screen.getByRole('button', { name: 'Playlists synchronisieren' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Lieblingssongs importieren' })).toBeTruthy();

    act(() => useSpotifyStore.setState({ connected: false }));
    rerender(<SpotifyPanel />);
    expect(screen.queryByRole('button', { name: 'Playlists synchronisieren' })).toBeNull();
  });

  it('synchronisiert, zeigt Ladezustand und Ergebnis und legt Playlists mit Herkunft an', async () => {
    let release: (value: ExternalPlaylistTracks) => void = () => undefined;
    useProvider({
      listPlaylists: async () => [playlist('p1', 'Eins'), playlist('p2', 'Zwei')],
      getPlaylistTracks: (id) =>
        id === 'p1' ? new Promise((resolve) => (release = resolve)) : Promise.resolve(content('b')),
    });
    render(<SpotifyPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Playlists synchronisieren' }));

    await waitFor(() => expect(screen.getByRole('button', { name: '0 / 2' })).toBeTruthy());
    expect((screen.getByRole('button', { name: 'Lieblingssongs importieren' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Trennen' }) as HTMLButtonElement).disabled).toBe(true);

    await act(async () => release(content('a')));
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('2 Playlists synchronisiert: 2 neu, 0 aktualisiert, 0 fehlgeschlagen');
    expect(screen.getByRole('button', { name: 'Playlists synchronisieren' })).toBeTruthy();
    expect(useCodaStore.getState().playlists.map((p) => p.origin?.externalId)).toEqual(['p1', 'p2']);
  });

  it('listet fehlgeschlagene Playlists, ohne den Sync zu stoppen', async () => {
    useProvider({
      listPlaylists: async () => [playlist('p1', 'Gesperrt'), playlist('p2', 'Frei')],
      getPlaylistTracks: async (id) => {
        if (id === 'p1') {
          throw new Error('Kein Zugriff');
        }
        return content('a');
      },
    });
    render(<SpotifyPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Playlists synchronisieren' }));
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('1 Playlist synchronisiert: 1 neu, 0 aktualisiert, 1 fehlgeschlagen');
    // Die Hinweise sind standardmäßig zugeklappt; aufgeklappt erscheinen Meldung und Playlist.
    const toggle = screen.getByRole('button', { name: 'Hinweise (1)' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Gesperrt')).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByText('Gesperrt')).toBeTruthy();
    expect(screen.getByText('Kein Zugriff (1)')).toBeTruthy();
  });

  it('zeigt einen Fehler, wenn alle Playlists scheitern', async () => {
    useProvider({
      listPlaylists: async () => [playlist('p1', 'Eins')],
      getPlaylistTracks: async () => {
        throw new Error('Nein');
      },
    });
    render(<SpotifyPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Playlists synchronisieren' }));
    expect((await screen.findByRole('alert')).textContent).toContain('0 Playlists synchronisiert');
  });

  it('zeigt bei abgelaufener Sitzung eine Fehlermeldung und lässt Bestehendes unverändert', async () => {
    useProvider({
      listPlaylists: async () => {
        throw new ProviderAuthError('Die Spotify-Sitzung ist ungültig. Bitte erneut verbinden.');
      },
    });
    render(<SpotifyPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Playlists synchronisieren' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Bitte erneut verbinden');
    expect(useCodaStore.getState().playlists).toEqual([]);
    expect(useSpotifyStore.getState().syncingPlaylists).toBe(false);
  });

  it('startet keinen zweiten Sync während eines laufenden', async () => {
    const listPlaylists = vi.fn(() => new Promise<ExternalPlaylist[]>(() => undefined));
    useProvider({ listPlaylists });
    render(<SpotifyPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Playlists synchronisieren' }));
    await waitFor(() => expect(useSpotifyStore.getState().syncingPlaylists).toBe(true));
    void useSpotifyStore.getState().syncPlaylists();
    expect(listPlaylists).toHaveBeenCalledTimes(1);
  });
});

function setFailures(failures: { name: string; message: string }[]): void {
  act(() =>
    useSpotifyStore.setState({
      lastPlaylistSync: {
        total: failures.length,
        created: 0,
        updated: 0,
        failed: failures.length,
        skippedTracks: 0,
        keptTracks: 0,
        missingPlaylists: 0,
        failures: failures.map((f, i) => ({ externalId: `x${i}`, ...f })),
      },
    }),
  );
}

describe('SpotifyPanel: Hinweise zum Playlist-Sync', () => {
  const DEV_MODE = 'Spotify gibt die Titel nicht frei';

  it('zeigt ohne Fehlschläge keinen Hinweis-Bereich', () => {
    render(<SpotifyPanel />);
    expect(screen.queryByRole('button', { name: /^Hinweise/ })).toBeNull();
  });

  it('ist standardmäßig zugeklappt und zeigt nur Titel mit Anzahl', () => {
    setFailures(Array.from({ length: 3 }, (_, i) => ({ name: `Liste ${i}`, message: DEV_MODE })));
    render(<SpotifyPanel />);
    const toggle = screen.getByRole('button', { name: 'Hinweise (3)' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/Spotify gibt im Entwicklungsmodus/)).toBeNull();
    expect(screen.queryByText(DEV_MODE, { exact: false })).toBeNull();
    expect(screen.queryByText('Liste 0')).toBeNull();
  });

  it('klappt auf und zu und erklärt einmalig den Entwicklungsmodus', () => {
    setFailures([{ name: 'Fremd', message: DEV_MODE }]);
    render(<SpotifyPanel />);
    const toggle = screen.getByRole('button', { name: 'Hinweise (1)' });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getAllByText(/Spotify gibt im Entwicklungsmodus/)).toHaveLength(1);
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Fremd')).toBeNull();
  });

  it('gruppiert gleiche Meldungen: einmal ausgeschrieben mit Anzahl, darunter die Namen', () => {
    setFailures([
      { name: 'A', message: DEV_MODE },
      { name: 'B', message: 'Timeout' },
      { name: 'C', message: DEV_MODE },
      { name: 'D', message: DEV_MODE },
    ]);
    render(<SpotifyPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Hinweise (4)' }));
    expect(screen.getAllByText(DEV_MODE, { exact: false }).filter((el) => el.tagName === 'H4')).toHaveLength(1);
    const headings = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    expect(headings).toEqual([`${DEV_MODE} (3)`, 'Timeout (1)']);
    const lists = screen.getAllByRole('list');
    expect(lists[0].textContent).toBe('ACD');
    expect(lists[1].textContent).toBe('B');
    // Die Meldung steht nicht pro Zeile.
    expect(screen.getAllByText(DEV_MODE, { exact: false })).toHaveLength(1);
  });

  it('kürzt die Namen pro Meldung auf 50 und zählt den Rest', () => {
    setFailures(Array.from({ length: 83 }, (_, i) => ({ name: `Liste ${i}`, message: DEV_MODE })));
    render(<SpotifyPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Hinweise (83)' }));
    expect(screen.getByRole('heading', { level: 4 }).textContent).toBe(`${DEV_MODE} (83)`);
    expect(screen.getByText('Liste 49')).toBeTruthy();
    expect(screen.queryByText('Liste 50')).toBeNull();
    expect(screen.getByText('… und 33 weitere')).toBeTruthy();
  });

  it('zeigt bei genau 50 Namen kein „weitere“', () => {
    setFailures(Array.from({ length: 50 }, (_, i) => ({ name: `Liste ${i}`, message: DEV_MODE })));
    render(<SpotifyPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Hinweise (50)' }));
    expect(screen.queryByText(/weitere/)).toBeNull();
  });
});

describe('SpotifyPanel: eigene Spotify-App', () => {
  it('bietet ohne eingebundene Client-ID nur die eigene App an', () => {
    act(() => useSpotifyStore.setState({ connected: false, appSettings: { mode: 'own', ownClientId: '' } }));
    render(<SpotifyPanel />);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByText('Mit Coda anmelden')).toBeNull();
    expect((screen.getByRole('button', { name: 'Spotify verbinden' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Client-ID deiner Spotify-App'), {
      target: { value: '0123456789abcdef0123456789abcdef' },
    });
    // Der Knopf selbst bleibt im Test gesperrt: jsdom läuft auf „localhost“, das Spotify nicht zulässt.
    expect(getActiveClientId(useSpotifyStore.getState().appSettings)).toBe('0123456789abcdef0123456789abcdef');
  });

  it('meldet eine bestehende Verbindung auch ohne eingetragene Client-ID als verbunden', () => {
    expect(spotifyStatusText(true, '')).toBe('Verbunden');
    expect(spotifyStatusText(false, '')).toBe('Client-ID fehlt');
  });
});

describe('PlaylistOriginBadge', () => {
  const origin = (source: 'spotify' | 'local' | 'apple') => ({ source, externalId: 'x', lastSyncedAt: '' });

  it('zeigt „Spotify“ für gespiegelte Playlists', () => {
    render(<PlaylistOriginBadge origin={origin('spotify')} />);
    expect(screen.getByText('Spotify')).toBeTruthy();
  });

  it('zeigt nichts ohne Herkunft', () => {
    const { container } = render(<PlaylistOriginBadge origin={undefined} />);
    expect(container.textContent).toBe('');
    expect(originLabel(origin('local'))).toBeNull();
    expect(originLabel(origin('apple'))).toBe('Apple Music');
  });
});
