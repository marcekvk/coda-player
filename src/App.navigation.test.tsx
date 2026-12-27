import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { PROFILE_STORAGE_KEY } from './profile/profile';
import { useProfileStore } from './profile/useProfileStore';
import { useCodaStore } from './store/useCodaStore';
import { makeTrack, resetStore } from './test/fixtures';

const enrichArtist = vi.hoisted(() => vi.fn());
vi.mock('./enrich/artistEnrichment', () => ({ enrichArtist }));
const importLocalFiles = vi.hoisted(() => vi.fn());
vi.mock('./adapters/localImport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./adapters/localImport')>()),
  importLocalFiles,
}));

const state = () => useCodaStore.getState();
const nav = () => within(screen.getByRole('navigation'));
const goTo = (name: string | RegExp) => fireEvent.click(nav().getByRole('button', { name }));
const headerElement = () => screen.getByTestId('app-header');
const header = () => within(headerElement());
const searchFields = () => [...screen.queryAllByRole('searchbox'), ...screen.queryAllByRole('combobox')];

const tracks = [
  makeTrack('1', { title: 'Where Is The Love', artist: 'Black Eyed Peas', album: 'Elephunk' }),
  makeTrack('2', { title: 'Pump It', artist: 'Black Eyed Peas', album: 'Monkey Business' }),
  makeTrack('3', { title: 'Hello', artist: 'Adele', album: '25' }),
  makeTrack('4', { title: 'Café del Mar', artist: 'Energy 52', album: '' }),
];

beforeEach(() => {
  resetStore(tracks);
  enrichArtist.mockReset();
  enrichArtist.mockResolvedValue({ status: 'missing', fromCache: false });
  importLocalFiles.mockReset();
  importLocalFiles.mockResolvedValue({ added: 1, failed: [] });
  document.body.innerHTML = '';
});
afterEach(() => vi.restoreAllMocks());

const typeIn = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const rowTitles = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map((row) => row.textContent ?? '');

describe('Kopfzeile', () => {
  it('hat auf jeder Ansicht genau EIN Suchfeld, in der Kopfzeile', () => {
    render(<App />);
    for (const view of ['Home', 'Kollektion', 'Künstler', 'Playlists', 'Warteschlange']) {
      goTo(view);
      expect(searchFields(), view).toHaveLength(1);
      expect(headerElement().contains(searchFields()[0]), view).toBe(true);
      expect(screen.queryByLabelText('Name der neuen Playlist'), view).toBeNull();
    }
    // Beide Modi der Kollektion
    goTo('Kollektion');
    for (const mode of ['Alben', 'Titel']) {
      fireEvent.click(within(screen.getByRole('group', { name: 'Ansicht der Kollektion' })).getByRole('button', { name: mode }));
      expect(searchFields(), mode).toHaveLength(1);
    }
  });

  it('der Text-Knopf „Track hinzufügen“ ist weg; rechts stehen nur Erscheinungsbild und +-Knopf (kein „Lokale Dateien“-Knopf mehr)', () => {
    render(<App />);
    expect(screen.queryByRole('button', { name: /Track hinzufügen/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lokale Dateien' })).toBeNull();
    const add = header().getByRole('button', { name: 'Hinzufügen' });
    const theme = header().getByRole('button', { name: /^Erscheinungsbild/ });
    const search = header().getByRole('searchbox');
    expect(search.compareDocumentPosition(theme) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(theme.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Genau ein Datei-Eingabefeld (kein doppelter Zugang), unsichtbar.
    const inputs = document.querySelectorAll('input[type="file"]');
    expect(inputs).toHaveLength(1);
    expect(inputs[0].className).toContain('hidden');
  });

  it('der Tauri-Ziehstreifen und die Seitenleiste bleiben unberührt (Kopfzeile ist Teil von main)', () => {
    render(<App />);
    expect(screen.getByRole('main').contains(headerElement())).toBe(true);
  });
});

const artistInList = (name: string) =>
  within(screen.getByRole('list', { name: 'Künstlerliste' })).getByRole('button', { name: `Künstler ${name} öffnen` });

describe('Navigation', () => {
  it('heißt Home, Kollektion, Playlists, Künstler, Warteschlange; das Zahnrad für die Einstellungen steht zuletzt', () => {
    render(<App />);
    expect(nav().getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
      'Home',
      'Kollektion',
      'Playlists',
      'Künstler',
      'Wunschliste',
      'Warteschlange',
      'Einstellungen',
    ]);
    goTo('Home');
    expect(screen.getByRole('heading', { level: 2, name: 'Home' })).toBeTruthy();
    goTo('Kollektion');
    expect(screen.getByRole('heading', { level: 2, name: 'Kollektion' })).toBeTruthy();
  });

  it('Einklappen speichert im Profil und wirkt auf die Seitenleiste', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Seitenleiste' }));
    expect(document.querySelector('aside')?.getAttribute('data-collapsed')).toBe('true');
    expect(JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? '{}')).toMatchObject({ displayName: '', sidebarCollapsed: true });
  });

  it('der gespeicherte Zustand gilt beim nächsten Start', () => {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify({ displayName: '', sidebarCollapsed: true }));
    act(() => useProfileStore.getState().reload());
    render(<App />);
    expect(document.querySelector('aside')?.getAttribute('data-collapsed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Seitenleiste' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('ein Klick auf „Künstler“ führt immer zur Liste zurück', () => {
    render(<App />);
    goTo('Künstler');
    fireEvent.click(artistInList('Adele'));
    expect(screen.getByRole('heading', { level: 2, name: 'Adele' })).toBeTruthy();
    goTo('Künstler');
    expect(screen.getByRole('list', { name: 'Künstlerliste' })).toBeTruthy();
  });
});

describe('Suche je Ansicht', () => {
  it('Kollektion/Titel: filtert die Titelliste (normalisiert, ohne Akzente)', async () => {
    render(<App />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Ansicht der Kollektion' })).getByRole('button', { name: 'Titel' }));
    typeIn('Titel durchsuchen', 'CAFE');
    await waitFor(() => expect(rowTitles()).toHaveLength(1));
    expect(rowTitles()[0]).toContain('Café del Mar');
  });

  it('Kollektion: Umschalter Alben / Titel, die Suche wirkt auf den gewählten Typ und bleibt beim Wechsel', async () => {
    render(<App />);
    const toggle = () => within(screen.getByRole('group', { name: 'Ansicht der Kollektion' }));
    expect(toggle().getAllByRole('button').map((b) => b.textContent)).toEqual(['Alben', 'Titel']);

    fireEvent.click(toggle().getByRole('button', { name: 'Titel' }));
    typeIn('Titel durchsuchen', 'peas');
    await waitFor(() => expect(rowTitles()).toHaveLength(2));

    fireEvent.click(toggle().getByRole('button', { name: 'Alben' }));
    expect((screen.getByLabelText('Alben durchsuchen') as HTMLInputElement).value).toBe('peas');
    const albumButtons = () => screen.getAllByRole('button', { name: /^Album .* öffnen$/ }).map((b) => b.getAttribute('aria-label'));
    expect(albumButtons().sort()).toEqual(['Album Elephunk von Black Eyed Peas öffnen', 'Album Monkey Business von Black Eyed Peas öffnen']);

    expect(toggle().getByRole('button', { name: 'Alben' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('Playlists: nur Playlists (Name und Beschreibung)', async () => {
    state().createPlaylist('Strandmix', 'Sommer');
    state().createPlaylist('Alltag', 'Peas und Reis');
    state().createPlaylist('Training');
    render(<App />);
    goTo('Playlists');
    typeIn('Playlists durchsuchen', 'sommer');
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Alltag/ })).toBeNull());
    expect(screen.getByRole('button', { name: /^Strandmix(?! in)/ })).toBeTruthy();
    typeIn('Playlists durchsuchen', 'reis');
    await waitFor(() => expect(screen.getByRole('button', { name: /^Alltag/ })).toBeTruthy());
    expect(screen.queryByRole('button', { name: /^Strandmix/ })).toBeNull();
    // Titel werden hier nicht durchsucht
    typeIn('Playlists durchsuchen', 'Hello');
    await waitFor(() => expect(screen.getByText('Keine Playlists in dieser Auswahl.')).toBeTruthy());
  });

  it('Künstler: nur Künstlernamen', async () => {
    render(<App />);
    goTo('Künstler');
    typeIn('Künstler durchsuchen', 'adele');
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Künstlerliste' })).getAllByRole('listitem')).toHaveLength(1));
    typeIn('Künstler durchsuchen', 'Elephunk'); // Albumname: kein Künstler
    await waitFor(() => expect(screen.getByText('Keine Künstler gefunden.')).toBeTruthy());
  });

  it('Warteschlange: nur Titel in der Warteschlange', async () => {
    state().addToQueue('1');
    state().addToQueue('3');
    render(<App />);
    goTo(/^Warteschlange/);
    expect(screen.getByText('Where Is The Love')).toBeTruthy();
    typeIn('Warteschlange durchsuchen', 'adele');
    await waitFor(() => expect(screen.queryByText('Where Is The Love')).toBeNull());
    expect(screen.getByText('Hello')).toBeTruthy();
    typeIn('Warteschlange durchsuchen', 'pump'); // vorhanden in der Kollektion, aber nicht in der Warteschlange
    await waitFor(() => expect(screen.getByText('Keine Titel in der Warteschlange passen zur Suche.')).toBeTruthy());
  });

  it('der Wechsel der Ansicht leert die Suche', async () => {
    render(<App />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Ansicht der Kollektion' })).getByRole('button', { name: 'Titel' }));
    typeIn('Titel durchsuchen', 'peas');
    await waitFor(() => expect(state().searchQuery).toBe('peas'));
    goTo('Künstler');
    expect((screen.getByLabelText('Künstler durchsuchen') as HTMLInputElement).value).toBe('');
    expect(state().searchQuery).toBe('');
  });

  it('eine geöffnete Playlist ist ein Dialog über der Ansicht (wie ein Album); die Suche bleibt bei den Playlists', () => {
    const id = state().createPlaylist('Mix');
    state().addTrackToPlaylist(id, '1');
    state().addTrackToPlaylist(id, '3');
    render(<App />);
    goTo('Playlists');
    fireEvent.click(within(screen.getByRole('list', { name: 'Playlist-Kacheln' })).getByRole('button', { name: /^Mix(?! in)/ }));
    expect(screen.getByRole('dialog', { name: 'Mix' })).toBeTruthy();
    expect(screen.getByLabelText('Playlists durchsuchen')).toBeTruthy();
    expect(nav().getByRole('button', { name: 'Playlists' }).getAttribute('aria-current')).toBe('page');
  });

  describe('Home: globale Suche', () => {
    const search = async (value: string) => {
      goTo('Home');
      typeIn('Alles durchsuchen', value);
      await screen.findByRole('listbox', { name: 'Suchergebnisse' });
      await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0));
    };

    it('liefert gruppierte Treffer aus Titeln, Alben, Künstlern und Playlists', async () => {
      state().createPlaylist('Peas Party');
      render(<App />);
      await search('peas');
      const groups = within(screen.getByRole('listbox')).getAllByRole('group');
      expect(groups.map((g) => g.firstElementChild?.textContent)).toEqual(['Titel', 'Alben', 'Künstler', 'Playlists']);
    });

    it('Titel abspielen', async () => {
      render(<App />);
      await search('pump');
      fireEvent.click(screen.getByRole('option', { name: /Pump It/ }));
      expect(state().currentTrack?.id).toBe('2');
    });

    it('Album öffnen', async () => {
      render(<App />);
      await search('elephunk');
      fireEvent.click(screen.getByRole('option', { name: /Elephunk/ }));
      expect(screen.getByRole('dialog', { name: 'Elephunk' })).toBeTruthy();
    });

    it('Künstler öffnen: wechselt zur Künstlerseite', async () => {
      render(<App />);
      await search('adele');
      fireEvent.click(screen.getByRole('option', { name: /^Adele\s*Künstler öffnen/ }));
      expect(screen.getByRole('heading', { level: 2, name: 'Adele' })).toBeTruthy();
      expect(nav().getByRole('button', { name: 'Künstler' }).getAttribute('aria-current')).toBe('page');
    });

    it('Playlist öffnen: öffnet die Detailansicht wie bei einem Album, ohne die Ansicht zu wechseln', async () => {
      state().createPlaylist('Peas Party');
      render(<App />);
      await search('party');
      fireEvent.click(screen.getByRole('option', { name: /Peas Party/ }));
      expect(screen.getByRole('dialog', { name: 'Peas Party' })).toBeTruthy();
      expect(nav().getByRole('button', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
    });

    it('Tastatur: Pfeil nach unten, Enter öffnet; Escape leert', async () => {
      render(<App />);
      await search('adele');
      const input = screen.getByRole('combobox');
      fireEvent.keyDown(input, { key: 'Escape' });
      expect((input as HTMLInputElement).value).toBe('');
      typeIn('Alles durchsuchen', 'hello');
      await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0));
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(state().currentTrack?.id).toBe('3');
    });

    it('die Quellenfilter der Kollektion gelten hier nicht und der Store-Filter bleibt leer', async () => {
      render(<App />);
      await search('peas');
      expect(state().searchQuery).toBe('');
    });
  });
});

describe('+-Menü: alle Wege', () => {
  const openMenu = () => fireEvent.click(header().getByRole('button', { name: 'Hinzufügen' }));
  const choose = (name: RegExp) => {
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name }));
  };

  it('Titel hinzufügen öffnet die bestehende Maske', () => {
    render(<App />);
    choose(/^Titel hinzufügen/);
    expect(screen.getByRole('dialog', { name: 'Track zu Coda hinzufügen' })).toBeTruthy();
  });

  it('Playlist erstellen: Maske, anlegen, danach wird die Playlist geöffnet', () => {
    render(<App />);
    choose(/^Playlist erstellen/);
    const dialog = screen.getByRole('dialog', { name: 'Playlist erstellen' });
    fireEvent.change(within(dialog).getByLabelText('Name der neuen Playlist'), { target: { value: 'Neu' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Playlist erstellen' }));
    expect(state().playlists.map((p) => p.name)).toEqual(['Neu']);
    // Die Maske ist zu; geöffnet ist die Detailansicht der neuen Playlist über der Playlists-Ansicht.
    expect(screen.queryByRole('dialog', { name: 'Playlist erstellen' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Neu' })).toBeTruthy();
    expect(nav().getByRole('button', { name: 'Playlists' }).getAttribute('aria-current')).toBe('page');
  });

  it('Playlist erstellen mit Ordner: nach dem Schließen der Detailansicht steht die Playlists-Ansicht in diesem Ordner', () => {
    const folderId = state().createFolder('Sommer');
    render(<App />);
    choose(/^Playlist erstellen/);
    fireEvent.change(screen.getByLabelText('Name der neuen Playlist'), { target: { value: 'Strand' } });
    fireEvent.change(screen.getByLabelText('Ordner'), { target: { value: folderId } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Playlist erstellen' }));
    expect(state().playlists[0].folderId).toBe(folderId);
    expect(screen.getByRole('dialog', { name: 'Strand' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dialog schließen' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Sommer' })).toBeTruthy();
  });

  it('Ordner erstellen: legt den Ordner an und zeigt ihn auf der Playlists-Seite', () => {
    render(<App />);
    choose(/^Ordner erstellen/);
    fireEvent.change(screen.getByLabelText('Name des neuen Ordners'), { target: { value: 'Sommer' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ordner erstellen' }));
    expect(state().folders.map((f) => f.name)).toEqual(['Sommer']);
    expect(nav().getByRole('button', { name: 'Playlists' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'Ordner Sommer öffnen' })).toBeTruthy();
  });

  it('Lokale Dateien hinzufügen: öffnet die Dateiauswahl', () => {
    render(<App />);
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    choose(/^Lokale Dateien hinzufügen/);
    expect(click).toHaveBeenCalled();
    expect((click.mock.instances[0] as unknown as HTMLInputElement).type).toBe('file');
  });

  it('Lokale Dateien hinzufügen: die gewählten Dateien starten den Import und die Kollektion wird gezeigt', async () => {
    render(<App />);
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    choose(/^Lokale Dateien hinzufügen/);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['x'], 'song.mp3', { type: 'audio/mpeg' });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(importLocalFiles).toHaveBeenCalledWith([file]));
    await screen.findByText('1 Titel zur Kollektion hinzugefügt');
    expect(nav().getByRole('button', { name: 'Kollektion' }).getAttribute('aria-current')).toBe('page');
  });

  it('Connector hinzufügen: öffnet „Quelle hinzufügen“ in den Einstellungen (Spotify als verfügbare Quelle, kein Apple-Platzhalter)', () => {
    render(<App />);
    choose(/^Connector hinzufügen/);
    const dialog = within(screen.getByRole('dialog', { name: 'Einstellungen' }));
    expect(dialog.getByRole('button', { name: 'Quelle hinzufügen' }).getAttribute('aria-current')).toBe('page');
    expect(dialog.getByRole('heading', { level: 3, name: 'Quelle hinzufügen' })).toBeTruthy();
    expect(dialog.getByTestId('source-add-spotify')).toBeTruthy();
    expect(dialog.getByRole('button', { name: 'Spotify einrichten' })).toBeTruthy();
    expect(dialog.queryByText(/Apple Music/)).toBeNull();
  });

  it('Tastatur: Pfeil nach unten am Knopf, Pfeile im Menü, Escape schließt', () => {
    render(<App />);
    const add = header().getByRole('button', { name: 'Hinzufügen' });
    add.focus();
    fireEvent.keyDown(add, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toContain('Titel hinzufügen');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toContain('Playlist erstellen');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(add);
  });
});

describe('Playlists-Seite ohne Erstellen-Felder', () => {
  it('im leeren Zustand steht ein Hinweis auf das +-Menü', () => {
    render(<App />);
    goTo('Playlists');
    expect(screen.queryByLabelText('Name der neuen Playlist')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Neuer Ordner' })).toBeNull();
    expect(screen.getByText(/Erstelle eine über das Plus-Symbol oben rechts/)).toBeTruthy();
  });
});

describe('Einstellungen: Hinweis zur Anreicherung', () => {
  it('nennt MusicBrainz, Wikipedia und Wikidata (öffentliche Daten, keine Nutzerdaten) auf Deutsch und Englisch', () => {
    render(<App />);
    fireEvent.click(nav().getByRole('button', { name: 'Einstellungen' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Einstellungen' })).getByRole('button', { name: 'Künstlerinfos' }));
    const note = screen.getByText(/MusicBrainz, Wikipedia und Wikidata/);
    expect(note.textContent).toContain('keine Nutzerdaten');
    act(() => useProfileStore.getState().setLocale('en'));
    const english = screen.getByText(/MusicBrainz, Wikipedia and Wikidata/);
    expect(english.textContent).toContain('no user data');
  });
});

describe('Künstler im Zusammenspiel', () => {
  it('Liste -> Künstlerseite mit Anreicherung (gemockt) -> Zurück', async () => {
    enrichArtist.mockResolvedValue({
      status: 'found',
      fromCache: false,
      info: {
        mbid: 'm',
        name: 'Black Eyed Peas',
        summary: { lang: 'de', title: 'Black Eyed Peas', extract: 'Eine US-Band.', pageUrl: 'https://de.wikipedia.org/wiki/Black_Eyed_Peas' },
      },
    });
    render(<App />);
    goTo('Künstler');
    fireEvent.click(artistInList('Black Eyed Peas'));
    expect(await screen.findByText('Eine US-Band.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Auf Wikipedia lesen' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('main')).getAllByRole('button', { name: 'Zurück' }).find((b) => !headerElement().contains(b))!);
    expect(screen.getByRole('list', { name: 'Künstlerliste' })).toBeTruthy();
  });

  it('offline: die Seite zeigt „Infos nicht verfügbar“ und weiter Alben und Titel', async () => {
    enrichArtist.mockResolvedValue({ status: 'error', reason: 'offline' });
    render(<App />);
    goTo('Künstler');
    fireEvent.click(artistInList('Black Eyed Peas'));
    expect(await screen.findByText('Infos nicht verfügbar')).toBeTruthy();
    expect(screen.getByRole('table')).toBeTruthy();
  });
});
