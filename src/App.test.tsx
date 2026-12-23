import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { getLocale } from './i18n';
import { PROFILE_STORAGE_KEY } from './profile/profile';
import { useProfileStore } from './profile/useProfileStore';
import { useCodaStore } from './store/useCodaStore';
import { makeTrack, resetStore } from './test/fixtures';

const GERMAN_CHARS = /[äöüÄÖÜß„]/;

/** Alle für Nutzer oder Hilfstechnik sichtbaren Texte: Inhalt, aria-label, Platzhalter, title, alt. */
function uiStrings(): string {
  const parts: string[] = [document.body.textContent ?? ''];
  for (const element of document.body.querySelectorAll('*')) {
    for (const attribute of ['aria-label', 'placeholder', 'title', 'alt']) {
      const value = element.getAttribute(attribute);
      if (value) {
        parts.push(value);
      }
    }
  }
  return parts.join('\n');
}

const nav = () => within(screen.getByRole('navigation'));
const openSettings = (name: string | RegExp = /^(Einstellungen|Settings)$/) => fireEvent.click(nav().getByRole('button', { name }));
const settingsDialog = (name: string | RegExp = /^(Einstellungen|Settings)$/) => within(screen.getByRole('dialog', { name }));
const mainNav = () => within(screen.getByRole('navigation', { name: /^(Hauptnavigation|Main navigation)$/ }));
const goTo = (name: string | RegExp) => fireEvent.click(nav().getByRole('button', { name }));

beforeEach(() => {
  resetStore();
  document.body.innerHTML = '';
});

describe('App auf Deutsch (Standard)', () => {
  it('zeigt das Zahnrad unten statt des Profils; die Hauptnavigation bleibt ohne Profil', () => {
    render(<App />);
    expect(nav().getByRole('button', { name: 'Einstellungen' })).toBeTruthy();
    expect(nav().queryByRole('button', { name: 'Profil' })).toBeNull();
    expect(nav().queryByRole('button', { name: /Quellen/ })).toBeNull();
    expect(nav().getByRole('button', { name: 'Kollektion' }).getAttribute('aria-current')).toBe('page');
  });

  it('Einstellungen öffnen: Profil mit Anzeigename und Sprache; Musikquellen zeigt nur Eingerichtetes', () => {
    render(<App />);
    openSettings();
    const dialog = settingsDialog();
    expect(dialog.getByRole('button', { name: 'Profil' }).getAttribute('aria-current')).toBe('page');
    expect(dialog.getByLabelText('Anzeigename')).toBeTruthy();
    expect(dialog.getByRole('button', { name: 'Deutsch' }).getAttribute('aria-pressed')).toBe('true');
    expect(dialog.getByText('Musikquellen')).toBeTruthy();
    expect(dialog.queryByTestId('source-spotify')).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Quelle hinzufügen' }));
    expect(dialog.getByRole('heading', { level: 3, name: 'Quelle hinzufügen' })).toBeTruthy();
    expect(dialog.getByTestId('source-add-spotify')).toBeTruthy();
  });
});

describe('Anzeigename', () => {
  it('ist kein Pflichtfeld: ohne Namen ist der Avatar ein Symbol', () => {
    render(<App />);
    openSettings();
    const input = settingsDialog().getByLabelText('Anzeigename') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input.getAttribute('placeholder')).toBe('z. B. Spitzname');
    expect(screen.getByTestId('profile-avatar').textContent).toBe('');
  });

  it('zeigt Initialen im Avatar und speichert den Namen im Profil', () => {
    render(<App />);
    openSettings();
    fireEvent.change(settingsDialog().getByLabelText('Anzeigename'), { target: { value: 'Mia Lee' } });
    expect(screen.getByTestId('profile-avatar').textContent).toBe('ML');
    expect(JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? '{}')).toMatchObject({ displayName: 'Mia Lee' });
  });
});

describe('Sprachumschalter', () => {
  it('schaltet die Oberfläche sofort auf Englisch und zurück und speichert die Wahl im Profil', () => {
    render(<App />);
    openSettings();
    fireEvent.click(settingsDialog().getByRole('button', { name: 'English' }));

    expect(getLocale()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(settingsDialog(/^Settings$/).getByRole('button', { name: 'Profile' })).toBeTruthy();
    expect(mainNav().getByRole('button', { name: /^Queue/ })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? '{}')).toMatchObject({
      displayName: '',
      locale: 'en',
    });

    fireEvent.click(settingsDialog(/^Settings$/).getByRole('button', { name: 'Deutsch' }));
    expect(settingsDialog().getByRole('button', { name: 'Profil' })).toBeTruthy();
    expect(mainNav().getByRole('button', { name: /^Warteschlange/ })).toBeTruthy();
  });

  it('übersetzt auch Inhalte, die schon gerendert waren (Player, Filter)', () => {
    render(<App />);
    expect(screen.getByText('Kein Titel ausgewählt')).toBeTruthy();
    act(() => useProfileStore.getState().setLocale('en'));
    expect(screen.getByText('No track selected')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Filter by source' })).toBeTruthy();
  });
});

describe('App auf Englisch', () => {
  beforeEach(() => {
    useProfileStore.getState().setLocale('en');
  });

  const pages: [string | RegExp, RegExp, string][] = [
    ['Home', /^Home$/, 'Entdecken'],
    ['Collection', /^Collection$/, 'Kollektion'],
    ['Artists', /^Artists$/, 'Künstler'],
    ['Playlists', /^Playlists$/, 'Playlists'],
    [/^Queue/, /^Queue$/, 'Warteschlange'],
  ];

  it.each(pages)('Seite %s zeigt die englische Hauptüberschrift und keine deutsche', (navName, heading, german) => {
    render(<App />);
    goTo(navName);
    const level2 = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent ?? '');
    expect(level2.some((text) => heading.test(text))).toBe(true);
    if (german !== 'Playlists') {
      expect(level2).not.toContain(german);
      expect(screen.queryByRole('heading', { name: german })).toBeNull();
    }
  });

  it('enthält auf allen Seiten keinen deutschen Text (leere Bibliothek)', () => {
    render(<App />);
    for (const [navName] of pages) {
      goTo(navName);
      const text = uiStrings();
      expect(text, String(navName)).not.toMatch(GERMAN_CHARS);
      expect(text, String(navName)).not.toMatch(/\b(Titel|Bibliothek|Warteschlange|Wiedergabe|Quellen|Hinzufügen|Speichern|Abbrechen|Lokal|Alle Titel|Playlist erstellen|Noch keine)\b/);
    }
  });

  it('enthält mit Daten (Titel, Playlist, Ordner) keinen deutschen Text außerhalb der Nutzerdaten', () => {
    const track = makeTrack('a', { title: 'Song', artist: 'Band', album: 'Record' });
    resetStore([track]);
    const folder = useCodaStore.getState().createFolder('Summer');
    const playlist = useCodaStore.getState().createPlaylist('Mix');
    useCodaStore.getState().addTrackToPlaylist(playlist, 'a');
    useCodaStore.getState().movePlaylistToFolder(playlist, folder);
    useCodaStore.getState().createPlaylist('Other');
    useCodaStore.getState().addToQueue('a');
    render(<App />);
    for (const [navName] of pages) {
      goTo(navName);
      expect(uiStrings(), String(navName)).not.toMatch(GERMAN_CHARS);
    }
    goTo('Collection');
    fireEvent.click(screen.getByRole('button', { name: 'Tracks' }));
    expect(screen.getByRole('columnheader', { name: 'Title' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Duration' })).toBeTruthy();
    expect(screen.getByLabelText('Play: Song by Band')).toBeTruthy();
    goTo('Playlists');
    expect(screen.getByText('1 playlist')).toBeTruthy();
    // Die Playlist steht als Kachel in der Reihe und in der Liste darunter.
    expect(screen.getAllByText('0 tracks')).toHaveLength(2);
  });
});

describe('App auf Englisch: Einstellungen', () => {
  beforeEach(() => {
    useProfileStore.getState().setLocale('en');
  });

  it('Overlay: Gruppen und Seiten auf Englisch, ohne deutschen Text', () => {
    render(<App />);
    openSettings(/^Settings$/);
    const dialog = settingsDialog(/^Settings$/);
    for (const name of ['Profile', 'Appearance', 'Artist info', 'Add source', 'Backup']) {
      expect(dialog.getByRole('button', { name })).toBeTruthy();
    }
    expect(uiStrings()).not.toMatch(GERMAN_CHARS);
  });
});

describe('App auf Englisch: Suche, +-Menü, Masken und Künstlerseite', () => {
  beforeEach(() => {
    useProfileStore.getState().setLocale('en');
  });

  it('enthält keinen deutschen Text im +-Menü, in den Masken, der Suche und auf der Künstlerseite', () => {
    resetStore([makeTrack('a', { title: 'Song', artist: 'Band', album: 'Record' }), makeTrack('b', { title: 'Lone', artist: '', album: '' })]);
    useCodaStore.getState().createFolder('Summer');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.querySelector('span span')?.textContent)).toEqual([
      'Add track',
      'Create playlist',
      'Create folder',
      'Add local files',
      'Add connector',
    ]);
    expect(uiStrings()).not.toMatch(GERMAN_CHARS);
    fireEvent.click(screen.getByRole('menuitem', { name: /^Create playlist/ }));
    expect(screen.getByRole('dialog', { name: 'Create playlist' })).toBeTruthy();
    expect(uiStrings()).not.toMatch(GERMAN_CHARS);
    expect(uiStrings()).not.toMatch(/\b(Playlist erstellen|Beschreibung|Abbrechen|Ordner)\b/);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Create folder/ }));
    expect(screen.getByRole('dialog', { name: 'Create folder' })).toBeTruthy();
    expect(uiStrings()).not.toMatch(GERMAN_CHARS);
    fireEvent.keyDown(document, { key: 'Escape' });

    goTo('Artists');
    expect(screen.getByLabelText('Search artists')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open artist Unknown artist' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('list', { name: 'Artist list' })).getByRole('button', { name: 'Open artist Band' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Band' })).toBeTruthy();
    expect(screen.getByText('1 album · 1 track')).toBeTruthy();
    expect(uiStrings()).not.toMatch(GERMAN_CHARS);
    goTo('Home');
    expect(screen.getByLabelText('Search everything')).toBeTruthy();
    openSettings(/^Settings$/);
    fireEvent.click(settingsDialog(/^Settings$/).getByRole('button', { name: 'Artist info' }));
    expect(screen.getByText(/MusicBrainz, Wikipedia and Wikidata/)).toBeTruthy();
  });
});

describe('Locale-Initialisierung aus der Browsersprache', () => {
  it('startet ohne gespeicherte Wahl mit Englisch, wenn der Browser Englisch meldet', () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('en-GB');
    localStorage.removeItem(PROFILE_STORAGE_KEY);
    useProfileStore.getState().reload();
    render(<App />);
    expect(nav().getByRole('button', { name: 'Collection' })).toBeTruthy();
    vi.restoreAllMocks();
  });
});

describe('Fensterknöpfe in der App (Tauri)', () => {
  const setTauri = (on: boolean) => {
    if (on) {
      Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
    } else {
      delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    }
  };

  afterEach(() => setTauri(false));

  it('hat den Mini-Player-Knopf nicht mehr in der Kopfzeile, sondern in der Player-Leiste', () => {
    setTauri(true);
    render(<App />);
    const buttons = screen.getAllByRole('button', { name: 'Mini-Player' });
    expect(buttons).toHaveLength(1);
    expect(screen.getByRole('contentinfo', { name: 'Player' }).contains(buttons[0])).toBe(true);
    expect(screen.getByRole('banner').contains(buttons[0])).toBe(false);
  });

  it('zeigt im Browser weder Mini-Player- noch Pin-Knopf', () => {
    render(<App />);
    expect(screen.queryByRole('button', { name: 'Mini-Player' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Immer im Vordergrund' })).toBeNull();
  });
});
