import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { PROFILE_STORAGE_KEY, parseProfile } from '../profile/profile';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { PAGE_SUBTITLE_CLASS, PAGE_TITLE_CLASS } from './PageHeader';

const tracks = [
  makeTrack('1', { title: 'Where Is The Love', artist: 'Black Eyed Peas', album: 'Elephunk' }),
  makeTrack('2', { title: 'Hello', artist: 'Adele', album: '25' }),
];

const nav = () => within(screen.getByRole('navigation'));
const goTo = (name: string | RegExp) => fireEvent.click(nav().getByRole('button', { name }));
const main = () => within(screen.getByRole('main'));
const toolbar = () => screen.getByTestId('page-toolbar');
const mode = (name: string) =>
  fireEvent.click(within(screen.getByRole('group', { name: 'Ansicht der Kollektion' })).getByRole('button', { name }));

beforeEach(() => {
  resetStore(tracks);
  useCodaStore.getState().createPlaylist('Mix');
  document.body.innerHTML = '';
});

const VIEWS: [string, string][] = [
  ['Home', 'Home'],
  ['Kollektion', 'Kollektion'],
  ['Künstler', 'Künstler'],
  ['Playlists', 'Playlists'],
  ['Warteschlange', 'Warteschlange'],
];

describe('Einheitliche Typografie der Seitenüberschriften', () => {
  it.each(VIEWS)('%s: Überschrift und Unterzeile tragen die gemeinsamen Klassen', (navName, title) => {
    render(<App />);
    goTo(navName);
    const heading = main().getByRole('heading', { level: 2, name: title });
    expect(heading.className).toBe(PAGE_TITLE_CLASS);
    expect(heading.nextElementSibling?.className).toBe(PAGE_SUBTITLE_CLASS);
  });

  it('die gemeinsame Klasse ist text-3xl und alle Hauptansichten haben exakt dieselbe', () => {
    expect(PAGE_TITLE_CLASS).toContain('text-3xl');
    expect(PAGE_TITLE_CLASS).not.toContain('text-2xl');
    render(<App />);
    const classes = new Set<string>();
    for (const [navName, title] of VIEWS) {
      goTo(navName);
      classes.add(main().getByRole('heading', { level: 2, name: title }).className);
    }
    expect([...classes]).toEqual([PAGE_TITLE_CLASS]);
  });

  it('auch die Titelansicht der Kollektion und der Ordner in Playlists nutzen sie', () => {
    useCodaStore.getState().createFolder('Sommer');
    render(<App />);
    goTo('Kollektion');
    mode('Titel');
    expect(main().getByRole('heading', { level: 2, name: 'Kollektion' }).className).toBe(PAGE_TITLE_CLASS);
    goTo('Playlists');
    fireEvent.click(main().getByRole('button', { name: /Ordner Sommer öffnen/ }));
    expect(main().getByRole('heading', { level: 2, name: 'Sommer' }).className).toBe(PAGE_TITLE_CLASS);
  });
});

describe('Zeile mit Quellen-Tags und Umschalter', () => {
  /** Die Zeile steht direkt unter dem Seitenkopf: das Element davor enthält die Überschrift. */
  const expectUnderHeading = (title: string) => {
    expect(toolbar().previousElementSibling?.contains(main().getByRole('heading', { level: 2, name: title }))).toBe(true);
  };

  it('Kollektion: Quellen-Tags links, Alben | Titel rechtsbündig in derselben Zeile; in beiden Modi dieselbe Zeile', () => {
    render(<App />);
    goTo('Kollektion');
    const toggle = () => within(toolbar()).getByRole('group', { name: 'Ansicht der Kollektion' });
    const chips = () => within(toolbar()).getByRole('group', { name: 'Quelle filtern' });
    expect(toolbar().contains(chips())).toBe(true);
    expect(toolbar().contains(toggle())).toBe(true);
    expect(screen.getByTestId('page-toolbar-actions').contains(toggle())).toBe(true);
    expect(screen.getByTestId('page-toolbar-actions').className).toContain('ml-auto');
    expect(chips().compareDocumentPosition(toggle()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Standard: Alben
    expect(within(toggle()).getByRole('button', { name: 'Alben' }).getAttribute('aria-pressed')).toBe('true');
    expectUnderHeading('Kollektion');
    const albumsToolbarClass = toolbar().className;
    const albumsHeadingBlock = toolbar().previousElementSibling?.className;

    mode('Titel');
    expect(within(toolbar()).getByRole('group', { name: 'Quelle filtern' })).toBeTruthy();
    expect(screen.getByTestId('page-toolbar-actions').contains(toggle())).toBe(true);
    expect(within(toggle()).getByRole('button', { name: 'Titel' }).getAttribute('aria-pressed')).toBe('true');
    expectUnderHeading('Kollektion');
    expect(toolbar().className).toBe(albumsToolbarClass);
    expect(toolbar().previousElementSibling?.className).toBe(albumsHeadingBlock);
  });

  it('die Zeile hat in jeder Ansicht dieselbe Klasse (feste Mindesthöhe) und steht direkt unter dem Seitenkopf', () => {
    render(<App />);
    const classes: string[] = [];
    for (const [navName, title] of [['Kollektion', 'Kollektion'], ['Künstler', 'Künstler'], ['Playlists', 'Playlists']]) {
      goTo(navName);
      classes.push(toolbar().className);
      expectUnderHeading(title);
    }
    expect(new Set(classes).size).toBe(1);
    expect(classes[0]).toContain('min-h-9');
    expect(classes[0]).toContain('mt-4');
  });

  it('Home hat keine Zeile mit Quellen-Tags', () => {
    render(<App />);
    goTo('Home');
    expect(screen.queryByTestId('page-toolbar')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Quelle filtern' })).toBeNull();
  });

  it('Künstler: Kacheln | Liste rechtsbündig, Quellen-Tags links in derselben Zeile', () => {
    render(<App />);
    goTo('Künstler');
    const toggle = within(toolbar()).getByRole('group', { name: 'Ansicht der Künstler' });
    expect(screen.getByTestId('page-toolbar-actions').contains(toggle)).toBe(true);
    expect(within(toolbar()).getByRole('group', { name: 'Quelle filtern' })).toBeTruthy();
    expect(within(toggle).getAllByRole('button').map((b) => b.textContent)).toEqual(['Kacheln', 'Liste']);
  });

  it('Playlists: Filter-Tags links und Kacheln | Liste rechtsbündig in derselben Zeile; Design wie bei Künstler', () => {
    render(<App />);
    goTo('Künstler');
    const artistToggle = within(toolbar()).getByRole('group', { name: 'Ansicht der Künstler' });
    const artistToggleClass = artistToggle.className;
    // Je ein inaktiver Knopf (Künstler: Liste, Playlists: Kacheln) trägt dieselben Klassen.
    const artistButtonClass = within(artistToggle).getByRole('button', { name: 'Liste' }).className;

    goTo('Playlists');
    const toggle = within(toolbar()).getByRole('group', { name: 'Ansicht der Playlists' });
    expect(screen.getByTestId('page-toolbar-actions').contains(toggle)).toBe(true);
    expect(within(toolbar()).getByRole('group', { name: 'Playlists filtern' })).toBeTruthy();
    expect(within(toggle).getAllByRole('button').map((b) => b.textContent)).toEqual(['Kacheln', 'Liste']);
    expect(toggle.className).toBe(artistToggleClass);
    expect(within(toggle).getByRole('button', { name: 'Kacheln' }).className).toBe(artistButtonClass);
  });

  it('Playlists ohne Playlist: die Zeile bleibt (gleicher Platz), aber ohne Filter und Umschalter', () => {
    useCodaStore.setState({ playlists: [] });
    render(<App />);
    goTo('Playlists');
    expect(toolbar()).toBeTruthy();
    expect(within(toolbar()).queryAllByRole('button')).toHaveLength(0);
  });
});

describe('Playlists: Kacheln | Liste', () => {
  it('Standard ist die Liste; Kacheln zeigen ein umbrechendes Raster ohne horizontalen Überlauf; die Wahl wird gespeichert', () => {
    render(<App />);
    goTo('Playlists');
    const toggle = () => within(toolbar()).getByRole('group', { name: 'Ansicht der Playlists' });
    expect(within(toggle()).getByRole('button', { name: 'Liste' }).getAttribute('aria-pressed')).toBe('true');
    expect(main().queryByRole('list', { name: 'Alle Playlists' })).toBeNull();

    fireEvent.click(within(toggle()).getByRole('button', { name: 'Kacheln' }));
    const grid = main().getByRole('list', { name: 'Alle Playlists' });
    expect(grid.className).toContain('grid');
    expect(grid.className).not.toMatch(/overflow-x-(auto|scroll)/);
    expect(within(grid).getByRole('button', { name: /^Mix/ })).toBeTruthy();
    expect(useProfileStore.getState().playlistLayout).toBe('grid');
    expect(parseProfile(localStorage.getItem(PROFILE_STORAGE_KEY)).playlistLayout).toBe('grid');

    // Kachel öffnet die Playlist (Detailansicht wie beim Album)
    fireEvent.click(within(grid).getByRole('button', { name: /^Mix/ }));
    expect(screen.getByRole('dialog', { name: 'Mix' })).toBeTruthy();
  });

  it('die horizontale Reihe bleibt wie vorher: eigene Scrolllogik ohne Scrollleiste, kein Überlauf der Seite', () => {
    render(<App />);
    goTo('Playlists');
    const row = main().getByRole('list', { name: 'Playlist-Kacheln' });
    expect(row.className).toContain('overflow-x-auto');
    expect(row.className).toContain('no-scrollbar');
    const root = screen.getByRole('main');
    for (let node = row.parentElement; node && node !== root; node = node.parentElement) {
      expect(node.className).not.toMatch(/overflow-x-(auto|scroll)/);
    }
  });

  it('nur "grid" wird im Profil gespeichert; ungültige Werte fallen auf die Liste zurück', () => {
    expect(parseProfile(JSON.stringify({ displayName: '', playlistLayout: 'grid' })).playlistLayout).toBe('grid');
    expect(parseProfile(JSON.stringify({ displayName: '', playlistLayout: 'list' })).playlistLayout).toBeUndefined();
    expect(parseProfile(JSON.stringify({ displayName: '', playlistLayout: 'x' })).playlistLayout).toBeUndefined();
    useProfileStore.getState().setPlaylistLayout('grid');
    useProfileStore.getState().setPlaylistLayout('list');
    expect(parseProfile(localStorage.getItem(PROFILE_STORAGE_KEY)).playlistLayout).toBeUndefined();
    useProfileStore.getState().reload();
    expect(useProfileStore.getState().playlistLayout).toBe('list');
  });
});

describe('Playlists auf Englisch', () => {
  it('beschriftet Umschalter und Gruppe englisch', () => {
    useProfileStore.getState().setLocale('en');
    render(<App />);
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Playlists' }));
    const toggle = within(toolbar()).getByRole('group', { name: 'Playlists view' });
    expect(within(toggle).getAllByRole('button').map((b) => b.textContent)).toEqual(['Tiles', 'List']);
  });
});
