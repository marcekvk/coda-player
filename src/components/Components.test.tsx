import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMiniMode } from '../platform/useMiniMode';
import * as windowApi from '../platform/window';
import { makeTrack, resetStore } from '../test/fixtures';
import { useCodaStore } from '../store/useCodaStore';
import { PlayerBar } from './PlayerBar';
import { AlbumDetailHost } from './AlbumDetail';
import { QueueView } from './QueueView';
import { TrackTable } from './TrackTable';
import { AddToPlaylistMenu } from './AddToPlaylistMenu';

vi.mock('../platform/window', () => ({
  enterMiniWindow: vi.fn(async () => true),
  exitMiniWindow: vi.fn(async () => true),
  setWindowAlwaysOnTop: vi.fn(async () => undefined),
}));

const a = makeTrack('a');
const b = makeTrack('b');
const c = makeTrack('c');
const state = () => useCodaStore.getState();

beforeEach(() => resetStore([a, b, c]));

describe('PlayerBar: Fensterknöpfe', () => {
  const setTauri = (on: boolean) => {
    if (on) {
      Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
    } else {
      delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    }
  };
  const pin = () => screen.getByRole('button', { name: 'Immer im Vordergrund' });
  const mini = () => screen.getByRole('button', { name: 'Mini-Player' });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useMiniMode.setState({ mini: false, busy: false, alwaysOnTop: false });
    setTauri(true);
  });
  afterEach(() => setTauri(false));

  it('blendet Pin und Mini-Player im Browser aus', () => {
    setTauri(false);
    render(<><PlayerBar onOpenQueue={() => undefined} /><AlbumDetailHost /></>);
    expect(screen.queryByRole('button', { name: 'Immer im Vordergrund' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mini-Player' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Warteschlange öffnen' })).toBeTruthy();
  });

  it('zeigt in der App Pin, Mini-Player und Warteschlange in dieser Reihenfolge', () => {
    render(<><PlayerBar onOpenQueue={() => undefined} /><AlbumDetailHost /></>);
    const buttons = [pin(), mini(), screen.getByRole('button', { name: 'Warteschlange öffnen' })];
    for (let i = 0; i < buttons.length - 1; i += 1) {
      expect(buttons[i].compareDocumentPosition(buttons[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('der Pin schaltet "Immer im Vordergrund" um (aria-pressed, global, auch in der Vollansicht)', async () => {
    render(<><PlayerBar onOpenQueue={() => undefined} /><AlbumDetailHost /></>);
    expect(pin().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(pin());
    await vi.waitFor(() => expect(windowApi.setWindowAlwaysOnTop).toHaveBeenCalledWith(true));
    expect(pin().getAttribute('aria-pressed')).toBe('true');
    expect(useMiniMode.getState().mini).toBe(false);
    expect(useMiniMode.getState().alwaysOnTop).toBe(true);
    fireEvent.click(pin());
    await vi.waitFor(() => expect(windowApi.setWindowAlwaysOnTop).toHaveBeenLastCalledWith(false));
    expect(pin().getAttribute('aria-pressed')).toBe('false');
  });

  it('der Pin teilt den Zustand mit dem Mini-Modus', () => {
    useMiniMode.setState({ alwaysOnTop: true });
    render(<><PlayerBar onOpenQueue={() => undefined} /><AlbumDetailHost /></>);
    expect(pin().getAttribute('aria-pressed')).toBe('true');
  });

  it('der Mini-Player-Knopf wechselt in den Mini-Modus', async () => {
    render(<><PlayerBar onOpenQueue={() => undefined} /><AlbumDetailHost /></>);
    fireEvent.click(mini());
    await vi.waitFor(() => expect(useMiniMode.getState().mini).toBe(true));
    expect(windowApi.enterMiniWindow).toHaveBeenCalledWith({ alwaysOnTop: false });
  });
});

describe('PlayerBar', () => {
  it('deaktiviert die Steuerung ohne Titel', () => {
    render(<PlayerBar />);
    expect((screen.getByLabelText('Wiedergabe') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('Nächster Titel') as HTMLButtonElement).disabled).toBe(true);
  });

  it('Weiter und Zurück navigieren durch den Kontext', () => {
    state().play(a, ['a', 'b', 'c']);
    render(<PlayerBar />);
    fireEvent.click(screen.getByLabelText('Nächster Titel'));
    expect(state().currentTrack?.id).toBe('b');
    fireEvent.click(screen.getByLabelText('Vorheriger Titel'));
    expect(state().currentTrack?.id).toBe('a');
  });

  it('öffnet per Klick auf Cover und Titel die Album-Detailansicht des laufenden Titels, gibt den Fokus zurück', () => {
    const song = makeTrack('p1', { title: 'Lied', album: 'Nachtfahrt', artist: 'Lena', trackNumber: 1 });
    const other = makeTrack('p2', { title: 'Lied 2', album: 'Nachtfahrt', artist: 'Lena', trackNumber: 2 });
    resetStore([song, other]);
    state().play(song, ['p1']);
    render(<><PlayerBar /><AlbumDetailHost /></>);
    const opener = screen.getByRole('button', { name: 'Album Nachtfahrt öffnen' });
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Nachtfahrt' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Titelliste (Rückseite)' }));
    expect(within(dialog).getAllByTestId('album-row')).toHaveLength(2);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('der Album-Knopf (Cover) ist ohne Titel deaktiviert', () => {
    render(<PlayerBar />);
    expect(screen.getByText('Kein Titel ausgewählt')).toBeTruthy();
    const cover = document.querySelector<HTMLButtonElement>('footer button[aria-hidden="true"]');
    expect(cover?.disabled).toBe(true);
  });

  it('schaltet Shuffle und Wiederholen um', () => {
    state().play(a);
    render(<PlayerBar />);
    fireEvent.click(screen.getByLabelText('Zufällige Wiedergabe'));
    expect(state().shuffle).toBe(true);
    fireEvent.click(screen.getByLabelText('Wiederholen: aus'));
    expect(state().repeat).toBe('all');
  });

  it('zeigt einen Wiedergabefehler an', () => {
    state().setPlaybackError('Datei fehlt');
    render(<PlayerBar />);
    expect(screen.getByRole('alert').textContent).toBe('Datei fehlt');
  });

  it('öffnet die Warteschlange', () => {
    let opened = false;
    render(<><PlayerBar onOpenQueue={() => (opened = true)} /><AlbumDetailHost /></>);
    fireEvent.click(screen.getByLabelText('Warteschlange öffnen'));
    expect(opened).toBe(true);
  });
});

describe('QueueView', () => {
  it('zeigt den leeren Zustand', () => {
    render(<QueueView />);
    expect(screen.getByText(/Die Warteschlange ist leer/)).toBeTruthy();
  });

  it('entfernt Einträge und leert die Warteschlange', () => {
    useCodaStore.setState({ queue: ['b', 'c'] });
    render(<QueueView />);
    fireEvent.click(screen.getByLabelText('Titel b aus Warteschlange entfernen'));
    expect(state().queue).toEqual(['c']);
    fireEvent.click(screen.getByRole('button', { name: 'Warteschlange leeren' }));
    expect(state().queue).toEqual([]);
  });

  it('spielt einen Eintrag sofort und nimmt ihn aus der Warteschlange', () => {
    useCodaStore.setState({ queue: ['b', 'c'] });
    render(<QueueView />);
    fireEvent.click(screen.getByLabelText('Titel c jetzt abspielen'));
    expect(state().currentTrack?.id).toBe('c');
    expect(state().queue).toEqual(['b']);
  });
});

describe('TrackTable', () => {
  it('startet einen Titel mit der sichtbaren Liste als Kontext', () => {
    render(<TrackTable tracks={[a, b, c]} title="Test" />);
    fireEvent.click(screen.getByLabelText('Abspielen: Titel b von Artist b'));
    expect(state().currentTrack?.id).toBe('b');
    expect(state().contextIds).toEqual(['a', 'b', 'c']);
  });

  it('startet den aktuellen Titel von vorn, wenn er am Ende steht, und setzt den Kontext', () => {
    state().play(a, []);
    state().pause();
    state().seek(a.durationSec);
    render(<TrackTable tracks={[a, b]} title="Test" />);
    fireEvent.click(screen.getByLabelText('Abspielen: Titel a von Artist a'));
    expect(state().isPlaying).toBe(true);
    expect(state().progressSec).toBe(0);
    expect(state().contextIds).toEqual(['a', 'b']);
  });

  it('pausiert den laufenden Titel per Klick', () => {
    state().play(a, ['a']);
    render(<TrackTable tracks={[a]} title="Test" />);
    fireEvent.click(screen.getByLabelText('Pausieren: Titel a von Artist a'));
    expect(state().isPlaying).toBe(false);
  });

  it('reiht Titel über die Zeilenaktion ein, ohne die Wiedergabe zu starten', () => {
    render(<TrackTable tracks={[a, b]} title="Test" />);
    fireEvent.click(screen.getByLabelText('Titel a zur Warteschlange hinzufügen'));
    expect(state().queue).toEqual(['a']);
    expect(state().currentTrack).toBeNull();
  });

  it('filtert per Suche', () => {
    render(<TrackTable tracks={[a, b]} title="Test" />);
    // Die Suche steht global in der Kopfzeile und wirkt über den Store (siehe GlobalSearch.test.tsx).
    act(() => state().setSearchQuery('Titel b'));
    expect(screen.queryByLabelText('Abspielen: Titel a von Artist a')).toBeNull();
    expect(screen.getByLabelText('Abspielen: Titel b von Artist b')).toBeTruthy();
  });

  it('zeigt einen Leertext', () => {
    render(<TrackTable tracks={[]} title="Test" emptyText="Nichts da" />);
    expect(screen.getByText('Nichts da')).toBeTruthy();
  });
});

describe('AddToPlaylistMenu', () => {
  it('fügt einen Titel einer bestehenden Playlist hinzu', () => {
    const id = state().createPlaylist('Mix');
    render(<AddToPlaylistMenu track={a} />);
    fireEvent.click(screen.getByLabelText('Titel a zu Playlist hinzufügen'));
    fireEvent.click(screen.getByText('Mix'));
    expect(state().playlists.find((p) => p.id === id)?.trackIds).toEqual(['a']);
  });

  it('legt eine neue Playlist an und fügt den Titel hinzu', () => {
    render(<AddToPlaylistMenu track={a} />);
    fireEvent.click(screen.getByLabelText('Titel a zu Playlist hinzufügen'));
    fireEvent.change(screen.getByPlaceholderText('Neue Playlist …'), { target: { value: 'Neu' } });
    fireEvent.click(screen.getByText('Neu', { selector: 'button' }));
    expect(state().playlists[0]).toMatchObject({ name: 'Neu', trackIds: ['a'] });
  });

  it('schließt mit Escape', () => {
    render(<AddToPlaylistMenu track={a} />);
    fireEvent.click(screen.getByLabelText('Titel a zu Playlist hinzufügen'));
    expect(screen.getByRole('group')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('group')).toBeNull();
  });
});

describe('coverGradient', () => {
  it('ist deterministisch und unterscheidet aufeinanderfolgende IDs', async () => {
    const { coverGradient } = await import('./TrackTable');
    expect(coverGradient('trk-001')).toBe(coverGradient('trk-001'));
    const gradients = new Set(['trk-001', 'trk-002', 'trk-003', 'trk-004', 'trk-005'].map(coverGradient));
    expect(gradients.size).toBe(5);
  });
});
