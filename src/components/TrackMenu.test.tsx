import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { AppNavigationProvider } from './AppNavigation';
import { QueueView } from './QueueView';
import { TrackTable } from './TrackTable';

const state = () => useCodaStore.getState();

const lied = makeTrack('l1', { title: 'Lied Eins', artist: 'Lena Marrow', album: 'Nachtfahrt', trackNumber: 1 });
const lied2 = makeTrack('l2', { title: 'Lied Zwei', artist: 'Lena Marrow', album: 'Nachtfahrt', trackNumber: 2 });
const ohneAlbum = makeTrack('s1', { title: 'Einzeltitel', artist: 'Tom', album: '' });
const ohneKuenstler = makeTrack('k1', { title: 'Namenlos', artist: '', album: 'Rest' });
const nichts = makeTrack('n1', { title: 'Nirgends', artist: '', album: '' });
const tracks = [lied, lied2, ohneAlbum, ohneKuenstler, nichts];

const goTo = (name: string) => fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name }));
const menuButton = (title: string) => screen.getByRole('button', { name: `Weitere Aktionen für ${title}` });
const openMenu = (title: string) => {
  fireEvent.click(menuButton(title));
  return screen.getByRole('menu', { name: `Aktionen für ${title}` });
};
// Sprungziele: "Zur Warteschlange" (unter `sm`, bzw. auf der Album-Rückseite), "Metadaten bearbeiten" (Album-Rückseite)
// und "Teilen" (überall) gehören nicht dazu.
const NOT_TARGETS = ['Zur Warteschlange', 'Metadaten bearbeiten', 'Zu Playlist hinzufügen', 'Auf die Wunschliste', 'Teilen'];
const itemNames = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole('menuitem')
    .map((i) => i.textContent)
    .filter((name) => !NOT_TARGETS.includes(name ?? ''));

/** Die Kollektion startet mit Alben; die Titelmenüs der Zeilen stehen im Titel-Modus. */
const renderApp = () => {
  render(<App />);
  fireEvent.click(within(screen.getByRole('group', { name: 'Ansicht der Kollektion' })).getByRole('button', { name: 'Titel' }));
};

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore(tracks);
  document.body.innerHTML = '';
});

describe('Titelmenü: Ziele', () => {
  it('bietet "Zum Album" und "Zum Künstler"; Titel ohne Album, ohne Künstler oder ohne beides bekommen nur das Mögliche', () => {
    renderApp();
    expect(itemNames(openMenu('Lied Eins'))).toEqual(['Zum Album', 'Zum Künstler']);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(itemNames(openMenu('Einzeltitel'))).toEqual(['Zum Künstler']); // "Ohne Album" ist kein Ziel
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(itemNames(openMenu('Namenlos'))).toEqual(['Zum Album']);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    // Kein Sprungziel: das Menü enthält nur "Zur Warteschlange" (unter `sm`), "Zu Playlist hinzufügen" und "Teilen".
    fireEvent.click(menuButton('Nirgends'));
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'Zur Warteschlange',
      'Zu Playlist hinzufügen',
      'Teilen',
    ]);
  });

  it('"Zur Warteschlange" im Menü (schmale Bildschirme) hängt den Titel an', () => {
    renderApp();
    fireEvent.click(within(openMenu('Lied Eins')).getByRole('menuitem', { name: 'Zur Warteschlange' }));
    expect(state().queue).toEqual(['l1']);
  });

  it('"Zum Album" öffnet die Albumansicht des Titels, ohne den Titel abzuspielen', () => {
    renderApp();
    fireEvent.click(within(openMenu('Lied Eins')).getByRole('menuitem', { name: 'Zum Album' }));
    expect(screen.getByRole('dialog', { name: 'Nachtfahrt' })).toBeTruthy();
    expect(state().currentTrack).toBeNull();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('"Zum Künstler" wechselt zur Künstlerseite, ohne den Titel abzuspielen', () => {
    renderApp();
    fireEvent.click(within(openMenu('Einzeltitel')).getByRole('menuitem', { name: 'Zum Künstler' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Tom' })).toBeTruthy();
    expect(state().currentTrack).toBeNull();
  });

  it('ein Klick auf den Titel selbst spielt weiter ab (unverändert)', () => {
    renderApp();
    fireEvent.click(screen.getByText('Lied Eins'));
    expect(state().currentTrack?.id).toBe('l1');
  });

  it('ein Klick auf den Menüknopf und in das Menü spielt den Titel nicht ab', () => {
    renderApp();
    fireEvent.click(menuButton('Lied Zwei'));
    fireEvent.click(screen.getByRole('menu'));
    expect(state().currentTrack).toBeNull();
  });

  it('ohne Navigation (isolierte Tabelle) enthält das Titelmenü nur "Teilen" (und "Zur Warteschlange" unter `sm`); die übrigen Aktionen bleiben', () => {
    render(<TrackTable tracks={tracks} title="Liste" />);
    fireEvent.click(screen.getAllByRole('button', { name: /Weitere Aktionen/ })[0]);
    expect(itemNames(screen.getByRole('menu'))).toEqual([]);
    expect(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Teilen' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /zur Warteschlange hinzufügen/ }).length).toBeGreaterThan(0);
  });

  it('meldet Album- und Künstlerschlüssel an die bereitgestellte Navigation', () => {
    const openAlbum = vi.fn();
    const openArtist = vi.fn();
    render(
      <AppNavigationProvider value={{ openAlbum, openArtist }}>
        <TrackTable tracks={[lied]} title="Liste" />
      </AppNavigationProvider>,
    );
    fireEvent.click(within(openMenu('Lied Eins')).getByRole('menuitem', { name: 'Zum Album' }));
    expect(openAlbum).toHaveBeenCalledWith(expect.stringContaining('nachtfahrt'), menuButton('Lied Eins'));
    fireEvent.click(within(openMenu('Lied Eins')).getByRole('menuitem', { name: 'Zum Künstler' }));
    expect(openArtist).toHaveBeenCalledWith('lena marrow');
  });
});

describe('Titelmenü: Tastatur und Fokus', () => {
  it('Pfeil nach unten öffnet und fokussiert den ersten Punkt; Pfeile, Pos1 und Ende bewegen den Fokus im Kreis', () => {
    renderApp();
    const button = menuButton('Lied Eins');
    button.focus();
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    const menu = screen.getByRole('menu');
    // Album, Künstler, (nur unter `sm` sichtbar) Warteschlange, Zu Playlist hinzufügen, Wunschliste und Teilen
    const [album, artist, queue, playlist, wish, share] = within(menu).getAllByRole('menuitem');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(album);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(artist);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(queue);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(playlist);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(wish);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(share);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(album); // im Kreis
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(share);
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(document.activeElement).toBe(album);
    fireEvent.keyDown(menu, { key: 'End' });
    expect(document.activeElement).toBe(share);
  });

  it('Pfeil nach oben öffnet mit dem letzten Punkt im Fokus', () => {
    renderApp();
    const button = menuButton('Lied Eins');
    fireEvent.keyDown(button, { key: 'ArrowUp' });
    const entries = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(document.activeElement).toBe(entries[entries.length - 1]);
  });

  it('Escape schließt nur das Menü und gibt den Fokus an den Knopf zurück', () => {
    renderApp();
    const button = menuButton('Lied Eins');
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('Tab schließt das Menü und gibt den Fokus an den Knopf zurück', () => {
    renderApp();
    const button = menuButton('Lied Eins');
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('ein Klick außerhalb schließt das Menü; ein zweiter Klick auf den Knopf schließt es ebenfalls', () => {
    renderApp();
    fireEvent.click(menuButton('Lied Eins'));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(menuButton('Lied Eins'));
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.click(menuButton('Lied Eins'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('nach "Zum Album" bekommt der Auslöser (Menüknopf) den Fokus zurück, wenn die Albumansicht schließt', () => {
    renderApp();
    const button = menuButton('Lied Eins');
    fireEvent.click(within(openMenu('Lied Eins')).getByRole('menuitem', { name: 'Zum Album' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Nachtfahrt' })).getByRole('button', { name: 'Dialog schließen' }));
    expect(document.activeElement).toBe(button);
  });
});

describe('Titelmenü in allen Titellisten', () => {
  it('Playlist: Menü je Titel neben den bestehenden Aktionen', () => {
    const id = state().createPlaylist('Mix');
    state().addTracksToPlaylist(id, ['l1', 's1']);
    renderApp();
    goTo('Playlists');
    fireEvent.click(screen.getAllByRole('button', { name: /^Mix/ })[0]);
    // Die Playlist öffnet als Dialog wie ein Album: Entfernen steht neben dem Menü, Warteschlange und Metadaten im Menü.
    expect(screen.getByRole('dialog', { name: 'Mix' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Titelliste (Rückseite)' }));
    expect(screen.getByRole('button', { name: 'Lied Eins aus Playlist entfernen' })).toBeTruthy();
    const menu = openMenu('Lied Eins');
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Zum Album',
      'Zum Künstler',
      'Zur Warteschlange',
      'Metadaten bearbeiten',
      'Zu Playlist hinzufügen',
      'Auf die Wunschliste',
      'Teilen',
    ]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Zum Album' }));
    expect(screen.getByRole('dialog', { name: 'Nachtfahrt' })).toBeTruthy();
  });

  it('Künstlerseite und Kollektion/Alle: Menü in der Titelliste', () => {
    renderApp();
    fireEvent.click(within(openMenu('Lied Eins')).getByRole('menuitem', { name: 'Zum Künstler' }));
    // Auf der Künstlerseite zeigt die Titelliste das Menü weiter
    expect(itemNames(openMenu('Lied Zwei'))).toEqual(['Zum Album', 'Zum Künstler']);
  });

  it('Warteschlange: Menü bei "Jetzt läuft" und bei jedem eingereihten Titel', () => {
    state().play(lied, ['l1']);
    state().addToQueue('s1');
    state().addToQueue('l2');
    render(<QueueView />, {
      wrapper: ({ children }) => (
        <AppNavigationProvider value={{ openAlbum: vi.fn(), openArtist: vi.fn() }}>{children}</AppNavigationProvider>
      ),
    });
    expect(menuButton('Lied Eins')).toBeTruthy(); // Jetzt läuft
    expect(menuButton('Einzeltitel')).toBeTruthy();
    expect(menuButton('Lied Zwei')).toBeTruthy();
    expect(itemNames(openMenu('Einzeltitel'))).toEqual(['Zum Künstler']);
  });

  it('Warteschlange in der App: "Zum Album" öffnet die Albumansicht', () => {
    state().addToQueue('l2');
    renderApp();
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: /Warteschlange/ }));
    fireEvent.click(within(openMenu('Lied Zwei')).getByRole('menuitem', { name: 'Zum Album' }));
    expect(screen.getByRole('dialog', { name: 'Nachtfahrt' })).toBeTruthy();
  });

  it('Home-Suche: jedes Titel-Ergebnis hat das Menü, der Sprung schließt das Ergebnisfenster', async () => {
    vi.useFakeTimers();
    try {
      renderApp();
      goTo('Home');
      const input = screen.getByLabelText('Alles durchsuchen');
      fireEvent.change(input, { target: { value: 'Lied Eins' } });
      act(() => {
        vi.advanceTimersByTime(500);
      });
      const popup = screen.getByRole('listbox');
      const inPopup = within(popup).getByRole('button', { name: 'Weitere Aktionen für Lied Eins' });
      fireEvent.click(inPopup);
      fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Zum Künstler' }));
      expect(screen.getByRole('heading', { level: 2, name: 'Lena Marrow' })).toBeTruthy();
      expect(state().currentTrack).toBeNull(); // wurde nicht abgespielt
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Album-Detail: Titelmenü auf der Rückseite', () => {
  const openBack = () => {
    renderApp();
    fireEvent.click(within(openMenu('Lied Eins')).getByRole('menuitem', { name: 'Zum Album' }));
    const dialog = screen.getByRole('dialog', { name: 'Nachtfahrt' });
    fireEvent.click(within(dialog).getByRole('button', { name: /Titelliste \(Rückseite\)/ }));
    return dialog;
  };

  it('"Zum Album" entfällt, "Zum Künstler" bleibt und schließt die Albumansicht', () => {
    const dialog = openBack();
    const button = within(dialog).getByRole('button', { name: 'Weitere Aktionen für Lied Zwei' });
    fireEvent.click(button);
    expect(itemNames(screen.getByRole('menu'))).toEqual(['Zum Künstler']);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Zum Künstler' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Lena Marrow' })).toBeTruthy();
  });

  it('Escape im Menü schließt nur das Menü, nicht die Albumansicht', () => {
    const dialog = openBack();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Weitere Aktionen für Lied Zwei' }));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Nachtfahrt' })).toBeTruthy();
  });

  it('ein Klick in das Menü spielt den Titel der Zeile nicht ab', () => {
    const dialog = openBack();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Weitere Aktionen für Lied Zwei' }));
    fireEvent.click(screen.getByRole('menu'));
    expect(state().currentTrack).toBeNull();
  });
});
