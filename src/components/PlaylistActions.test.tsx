import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { useNavStore } from '../store/useNavStore';
import { useNoticeStore } from '../store/useNoticeStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { AlbumDetailHost } from './AlbumDetail';
import { NoticeHost } from './NoticeHost';

const state = () => useCodaStore.getState();
const nav = () => useNavStore.getState();
const writeText = vi.fn(async () => undefined);

let playlistId = '';

beforeEach(() => {
  useProfileStore.getState().setLocale('de');
  document.body.innerHTML = '';
  resetStore([makeTrack('c', { durationSec: 180 }), makeTrack('a', { durationSec: 180 }), makeTrack('b', { durationSec: 180 })]);
  playlistId = state().createPlaylist('D&B', 'Schnelle Beats');
  state().addTracksToPlaylist(playlistId, ['c', 'a', 'b']);
  useNavStore.setState({ album: null });
  useNoticeStore.setState({ message: null });
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  window.confirm = vi.fn(() => true);
});

afterEach(() => vi.restoreAllMocks());

const open = (id = playlistId) => {
  const view = render(
    <>
      <AlbumDetailHost />
      <NoticeHost />
    </>,
  );
  act(() => nav().openPlaylist(id));
  return view;
};
const dialog = () => screen.getByRole('dialog', { name: /./ });
const front = () => within(dialog().querySelector('[data-face="front"]') as HTMLElement);

describe('Playlist-Detail wie ein Album bedienen', () => {
  it('Abspielen startet die Playlist in ihrer Reihenfolge, Warteschlange nimmt alle Titel auf', () => {
    open();
    fireEvent.click(front().getByRole('button', { name: 'Abspielen' }));
    expect(state().currentTrack?.id).toBe('c');
    expect(state().contextIds).toEqual(['c', 'a', 'b']);
    fireEvent.click(front().getByRole('button', { name: 'Zur Warteschlange' }));
    expect(state().queue).toEqual(['c', 'a', 'b']);
    expect(screen.getAllByRole('status').some((node) => node.textContent?.includes('3 Titel zur Warteschlange hinzugefügt'))).toBe(true);
  });

  it('Zufällig spielt eine gemischte Reihenfolge derselben Titel', () => {
    open();
    fireEvent.click(front().getByRole('button', { name: 'Zufällig' }));
    expect([...state().contextIds].sort()).toEqual(['a', 'b', 'c']);
  });

  it('nach Abspielen der Playlist folgt jeder Titel automatisch dem nächsten (Ende eines Titels)', () => {
    open();
    fireEvent.click(front().getByRole('button', { name: 'Abspielen' }));
    expect(state().currentTrack?.id).toBe('c');
    expect(state().next(true)).toBe(true);
    expect(state().currentTrack?.id).toBe('a');
    expect(state().next(true)).toBe(true);
    expect(state().currentTrack?.id).toBe('b');
    expect(state().next(true)).toBe(false); // Ende ohne Wiederholen
  });

  it('ein Klick auf eine Zeile der Rückseite spielt ab diesem Titel in Playlist-Reihenfolge (nicht in Albumreihenfolge)', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Titelliste (Rückseite)' }));
    fireEvent.click(screen.getByText('Titel a'));
    expect(state().currentTrack?.id).toBe('a');
    expect(state().contextIds).toEqual(['c', 'a', 'b']);
  });

  it('die Aktionszeile hat kein Like, kein Regal und kein "Zu Playlist hinzufügen" (Playlists haben keine Alben-Likes)', () => {
    open();
    const actions = front().getByRole('group', { name: 'Aktionen für die Playlist' });
    expect(within(actions).queryByRole('button', { name: /Lieblingsalben/ })).toBeNull();
    expect(within(actions).queryByRole('button', { name: /Regal/ })).toBeNull();
    expect(within(actions).queryByRole('button', { name: /Playlist hinzufügen/ })).toBeNull();
    expect(within(actions).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim())).toEqual([
      'Abspielen',
      'Zufällig',
      'Zur Warteschlange',
      'Fehlende Titel auf die Wunschliste',
      'Playlist D&B teilen',
    ]);
  });

  it('Bearbeiten, Cover ändern und Löschen stehen im 3-Punkte-Menü; ohne Ordner gibt es kein "In Ordner verschieben"', () => {
    open();
    expect(screen.queryByRole('button', { name: 'Löschen' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Aktionen für Playlist D&B' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent?.trim())).toEqual([
      'Playlist bearbeiten',
      'Cover ändern',
      'Fehlende Titel auf die Wunschliste',
      'Als CSV exportieren',
      'Löschen',
    ]);
  });

  it('mit Ordnern bietet das Menü "In Ordner verschieben"; die Maske verschiebt (Wurzel = ohne Ordner)', () => {
    const folderId = state().createFolder('Sommer');
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Aktionen für Playlist D&B' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent?.trim())).toContain('In Ordner verschieben');
    fireEvent.click(screen.getByRole('menuitem', { name: 'In Ordner verschieben' }));
    const list = screen.getByRole('list', { name: 'Ordner wählen' });
    expect((within(list).getByRole('button', { name: /Wurzel/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(list).getByRole('button', { name: 'Sommer' }));
    expect(state().playlists.find((p) => p.id === playlistId)?.folderId).toBe(folderId);
    expect(screen.queryByRole('list', { name: 'Ordner wählen' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'D&B' })).toBeTruthy(); // die Detailansicht bleibt offen
  });

  it('Löschen fragt nach, löscht die Playlist samt eigenem Cover und schließt die Ansicht; Titel bleiben', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Aktionen für Playlist D&B' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Löschen' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('D&B'));
    expect(state().playlists).toHaveLength(0);
    expect(state().tracks).toHaveLength(3);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Löschen abgebrochen ändert nichts', () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Aktionen für Playlist D&B' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Löschen' }));
    expect(state().playlists).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'D&B' })).toBeTruthy();
  });
});

describe('Playlist-Detail: Teilen', () => {
  it('teilt Name und Anzahl der Titel als Text mit Zeilenumbruch (kein Link) und meldet es', async () => {
    open();
    fireEvent.click(front().getByRole('button', { name: 'Playlist D&B teilen' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('D&B\n3 Titel'));
    expect(String((writeText.mock.calls as unknown as string[][])[0][0])).not.toMatch(/https?:/);
    await waitFor(() => expect(screen.getByText('In die Zwischenablage kopiert')).toBeTruthy());
  });

  it('eine leere Playlist wird mit "0 Titel" geteilt', async () => {
    const empty = state().createPlaylist('Leer');
    open(empty);
    fireEvent.click(front().getByRole('button', { name: 'Playlist Leer teilen' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Leer\n0 Titel'));
  });

  it('die Lieblingslieder werden unter ihrem Anzeigenamen geteilt', async () => {
    state().toggleLike('a');
    open(state().favoritesPlaylistId!);
    fireEvent.click(front().getByRole('button', { name: 'Playlist Lieblingslieder teilen' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Lieblingslieder\n1 Titel'));
  });
});

describe('Playlist-Detail: Vorderseite', () => {
  it('zeigt Titel, Beschreibung, Anzahl, Gesamtdauer und die Herkunft "Eigene Playlist"', () => {
    open();
    expect(dialog().getAttribute('aria-label')).toBe('D&B');
    expect(front().getByRole('heading', { level: 2, name: 'D&B' })).toBeTruthy();
    expect(front().getByText('Schnelle Beats')).toBeTruthy();
    expect(front().getByText('3 Titel · 9 Min.')).toBeTruthy();
    expect(front().getByTestId('playlist-origin').textContent).toBe('Eigene Playlist');
    expect(front().queryByTestId('favorites-star')).toBeNull();
  });

  it('eine Spotify-Playlist trägt nur das Spotify-Badge; der Sync-Hinweis steht in den Einstellungen', () => {
    const { playlistId: id } = state().upsertMirroredPlaylist({ source: 'spotify', externalId: 'x', name: 'Mix', trackIds: ['a'] });
    open(id);
    expect(front().getByTestId('playlist-origin').textContent).toContain('Spotify');
    expect(front().getByTestId('playlist-origin').textContent).not.toContain('Sync');
  });

  it('die Lieblingslieder zeigen den Stern am Titel', () => {
    state().toggleLike('a');
    open(state().favoritesPlaylistId!);
    expect(front().getByRole('heading', { level: 2, name: /Lieblingslieder/ })).toBeTruthy();
    expect(front().getByTestId('favorites-star')).toBeTruthy();
  });

  it('verschwindet die Playlist (anderswo gelöscht), schließt sich die Ansicht', () => {
    open();
    act(() => state().removePlaylist(playlistId));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(nav().album).toBeNull();
  });
});
