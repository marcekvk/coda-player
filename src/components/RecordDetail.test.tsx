import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { SEARCH_DEBOUNCE_MS } from '../hooks/useDebouncedValue';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { RECORD_DETAIL_PREFIX, useNavStore } from '../store/useNavStore';
import { useNoticeStore } from '../store/useNoticeStore';
import { makeTrack, resetStore } from '../test/fixtures';
import type { CodaTrack, CollectionRecord } from '../types/music';
import { recordAlbumKey } from '../utils/recordAlbums';
import { AlbumDetailHost } from './AlbumDetail';
import { ArtistPage } from './ArtistPage';
import { GlobalSearch } from './GlobalSearch';
import { NoticeHost } from './NoticeHost';
import { RecordsView } from './RecordsView';

const invoke = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
const enrichArtist = vi.hoisted(() => vi.fn());
vi.mock('../enrich/artistEnrichment', () => ({ enrichArtist }));

const state = () => useCodaStore.getState();
const nav = () => useNavStore.getState();
const setTauri = (on: boolean) => {
  if (on) {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
  } else {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
};
const writeText = vi.fn(async () => undefined);

const record = (id: string, overrides: Partial<CollectionRecord> = {}): CollectionRecord => ({
  id,
  artist: `Künstler ${id}`,
  album: `Album ${id}`,
  format: 'vinyl',
  addedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

/** Platte mit allen Angaben, ohne Dateien. */
const full = record('r1', {
  artist: 'Kate Bush',
  album: 'Hounds of Love',
  year: 1985,
  label: 'EMI',
  lpNumber: '12',
  formatSize: '12"',
  rpm: 33,
  discCount: 2,
  genres: ['Pop'],
  styles: ['Art Pop'],
  notes: 'Erstpressung, Rauschen',
  coverUrl: 'https://example.test/cover.jpg',
});
/** Platte ohne Cover und ohne Angaben. */
const bare = record('r2', { artist: 'Abba', album: 'Arrival' });

const file = (id: string, number: number, overrides: Partial<CodaTrack> = {}) =>
  makeTrack(id, {
    title: `Lied ${number}`,
    artist: 'Kate Bush',
    albumArtist: 'Kate Bush',
    album: 'Hounds of Love',
    trackNumber: number,
    localPath: `/Musik/Kate/${number}.flac`,
    durationSec: 100,
    ...overrides,
  });
const files = [file('t1', 1), file('t2', 2)];

const open = (id: string) => act(() => nav().openRecordDetail(id));
const dialog = () => screen.getByRole('dialog', { name: /./ });
const face = (name: 'front' | 'back') => dialog().querySelector(`[data-face="${name}"]`) as HTMLElement;
const front = () => within(face('front'));
const back = () => within(face('back'));
const menuButton = (album: string, artist: string) =>
  within(dialog()).getByRole('button', { name: `Weitere Aktionen für ${album} von ${artist}` });
const openMenu = (album: string, artist: string) => {
  fireEvent.click(menuButton(album, artist));
  return within(screen.getByRole('menu'));
};
const flip = () => fireEvent.click(within(dialog()).getByRole('button', { name: /Titelliste \(Rückseite\)|Zur Vorderseite/ }));

beforeEach(() => {
  resetStore();
  useNavStore.setState({ album: null, artistRequest: null, recordRequest: null });
  useNoticeStore.setState({ message: null });
  window.confirm = vi.fn(() => true);
  writeText.mockClear();
  invoke.mockClear();
  enrichArtist.mockReset();
  enrichArtist.mockResolvedValue({ status: 'not-found', fromCache: false });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => setTauri(false));

describe('Platten-Detailansicht: Vorderseite', () => {
  it('Platte mit Cover, ohne Dateien: Dialog mit Cover, Album, Künstler-Link, Jahr, Label, Format-Badges, Chips, LP-Nr und Notiz', () => {
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    expect(dialog().getAttribute('aria-label')).toBe('Hounds of Love');
    const f = front();
    expect(f.getByRole('heading', { level: 2, name: 'Hounds of Love' })).toBeTruthy();
    expect(f.getByText('Platte')).toBeTruthy();
    expect(f.getByRole('button', { name: 'Künstler Kate Bush öffnen' }).textContent).toBe('Kate Bush');
    expect(f.getByText('1985 · EMI')).toBeTruthy();
    const facts = f.getByTestId('record-facts');
    for (const badge of ['Vinyl', '12″', '33 RPM', '2 LP', 'LP 12']) {
      expect(within(facts).getByText(badge), badge).toBeTruthy();
    }
    expect(within(within(facts).getByRole('list', { name: 'Genres' })).getByText('Pop')).toBeTruthy();
    expect(within(within(facts).getByRole('list', { name: 'Stile' })).getByText('Art Pop')).toBeTruthy();
    expect(f.getByTestId('record-notes').textContent).toBe('Notiz: Erstpressung, Rauschen');
    expect(within(facts).queryByTestId('record-files-badge')).toBeNull();
    expect(face('front').querySelector('img')?.getAttribute('src')).toBe('https://example.test/cover.jpg');
  });

  it('Platte ohne Cover und ohne Angaben: Platzhalter-Kachel, nur die vorhandenen Angaben', () => {
    useCodaStore.setState({ records: [bare] });
    render(<AlbumDetailHost />);
    open('r2');
    expect(face('front').querySelector('img')).toBeNull();
    expect(face('front').querySelector('.aspect-square')).toBeTruthy();
    const facts = front().getByTestId('record-facts');
    expect(facts.textContent).toBe('Vinyl');
    expect(front().queryByTestId('record-notes')).toBeNull();
    expect(front().getByRole('button', { name: 'Künstler Abba öffnen' })).toBeTruthy();
  });

  it('mit Dateien: Dateien-Badge, Titelzahl und Dauer, Hinweis "Auch als Album" mit Sprung zur Album-Ansicht', () => {
    resetStore(files);
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    expect(front().getByText('1985 · EMI · 2 Titel · 3 Min.')).toBeTruthy();
    expect(front().getByTestId('record-files-badge')).toBeTruthy();
    fireEvent.click(front().getByRole('button', { name: 'Album öffnen: Hounds of Love' }));
    // Jetzt die Album-Ansicht: Vinyl-Hinweis statt Platten-Angaben.
    expect(nav().album?.recordId).toBeUndefined();
    expect(screen.getByTestId('vinyl-notice')).toBeTruthy();
    expect(screen.queryByTestId('record-facts')).toBeNull();
  });
});

describe('Platten-Detailansicht: Aktionen je nach Dateien', () => {
  it('ohne Dateien: kein Abspielen, Zufällig, Warteschlange, Playlist, Finder; stattdessen "Audiodateien hinzufügen"', () => {
    setTauri(true);
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    const f = front();
    for (const name of ['Abspielen', 'Zufällig', 'Zur Warteschlange', 'Zu Playlist hinzufügen', 'Im Finder zeigen']) {
      expect(f.queryByRole('button', { name }), name).toBeNull();
    }
    expect(f.getByRole('button', { name: 'Audiodateien hinzufügen' })).toBeTruthy();
    for (const name of ['Ins Regal legen', 'Album Hounds of Love zu Lieblingsalben hinzufügen', 'Album Hounds of Love teilen']) {
      expect(f.getByRole('button', { name }), name).toBeTruthy();
    }
    // Bearbeiten und Finder stehen im 3-Punkte-Menü.
    expect(f.queryByRole('button', { name: 'Formular bearbeiten' })).toBeNull();
    expect(openMenu('Hounds of Love', 'Kate Bush').queryByRole('menuitem', { name: 'Ins Regal legen' })).toBeNull();
  });

  it('mit Dateien: Abspielen, Zufällig, Warteschlange, Playlist und (nur App) Im Finder zeigen; kein "Audiodateien hinzufügen" in der Zeile', async () => {
    resetStore(files);
    useCodaStore.setState({ records: [full] });
    setTauri(true);
    render(<AlbumDetailHost />);
    open('r1');
    const f = front();
    for (const name of ['Abspielen', 'Zufällig', 'Zur Warteschlange', 'Zu Playlist hinzufügen']) {
      expect(f.getByRole('button', { name }), name).toBeTruthy();
    }
    expect(f.queryByRole('button', { name: 'Audiodateien hinzufügen' })).toBeNull();
    fireEvent.click(openMenu('Hounds of Love', 'Kate Bush').getByRole('menuitem', { name: 'Im Finder zeigen' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('local_reveal', { path: '/Musik/Kate/1.flac' }));
    fireEvent.click(f.getByRole('button', { name: 'Abspielen' }));
    expect(state().currentTrack?.id).toBe('t1');
    fireEvent.click(f.getByRole('button', { name: 'Zur Warteschlange' }));
    expect(state().queue).toEqual(['t1', 't2']);
  });

  it('im Browser: auch mit Dateien kein "Im Finder zeigen"', () => {
    resetStore(files);
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    expect(front().queryByRole('button', { name: 'Im Finder zeigen' })).toBeNull();
    expect(openMenu('Hounds of Love', 'Kate Bush').queryByRole('menuitem', { name: 'Im Finder zeigen' })).toBeNull();
  });
});

describe('Platten-Detailansicht: Umdrehen und Rückseite', () => {
  it('ohne Dateien: "Keine Dateien verknüpft" mit Knopf, keine Titel; Umdrehen und zurück', () => {
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    expect(face('front').getAttribute('aria-hidden')).toBe('false');
    flip();
    expect(face('back').getAttribute('aria-hidden')).toBe('false');
    expect(face('front').getAttribute('aria-hidden')).toBe('true');
    expect(back().getByTestId('record-no-files').textContent).toContain('Keine Dateien verknüpft');
    expect(back().getByRole('button', { name: 'Audiodateien hinzufügen' })).toBeTruthy();
    expect(within(dialog()).queryAllByTestId('album-row')).toHaveLength(0);
    flip();
    expect(face('front').getAttribute('aria-hidden')).toBe('false');
  });

  it('mit Dateien: die Rückseite listet die verknüpften Dateien wie beim Album', () => {
    resetStore([...files, makeTrack('spot', { artist: 'Kate Bush', albumArtist: 'Kate Bush', album: 'Hounds of Love', title: 'Nur Spotify', sources: ['spotify'], activeSource: 'spotify' })]);
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    flip();
    const rows = within(dialog()).getAllByTestId('album-row');
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining('Lied 1'), expect.stringContaining('Lied 2')]);
    expect(within(dialog()).queryByText('Nur Spotify')).toBeNull();
    expect(back().queryByTestId('record-no-files')).toBeNull();
  });
});

describe('Platten-Detailansicht: Künstler, Teilen, Like, Regal', () => {
  it('der Künstlername führt zur Künstlerseite (und schließt die Ansicht)', () => {
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    fireEvent.click(front().getByRole('button', { name: 'Künstler Kate Bush öffnen' }));
    expect(nav().artistRequest?.key).toBe('kate bush');
    expect(nav().album).toBeNull();
  });

  it('Teilen: "Künstler\\nAlbum" in die Zwischenablage, mit Meldung; auch ohne Dateien nur Künstler und Album', async () => {
    useCodaStore.setState({ records: [full] });
    render(
      <>
        <AlbumDetailHost />
        <NoticeHost />
      </>,
    );
    open('r1');
    fireEvent.click(front().getByRole('button', { name: 'Album Hounds of Love teilen' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Kate Bush\nHounds of Love'));
    await waitFor(() => expect(screen.getByText('In die Zwischenablage kopiert')).toBeTruthy());
  });

  it('Like: Lieblingsalben (Album-Schlüssel), nicht Lieblingslieder', () => {
    resetStore(files);
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    fireEvent.click(front().getByRole('button', { name: 'Album Hounds of Love zu Lieblingsalben hinzufügen' }));
    expect(state().favoriteAlbumKeys).toEqual([recordAlbumKey(full)]);
    expect(state().favoritesPlaylistId).toBeNull();
    expect(front().getByRole('button', { name: 'Album Hounds of Love aus Lieblingsalben entfernen' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(front().getByRole('button', { name: 'Album Hounds of Love aus Lieblingsalben entfernen' }));
    expect(state().favoriteAlbumKeys).toEqual([]);
  });

  it('Regal: auch eine Platte ohne Dateien lässt sich ins Regal legen und wieder herausnehmen', () => {
    useCodaStore.setState({ records: [bare] });
    render(<AlbumDetailHost />);
    open('r2');
    fireEvent.click(front().getByRole('button', { name: 'Ins Regal legen' }));
    expect(state().shelfAlbumKeys).toEqual([recordAlbumKey(bare)]);
    fireEvent.click(front().getByRole('button', { name: 'Aus dem Regal entfernen' }));
    expect(state().shelfAlbumKeys).toEqual([]);
  });

  it('Regal und Lieblingsalben auf Home zeigen die Platte ohne Dateien als Karte "Nur Platte"', () => {
    useCodaStore.setState({
      records: [bare],
      shelfAlbumKeys: [recordAlbumKey(bare)],
      favoriteAlbumKeys: [recordAlbumKey(bare)],
    });
    render(<App />);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Hauptnavigation' })).getByRole('button', { name: 'Home' }));
    const cards = screen.getAllByRole('button', { name: /^Album Arrival von Abba/ });
    expect(cards).toHaveLength(2);
    fireEvent.click(cards[0]);
    expect(screen.getByRole('dialog', { name: 'Arrival' })).toBeTruthy();
    expect(screen.getByTestId('record-facts')).toBeTruthy();
  });
});

describe('Platten-Detailansicht: Drei-Punkte-Menü', () => {
  it('Einträge: Künstler öffnen, Platte bearbeiten, Audiodateien hinzufügen, Cover, Teilen, Löschen (Finder nur App mit Dateien)', () => {
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    const items = openMenu('Hounds of Love', 'Kate Bush')
      .getAllByRole('menuitem')
      .map((item) => item.textContent?.trim());
    expect(items).toEqual(['Künstler öffnen', 'Platte bearbeiten', 'Audiodateien hinzufügen', 'Cover suchen oder ändern', 'Teilen', 'Löschen']);
  });

  it('mit Dateien in der App kommt "Im Finder zeigen" vor "Löschen" dazu', () => {
    resetStore(files);
    useCodaStore.setState({ records: [full] });
    setTauri(true);
    render(<AlbumDetailHost />);
    open('r1');
    const items = openMenu('Hounds of Love', 'Kate Bush')
      .getAllByRole('menuitem')
      .map((item) => item.textContent?.trim());
    expect(items.slice(-2)).toEqual(['Im Finder zeigen', 'Löschen']);
  });

  it('Künstler öffnen: Künstlerseite', () => {
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    fireEvent.click(openMenu('Hounds of Love', 'Kate Bush').getByRole('menuitem', { name: 'Künstler öffnen' }));
    expect(nav().artistRequest?.key).toBe('kate bush');
    expect(nav().album).toBeNull();
  });

  it('Platte bearbeiten und das Formular-Symbol öffnen die Maske mit den Angaben; Speichern ändert die Ansicht', () => {
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    fireEvent.click(openMenu('Hounds of Love', 'Kate Bush').getByRole('menuitem', { name: 'Platte bearbeiten' }));
    const form = screen.getByRole('dialog', { name: 'Platte bearbeiten' });
    expect((within(form).getByLabelText('Künstler') as HTMLInputElement).value).toBe('Kate Bush');
    fireEvent.click(within(form).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('dialog', { name: 'Platte bearbeiten' })).toBeNull();
    fireEvent.click(openMenu('Hounds of Love', 'Kate Bush').getByRole('menuitem', { name: 'Platte bearbeiten' }));
    const again = screen.getByRole('dialog', { name: 'Platte bearbeiten' });
    fireEvent.change(within(again).getByLabelText('Album'), { target: { value: 'Hounds' } });
    fireEvent.click(within(again).getByRole('button', { name: 'Speichern' }));
    expect(dialog().getAttribute('aria-label')).toBe('Hounds');
    expect(state().records[0].album).toBe('Hounds');
  });

  it('Cover suchen oder ändern: die Maske öffnet beim Cover', () => {
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    fireEvent.click(openMenu('Hounds of Love', 'Kate Bush').getByRole('menuitem', { name: 'Cover suchen oder ändern' }));
    const form = screen.getByRole('dialog', { name: 'Platte bearbeiten' });
    expect(form.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(within(form).getByLabelText('Künstler'));
    expect(within(form).getByRole('button', { name: 'Cover suchen' })).toBeTruthy();
  });

  it('Audiodateien hinzufügen öffnet die Dateiwahl der Platte', () => {
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    const input = screen.getByTestId('record-files-input');
    const click = vi.spyOn(input, 'click');
    fireEvent.click(openMenu('Hounds of Love', 'Kate Bush').getByRole('menuitem', { name: 'Audiodateien hinzufügen' }));
    expect(click).toHaveBeenCalledTimes(1);
    fireEvent.click(front().getByRole('button', { name: 'Audiodateien hinzufügen' }));
    expect(click).toHaveBeenCalledTimes(2);
  });

  it('Teilen aus dem Menü: Künstler und Album', async () => {
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    fireEvent.click(openMenu('Hounds of Love', 'Kate Bush').getByRole('menuitem', { name: 'Teilen' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Kate Bush\nHounds of Love'));
  });

  it('Löschen mit Bestätigung: Abbrechen behält die Platte, Bestätigen löscht und schließt die Ansicht', () => {
    useCodaStore.setState({ records: [full, bare] });
    render(<AlbumDetailHost />);
    open('r1');
    window.confirm = vi.fn(() => false);
    fireEvent.click(openMenu('Hounds of Love', 'Kate Bush').getByRole('menuitem', { name: 'Löschen' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Hounds of Love'));
    expect(state().records).toHaveLength(2);
    expect(screen.getByRole('dialog', { name: 'Hounds of Love' })).toBeTruthy();
    window.confirm = vi.fn(() => true);
    fireEvent.click(openMenu('Hounds of Love', 'Kate Bush').getByRole('menuitem', { name: 'Löschen' }));
    expect(state().records.map((r) => r.id)).toEqual(['r2']);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(nav().album).toBeNull();
  });

  it('Englisch: Beschriftungen', () => {
    useProfileStore.getState().setLocale('en');
    try {
      useCodaStore.setState({ records: [full] });
      render(<AlbumDetailHost />);
      open('r1');
      expect(front().getByText('Record')).toBeTruthy();
      expect(front().getByRole('button', { name: 'Add audio files' })).toBeTruthy();
      fireEvent.click(within(dialog()).getByRole('button', { name: 'More actions for Hounds of Love by Kate Bush' }));
      const items = within(screen.getByRole('menu'))
        .getAllByRole('menuitem')
        .map((item) => item.textContent?.trim());
      expect(items).toEqual(['Open artist', 'Edit record', 'Add audio files', 'Find or change cover', 'Share', 'Delete']);
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
      fireEvent.click(within(dialog()).getByRole('button', { name: /Tracklist \(back\)/ }));
      expect(back().getByTestId('record-no-files').textContent).toContain('No files linked');
    } finally {
      useProfileStore.getState().setLocale('de');
    }
  });
});

describe('Platten-Detailansicht: Schließen', () => {
  it('X schließt', () => {
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Dialog schließen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(nav().album).toBeNull();
  });

  it('Escape: zuerst von der Rückseite zur Vorderseite, dann schließen; ein offenes Menü schließt sich zuerst', () => {
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    flip();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(face('front').getAttribute('aria-hidden')).toBe('false');
    openMenu('Hounds of Love', 'Kate Bush');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Hounds of Love' })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('wird die Platte gelöscht (anderswo), schließt sich die Ansicht', () => {
    useCodaStore.setState({ records: [full] });
    render(<AlbumDetailHost />);
    open('r1');
    act(() => useCodaStore.setState({ records: [] }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Navigation: Platten-Detailansicht im Store', () => {
  it('openRecordDetail merkt die Platten-ID; derselbe Schlüssel (Verlauf) öffnet sie wieder', () => {
    nav().openRecordDetail('r9');
    expect(nav().album).toMatchObject({ key: `${RECORD_DETAIL_PREFIX}r9`, recordId: 'r9' });
    nav().closeAlbum();
    nav().openAlbum(`${RECORD_DETAIL_PREFIX}r9`, null);
    expect(nav().album?.recordId).toBe('r9');
    nav().openAlbum('kate bush\u0000hounds', null);
    expect(nav().album?.recordId).toBeUndefined();
  });
});

describe('Plattensammlung: Klick auf Liste und Kacheln öffnet die Detailansicht', () => {
  beforeEach(() => {
    useCodaStore.setState({ records: [full, bare] });
  });
  afterEach(() => useProfileStore.getState().setRecordLayout('list'));

  const row = (id: string) => document.querySelector(`tr[data-record-id="${id}"]`) as HTMLElement;

  it('Liste: Klick auf die Zeile und auf den Albumtitel', () => {
    render(
      <>
        <RecordsView />
        <AlbumDetailHost />
      </>,
    );
    fireEvent.click(within(row('r1')).getByText('1985'));
    expect(screen.getByRole('dialog', { name: 'Hounds of Love' })).toBeTruthy();
    expect(screen.getByTestId('record-facts')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dialog schließen' }));
    fireEvent.click(within(row('r2')).getByRole('button', { name: 'Platte Arrival von Abba öffnen' }));
    expect(screen.getByRole('dialog', { name: 'Arrival' })).toBeTruthy();
  });

  it('Liste: der Künstlername öffnet die Künstlerseite, nicht die Detailansicht; das Menü öffnet sie auch nicht', () => {
    render(
      <>
        <RecordsView />
        <AlbumDetailHost />
      </>,
    );
    // Schmal und breit steht der Name je einmal im DOM (Spalte bzw. unter dem Album).
    fireEvent.click(within(row('r1')).getAllByRole('button', { name: 'Künstler Kate Bush öffnen' })[0]);
    expect(nav().artistRequest?.key).toBe('kate bush');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(row('r1')).getByRole('button', { name: 'Weitere Aktionen für Hounds of Love von Kate Bush' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('Kacheln: Klick auf Cover und Albumtitel öffnet die Detailansicht; Künstlername und Menü sind sichtbar', () => {
    useProfileStore.getState().setRecordLayout('grid');
    render(
      <>
        <RecordsView />
        <AlbumDetailHost />
      </>,
    );
    const tiles = within(screen.getByRole('list', { name: 'Platten' })).getAllByRole('listitem');
    const tile = tiles.find((li) => li.getAttribute('data-record-id') === 'r1') as HTMLElement;
    expect(within(tile).getByRole('button', { name: 'Künstler Kate Bush öffnen' })).toBeTruthy();
    expect(within(tile).getByRole('button', { name: 'Weitere Aktionen für Hounds of Love von Kate Bush' })).toBeTruthy();
    fireEvent.click(within(tile).getByTestId('record-card-cover'));
    expect(screen.getByRole('dialog', { name: 'Hounds of Love' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dialog schließen' }));
    fireEvent.click(within(tile).getByRole('button', { name: 'Platte Hounds of Love von Kate Bush öffnen' }));
    expect(screen.getByRole('dialog', { name: 'Hounds of Love' })).toBeTruthy();
  });

  it('Menü der Zeile: Künstler öffnen und Cover suchen oder ändern', () => {
    render(
      <>
        <RecordsView />
        <AlbumDetailHost />
      </>,
    );
    const open = () => fireEvent.click(within(row('r2')).getByRole('button', { name: 'Weitere Aktionen für Arrival von Abba' }));
    open();
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent?.trim())).toEqual([
      'Künstler öffnen',
      'Platte bearbeiten',
      'Audiodateien hinzufügen',
      'Cover suchen oder ändern',
      'Teilen',
      'Löschen',
    ]);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Künstler öffnen' }));
    expect(nav().artistRequest?.key).toBe('abba');
    open();
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Cover suchen oder ändern' }));
    expect(screen.getByRole('dialog', { name: 'Platte bearbeiten' })).toBeTruthy();
  });
});

describe('Kollektion: Klick-Ziel je nach Dateien', () => {
  const lena = makeTrack('lena', { title: 'Lied', artist: 'Lena Marrow', albumArtist: 'Lena Marrow', album: 'Nachtfahrt' });
  const cards = () => Array.from(document.querySelectorAll('li[data-album-card]')) as HTMLElement[];
  const card = (title: string) => cards().find((li) => li.textContent?.includes(title)) as HTMLElement;

  it('Platte ohne Dateien ("Nur Platte"): die Platten-Detailansicht', () => {
    resetStore([lena]);
    useCodaStore.setState({ records: [bare] });
    render(<App />);
    fireEvent.click(within(card('Arrival')).getByRole('button', { name: /^Album Arrival/ }));
    expect(screen.getByRole('dialog', { name: 'Arrival' })).toBeTruthy();
    expect(screen.getByTestId('record-facts')).toBeTruthy();
    expect(screen.queryByTestId('vinyl-notice')).toBeNull();
  });

  it('Platte mit Dateien: die Album-Ansicht mit Vinyl-Hinweis und Knopf zum Eintrag; Menü "Zum Eintrag"', () => {
    resetStore([lena]);
    useCodaStore.setState({ records: [record('r3', { artist: 'Lena Marrow', album: 'Nachtfahrt' })] });
    render(<App />);
    expect(cards()).toHaveLength(1);
    fireEvent.click(within(card('Nachtfahrt')).getByRole('button', { name: 'Weitere Aktionen für Album Nachtfahrt' }));
    expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent?.trim())).toContain('Zum Eintrag');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.click(within(card('Nachtfahrt')).getByRole('button', { name: /^Album Nachtfahrt/ }));
    expect(screen.getByRole('dialog', { name: 'Nachtfahrt' })).toBeTruthy();
    expect(screen.getByTestId('vinyl-notice').textContent).toContain('Auf Platte in deiner Sammlung');
    expect(screen.queryByTestId('record-facts')).toBeNull();
    expect(screen.getByRole('button', { name: /Eintrag in der Plattensammlung öffnen/ })).toBeTruthy();
  });
});

describe('Künstlerseite: Platten wie Alben', () => {
  const renderPage = (artistKey: string) =>
    render(
      <>
        <ArtistPage artistKey={artistKey} onBack={() => undefined} />
        <AlbumDetailHost />
      </>,
    );
  const lena = (id: string, album: string) =>
    makeTrack(id, { title: `Lied ${id}`, artist: 'Lena Marrow', albumArtist: 'Lena Marrow', album });
  const albumsRow = () => within(screen.getByRole('list', { name: 'Alben' }));

  it('Platte ohne Dateien erscheint neben den Alben, mit Badge "Nur Platte", und öffnet die Platten-Detailansicht', () => {
    resetStore([lena('a', 'Nachtfahrt')]);
    useCodaStore.setState({ records: [record('r1', { artist: 'Lena Marrow', album: 'Frühling' })] });
    renderPage('lena marrow');
    expect(screen.getByText('2 Alben · 1 Titel')).toBeTruthy();
    expect(albumsRow().getByRole('button', { name: /^Album Nachtfahrt/ })).toBeTruthy();
    const recordCard = albumsRow().getByRole('button', { name: /^Album Frühling/ });
    expect(within(recordCard).getByTestId('record-only-badge').textContent).toBe('Nur Platte');
    fireEvent.click(recordCard);
    expect(screen.getByRole('dialog', { name: 'Frühling' })).toBeTruthy();
    expect(screen.getByTestId('record-facts')).toBeTruthy();
  });

  it('Album mit Platte und Dateien bleibt ein Album (nicht doppelt)', () => {
    resetStore([lena('a', 'Nachtfahrt')]);
    useCodaStore.setState({ records: [record('r1', { artist: 'Lena Marrow', album: 'Nachtfahrt' })] });
    renderPage('lena marrow');
    expect(albumsRow().getAllByRole('button', { name: /^Album Nachtfahrt/ })).toHaveLength(1);
    expect(screen.getByText('1 Album · 1 Titel')).toBeTruthy();
    expect(screen.queryByTestId('record-only-badge')).toBeNull();
  });

  it('ein Künstler, den nur die Plattensammlung kennt, hat eine Seite mit seinen Platten (ohne Titelliste)', () => {
    resetStore([lena('a', 'Nachtfahrt')]);
    useCodaStore.setState({ records: [bare, record('r5', { artist: 'ABBA', album: 'Waterloo' })] });
    renderPage('abba');
    expect(screen.getByRole('heading', { level: 2, name: 'Abba' })).toBeTruthy();
    expect(screen.getByText('2 Alben · 0 Titel')).toBeTruthy();
    expect(albumsRow().getAllByRole('button', { name: /^Album / })).toHaveLength(2);
    expect(screen.queryByRole('heading', { name: 'Titel' })).toBeNull();
    fireEvent.click(albumsRow().getByRole('button', { name: /^Album Arrival/ }));
    expect(screen.getByRole('dialog', { name: 'Arrival' })).toBeTruthy();
  });

  it('Quellenfilter "Lokal": Platten haben keine Quelle und fehlen dort', () => {
    resetStore([lena('a', 'Nachtfahrt')]);
    useCodaStore.setState({ records: [record('r1', { artist: 'Lena Marrow', album: 'Frühling' })], sourceFilter: 'local' });
    renderPage('lena marrow');
    expect(albumsRow().queryByRole('button', { name: /^Album Frühling/ })).toBeNull();
    expect(albumsRow().getByRole('button', { name: /^Album Nachtfahrt/ })).toBeTruthy();
  });

  it('einen Künstler ohne Titel und ohne Platte gibt es nicht', () => {
    resetStore([lena('a', 'Nachtfahrt')]);
    renderPage('niemand');
    expect(screen.getByText('Keine Künstler gefunden.')).toBeTruthy();
  });
});

describe('Globale Suche: Platten ohne Dateien', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('findet die Platte als Album und öffnet sie über onOpenAlbum (Platten-Detailansicht)', () => {
    resetStore([makeTrack('x', { artist: 'Tom', album: 'Anderes' })]);
    useCodaStore.setState({ records: [bare] });
    const onOpenAlbum = vi.fn();
    render(<GlobalSearch scope="global" resetKey="home" onOpenAlbum={onOpenAlbum} onOpenArtist={vi.fn()} onOpenPlaylist={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Alles durchsuchen'), { target: { value: 'arrival' } });
    act(() => void vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));
    const option = screen.getByRole('option', { name: /Arrival/ });
    fireEvent.click(option);
    expect(onOpenAlbum).toHaveBeenCalledWith(recordAlbumKey(bare));
  });
});
