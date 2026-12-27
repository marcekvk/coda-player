import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import type { CollectionRecord } from '../types/music';
import { RecordsView } from './RecordsView';

const invoke = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

const picks = vi.hoisted(() => ({ pick: vi.fn(), importAudio: vi.fn() }));
vi.mock('../localSources/importFiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../localSources/importFiles')>()),
  pickAudioFiles: picks.pick,
  importAudioFiles: picks.importAudio,
}));

const state = () => useCodaStore.getState();
const setTauri = (on: boolean) => {
  if (on) {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
  } else {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
};

const record = (id: string, overrides: Partial<CollectionRecord> = {}): CollectionRecord => ({
  id,
  artist: `Künstler ${id}`,
  album: `Album ${id}`,
  format: 'vinyl',
  addedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const rowIds = () =>
  within(screen.getByRole('table', { name: 'Platten' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.getAttribute('data-record-id'));

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore();
  window.confirm = vi.fn(() => true);
  invoke.mockClear();
});
afterEach(() => setTauri(false));

describe('Plattensammlung: Liste mit den neuen Spalten und LP-Nr-Sortierung', () => {
  it('Spalten: LP-Nr, Künstler, Album, Jahr, Label, Größe, RPM, LP\'s, Genre, Stil, Format, Cover, Dateien', () => {
    useCodaStore.setState({
      records: [
        record('r1', {
          lpNumber: 'A-07',
          artist: 'Kate Bush',
          album: 'Hounds of Love',
          year: 1985,
          label: 'EMI',
          formatSize: '12"',
          rpm: 33,
          discCount: 2,
          genres: ['Art Pop', 'Rock'],
          styles: ['Synth'],
        }),
      ],
    });
    render(<RecordsView />);
    const table = within(screen.getByRole('table', { name: 'Platten' }));
    const headers = table.getAllByRole('columnheader').map((th) => th.textContent?.trim());
    expect(headers).toEqual(['LP-Nr', 'Künstler', 'Album', 'Jahr', 'Label', 'Größe', 'RPM', "LP's", 'Genre', 'Stil', 'Format', 'Cover', 'Dateien', 'Aktionen']);
    const cells = table.getAllByRole('row')[1].textContent ?? '';
    for (const text of ['A-07', 'Kate Bush', 'Hounds of Love', '1985', 'EMI', '12"', '33', '2', 'Art Pop, Rock', 'Synth', 'Vinyl']) {
      expect(cells, text).toContain(text);
    }
  });

  it('Standardsortierung nach LP-Nr numerisch-natürlich: "2" vor "10", "A-07" danach, ohne Nummer zuletzt', () => {
    useCodaStore.setState({
      records: [
        record('r10', { lpNumber: '10' }),
        record('rnone'),
        record('rA7', { lpNumber: 'A-07' }),
        record('r2', { lpNumber: '2' }),
      ],
    });
    render(<RecordsView />);
    expect(rowIds()).toEqual(['r2', 'r10', 'rA7', 'rnone']);
    expect(within(screen.getByRole('group', { name: 'Sortierung der Plattensammlung' })).getByRole('button', { name: 'LP-Nr' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('Sortierung wählbar nach Künstler, Album und Jahr (Kapseln links, Umschalter Kacheln | Liste rechts)', () => {
    useCodaStore.setState({
      records: [
        record('a', { artist: 'Zappa', album: 'Alpha', year: 1990, lpNumber: '1' }),
        record('b', { artist: 'Abba', album: 'Zeta', year: 1970, lpNumber: '2' }),
        record('c', { artist: 'Miles', album: 'Mid', year: 1980, lpNumber: '3' }),
      ],
    });
    render(<RecordsView />);
    const sort = screen.getByRole('group', { name: 'Sortierung der Plattensammlung' });
    expect(screen.getByTestId('page-toolbar-filters').contains(sort)).toBe(true);
    expect(screen.getByTestId('page-toolbar-actions').contains(screen.getByRole('group', { name: 'Ansicht der Plattensammlung' }))).toBe(true);
    expect(rowIds()).toEqual(['a', 'b', 'c']);
    fireEvent.click(within(sort).getByRole('button', { name: 'Künstler' }));
    expect(rowIds()).toEqual(['b', 'c', 'a']);
    fireEvent.click(within(sort).getByRole('button', { name: 'Album' }));
    expect(rowIds()).toEqual(['a', 'c', 'b']);
    fireEvent.click(within(sort).getByRole('button', { name: 'Jahr' }));
    expect(rowIds()).toEqual(['b', 'c', 'a']);
    expect(within(sort).getByRole('button', { name: 'Jahr' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('Kacheln: Cover groß, darunter Künstler, Album, LP-Nr', () => {
    useCodaStore.setState({ records: [record('r1', { artist: 'Kate Bush', album: 'Hounds of Love', lpNumber: '12' })] });
    useProfileStore.getState().setRecordLayout('grid');
    try {
      render(<RecordsView />);
      const tile = within(screen.getByRole('list', { name: 'Platten' })).getByRole('listitem');
      // Künstler (Link zur Künstlerseite), Album (Knopf zur Detailansicht), LP-Nr.
      expect(within(tile).getByRole('button', { name: 'Künstler Kate Bush öffnen' }).textContent).toBe('Kate Bush');
      expect(within(tile).getByRole('button', { name: /Hounds of Love von Kate Bush öffnen/ }).textContent).toBe('Hounds of Love');
      expect(Array.from(tile.querySelectorAll('p')).map((p) => p.textContent)).toEqual(['Kate Bush', 'LP 12']);
      expect(tile.querySelector('.aspect-square')).toBeTruthy();
    } finally {
      useProfileStore.getState().setRecordLayout('list');
    }
  });

  it('die Suche (searchQuery der globalen Suche) findet nach LP-Nr, Genre und Stil', () => {
    useCodaStore.setState({
      records: [record('r1', { lpNumber: 'A-07' }), record('r2', { genres: ['Krautrock'] }), record('r3', { styles: ['Shoegaze'] })],
    });
    render(<RecordsView />);
    const search = (query: string) => {
      act(() => state().setSearchQuery(query));
      return rowIds();
    };
    expect(search('a-07')).toEqual(['r1']);
    expect(search('kraut')).toEqual(['r2']);
    expect(search('SHOEGAZE')).toEqual(['r3']);
    expect(search('')).toHaveLength(3);
  });
});

describe('Dateien-Badge und Verknüpfung über den Album-Schlüssel', () => {
  const tracks = [
    makeTrack('t1', { artist: 'Kate Bush', albumArtist: 'Kate Bush', album: 'Hounds of Love' }),
    makeTrack('t2', { artist: 'Kate Bush', albumArtist: 'Kate Bush', album: 'Hounds of Love' }),
    makeTrack('t3', { artist: 'Zappa', albumArtist: 'Zappa', album: 'Joe', sources: ['spotify'], activeSource: 'spotify' }),
  ];
  const records = [
    record('r1', { artist: 'Kate Bush', album: 'Hounds of Love' }),
    record('r2', { artist: 'Zappa', album: 'Joe' }), // nur Spotify: verknüpft, aber keine Dateien
    record('r3', { artist: 'Ohne', album: 'Titel' }),
  ];

  it('das Badge "Dateien" erscheint nur bei Platten mit lokalen Titeln desselben Albums (Liste und Kachel)', () => {
    resetStore(tracks);
    useCodaStore.setState({ records });
    render(<RecordsView />);
    const row = (id: string) => within(document.querySelector(`tr[data-record-id="${id}"]`) as HTMLElement);
    expect(row('r1').getByTestId('record-files-badge').getAttribute('title')).toBe('2 Dateien verknüpft');
    expect(row('r2').queryByTestId('record-files-badge')).toBeNull();
    expect(row('r3').queryByTestId('record-files-badge')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kacheln' }));
    expect(within(document.querySelector('li[data-record-id="r1"]') as HTMLElement).getByTestId('record-files-badge')).toBeTruthy();
    expect(within(document.querySelector('li[data-record-id="r3"]') as HTMLElement).queryByTestId('record-files-badge')).toBeNull();
    act(() => useProfileStore.getState().setRecordLayout('list'));
  });

  it('die Verknüpfung folgt den Titeln: Dateien dazu = Badge dazu, Titel weg = Badge weg (nichts wird doppelt gespeichert)', () => {
    resetStore([]);
    useCodaStore.setState({ records: [records[0]] });
    render(<RecordsView />);
    expect(screen.queryByTestId('record-files-badge')).toBeNull();
    act(() => useCodaStore.setState({ tracks: [tracks[0]] }));
    expect(screen.getByTestId('record-files-badge').getAttribute('title')).toBe('1 Datei verknüpft');
    act(() => useCodaStore.setState({ tracks: [] }));
    expect(screen.queryByTestId('record-files-badge')).toBeNull();
    expect(Object.keys(state().records[0]).some((key) => /file|track/i.test(key))).toBe(false);
  });

  describe('"Im Finder zeigen" im Drei-Punkte-Menü', () => {
    const withPaths = [
      makeTrack('t1', { artist: 'Kate Bush', albumArtist: 'Kate Bush', album: 'Hounds of Love', localPath: '/Musik/Kate/Hounds/01.flac' }),
    ];
    const openMenu = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Weitere Aktionen für Hounds of Love von Kate Bush' }));
      return within(screen.getByRole('menu'));
    };

    it('nur in der App und nur mit Dateien; Klick ruft das Backend mit dem Pfad', async () => {
      setTauri(true);
      resetStore(withPaths);
      useCodaStore.setState({ records: [records[0]] });
      render(<RecordsView />);
      fireEvent.click(openMenu().getByRole('menuitem', { name: 'Im Finder zeigen' }));
      await waitFor(() => expect(invoke).toHaveBeenCalledWith('local_reveal', { path: '/Musik/Kate/Hounds/01.flac' }));
    });

    it('im Browser: kein Eintrag (aber "Audiodateien hinzufügen")', () => {
      setTauri(false);
      resetStore(withPaths);
      useCodaStore.setState({ records: [records[0]] });
      render(<RecordsView />);
      const menu = openMenu();
      expect(menu.queryByRole('menuitem', { name: 'Im Finder zeigen' })).toBeNull();
      expect(menu.getByRole('menuitem', { name: 'Audiodateien hinzufügen' })).toBeTruthy();
    });

    it('in der App, aber ohne Dateien (oder Dateien ohne Pfad): kein Eintrag', () => {
      setTauri(true);
      resetStore([makeTrack('t1', { artist: 'Kate Bush', albumArtist: 'Kate Bush', album: 'Hounds of Love' })]);
      useCodaStore.setState({ records: [records[0]] });
      const { unmount } = render(<RecordsView />);
      expect(openMenu().queryByRole('menuitem', { name: 'Im Finder zeigen' })).toBeNull();
      unmount();
      resetStore([]);
      useCodaStore.setState({ records: [records[0]] });
      render(<RecordsView />);
      expect(openMenu().queryByRole('menuitem', { name: 'Im Finder zeigen' })).toBeNull();
    });
  });
});

describe('Kollektion: Platten als Alben (auch ohne Dateien)', () => {
  const lena = makeTrack('t1', { title: 'Lied', artist: 'Lena Marrow', albumArtist: 'Lena Marrow', album: 'Nachtfahrt' });
  const cards = () => Array.from(document.querySelectorAll('li[data-album-card]')) as HTMLElement[];
  const card = (title: string) => cards().find((li) => li.textContent?.includes(title)) as HTMLElement;
  const only = record('r1', { artist: 'Nur auf Platte', album: 'Ohne MP3', year: 1984, label: 'EMI', lpNumber: '7', coverUrl: 'https://example.test/c.jpg' });

  beforeEach(() => {
    resetStore([lena]);
    useCodaStore.setState({ records: [only] });
  });

  it('Alben-Modus: die Platte steht als Album mit Badge "Nur Platte", Jahr und Label statt Titelzahl, Cover der Platte', () => {
    render(<App />);
    expect(cards()).toHaveLength(2);
    const li = card('Ohne MP3');
    expect(within(li).getByTestId('record-only-badge').textContent).toBe('Nur Platte');
    expect(within(li).queryByTestId('vinyl-badge')).toBeNull();
    expect(li.textContent).toContain('1984 · EMI');
    expect(li.textContent).not.toContain('Titel');
    expect(li.querySelector('img')?.getAttribute('src')).toBe('https://example.test/c.jpg');
    // Das Album aus Titeln hat kein solches Badge.
    expect(within(card('Nachtfahrt')).queryByTestId('record-only-badge')).toBeNull();
  });

  it('sortiert nach Künstler zusammen mit den übrigen Alben', () => {
    render(<App />);
    expect(cards().map((li) => li.querySelector('span.text-sm.font-semibold')?.textContent)).toEqual(['Nachtfahrt', 'Ohne MP3']);
  });

  it('Titel-Modus: die Platte ohne Titel erscheint nicht, es gibt keine erfundenen Titel', () => {
    render(<App />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Ansicht der Kollektion' })).getByRole('button', { name: 'Titel' }));
    expect(screen.queryByText('Ohne MP3')).toBeNull();
    expect(screen.getByText('Lied')).toBeTruthy();
    expect(state().tracks).toHaveLength(1);
  });

  it('Quellenfilter: "Alle" zeigt die Platte, "Lokal" und "Spotify" nicht (Platten haben keine Quelle)', () => {
    resetStore([lena, makeTrack('t2', { artist: 'Zappa', albumArtist: 'Zappa', album: 'Joe', sources: ['spotify'], activeSource: 'spotify' })]);
    useCodaStore.setState({ records: [only] });
    render(<App />);
    const chips = () => screen.getByRole('group', { name: /Quelle/ });
    expect(cards().some((li) => li.textContent?.includes('Ohne MP3'))).toBe(true);
    fireEvent.click(within(chips()).getByRole('button', { name: 'Lokal' }));
    expect(cards().some((li) => li.textContent?.includes('Ohne MP3'))).toBe(false);
    fireEvent.click(within(chips()).getByRole('button', { name: 'Spotify' }));
    expect(cards().some((li) => li.textContent?.includes('Ohne MP3'))).toBe(false);
    fireEvent.click(within(chips()).getByRole('button', { name: 'Alle' }));
    expect(cards().some((li) => li.textContent?.includes('Ohne MP3'))).toBe(true);
  });

  it('Suche in der Kollektion findet die Platte über Künstler, Album, Label, LP-Nr, Genre und Stil', () => {
    useCodaStore.setState({ records: [{ ...only, genres: ['Krautrock'], styles: ['Motorik'] }] });
    render(<App />);
    for (const hit of ['nur auf', 'ohne mp3', 'emi', 'krautrock', 'motorik']) {
      act(() => state().setSearchQuery(hit));
      expect(cards().some((li) => li.textContent?.includes('Ohne MP3')), hit).toBe(true);
    }
    act(() => state().setSearchQuery('zzz'));
    expect(cards()).toHaveLength(0);
  });

  it('Platte mit Dateien: kein zweites Album, Vinyl-Badge wie bisher; ohne Vinyl-Format kein Badge', () => {
    useCodaStore.setState({ records: [record('r2', { artist: 'Lena Marrow', album: 'Nachtfahrt' })] });
    const { unmount } = render(<App />);
    expect(cards()).toHaveLength(1);
    expect(within(card('Nachtfahrt')).getByTestId('vinyl-badge').textContent).toBe('Vinyl');
    expect(within(card('Nachtfahrt')).queryByTestId('record-only-badge')).toBeNull();
    unmount();
    useCodaStore.setState({ records: [record('r2', { artist: 'Lena Marrow', album: 'Nachtfahrt', format: 'cd' })] });
    render(<App />);
    expect(cards()).toHaveLength(1);
    expect(within(card('Nachtfahrt')).queryByTestId('vinyl-badge')).toBeNull();
  });

  it('Detail der Platte ohne Titel (Klick auf die Kollektion-Karte): Platten-Ansicht ohne Abspielaktionen; Rückseite "Keine Dateien verknüpft" mit Knopf, keine erfundenen Titel', () => {
    render(<App />);
    fireEvent.click(within(card('Ohne MP3')).getByRole('button', { name: /^Album Ohne MP3/ }));
    const dialog = within(screen.getByRole('dialog', { name: 'Ohne MP3' }));
    expect(dialog.getByTestId('record-facts').textContent).toContain('LP 7');
    expect(dialog.getAllByRole('button', { name: 'Audiodateien hinzufügen' }).length).toBeGreaterThan(0);
    // Keine Titel, keine Abspielaktionen.
    expect(dialog.queryByRole('button', { name: 'Abspielen' })).toBeNull();
    expect(dialog.queryByRole('button', { name: 'Zufällig' })).toBeNull();
    expect(dialog.queryAllByTestId('album-row')).toHaveLength(0);
    fireEvent.click(dialog.getByRole('button', { name: 'Titelliste (Rückseite)' }));
    expect(dialog.getByTestId('record-no-files').textContent).toContain('Keine Dateien verknüpft');
    expect(dialog.queryAllByTestId('album-row')).toHaveLength(0);
  });

  it('Englisch: "Record only" und "Add audio files"', () => {
    useProfileStore.getState().setLocale('en');
    try {
      render(<App />);
      expect(within(card('Ohne MP3')).getByTestId('record-only-badge').textContent).toBe('Record only');
      fireEvent.click(within(card('Ohne MP3')).getByRole('button', { name: /^Open album Ohne MP3/ }));
      const dialog = within(screen.getByRole('dialog', { name: 'Ohne MP3' }));
      expect(dialog.getAllByRole('button', { name: 'Add audio files' }).length).toBeGreaterThan(0);
      expect(dialog.getByTestId('record-facts').textContent).toContain('LP 7');
    } finally {
      useProfileStore.getState().setLocale('de');
    }
  });

  it('kommen Titel zum Album dazu, wird der Dialog zum normalen Album (mit Titelliste)', () => {
    render(<App />);
    fireEvent.click(within(card('Ohne MP3')).getByRole('button', { name: /^Album Ohne MP3/ }));
    expect(screen.getByTestId('record-facts')).toBeTruthy();
    act(() =>
      useCodaStore.setState({
        tracks: [lena, makeTrack('t9', { title: 'Neu', artist: 'Nur auf Platte', albumArtist: 'Nur auf Platte', album: 'Ohne MP3' })],
      }),
    );
    expect(screen.queryByTestId('record-facts')).toBeNull();
    expect(screen.getByRole('button', { name: 'Abspielen' })).toBeTruthy();
  });

  it('Menü der Karte: "Ins Regal legen" (das Regal trägt auch Platten ohne Titel) und "Zum Eintrag"', () => {
    render(<App />);
    fireEvent.click(within(card('Ohne MP3')).getByRole('button', { name: 'Weitere Aktionen für Album Ohne MP3' }));
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent?.trim());
    expect(items).toEqual(['Ins Regal legen', 'Auf die Wunschliste', 'Zum Eintrag']);
  });
});

describe('Audiodateien hinzufügen in der macOS-App (Dateidialog, dann verbinden/kopieren/verschieben)', () => {
  beforeEach(() => {
    picks.pick.mockReset();
    picks.importAudio.mockReset();
    setTauri(true);
    useCodaStore.setState({ records: [record('r1', { artist: 'Lena Marrow', album: 'Nachtfahrt' })] });
  });

  const start = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Weitere Aktionen für Nachtfahrt von Lena Marrow' }));
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Audiodateien hinzufügen' }));
  };

  it('Dateidialog -> Importdialog (derselbe wie im +-Menü) -> Import mit Rückfall Künstler/Album der Platte', async () => {
    picks.pick.mockResolvedValue(['/Musik/a.flac', '/Musik/b.flac']);
    picks.importAudio.mockResolvedValue({ added: 2, updated: 0, failed: [], paths: [] });
    render(<RecordsView />);
    start();
    expect(await screen.findByRole('dialog', { name: 'Dateien hinzufügen' })).toBeTruthy();
    expect(picks.pick).toHaveBeenCalledTimes(1);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Hinzufügen' })));
    expect(picks.importAudio).toHaveBeenCalledWith(['/Musik/a.flac', '/Musik/b.flac'], 'link', { artist: 'Lena Marrow', album: 'Nachtfahrt' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('abgebrochener Dateidialog: nichts passiert', async () => {
    picks.pick.mockResolvedValue(null);
    render(<RecordsView />);
    start();
    await waitFor(() => expect(picks.pick).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(picks.importAudio).not.toHaveBeenCalled();
  });

  it('nach dem Import bleibt die Platte über den Album-Schlüssel verknüpft, auch wenn die Tags ein anderes Album nennen', async () => {
    picks.pick.mockResolvedValue(['/Musik/a.flac']);
    picks.importAudio.mockImplementation(async () => {
      state().addTrackToCoda({ isrc: '', title: 'Lied', artist: 'L. Marrow', album: 'Night Drive', durationSec: 10, coverUrl: '', source: 'local' });
      useCodaStore.setState((current) => ({ tracks: current.tracks.map((track) => ({ ...track, localPath: '/Musik/a.flac' })) }));
      return { added: 1, updated: 0, failed: [], paths: ['/Musik/a.flac'] };
    });
    render(<RecordsView />);
    start();
    await screen.findByRole('dialog');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Hinzufügen' })));
    expect(state().records[0].linkedAlbumKey).toBeTruthy();
    expect(screen.getByTestId('record-files-badge')).toBeTruthy();
  });
});
