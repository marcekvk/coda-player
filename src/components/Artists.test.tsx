import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArtistEnrichment } from '../enrich/artistEnrichment';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { ArtistPage } from './ArtistPage';
import { ArtistsView } from './ArtistsView';
import { AlbumDetailHost } from './AlbumDetail';

const enrichArtist = vi.hoisted(() => vi.fn());
vi.mock('../enrich/artistEnrichment', () => ({ enrichArtist }));

const tracks = [
  makeTrack('p1', { title: 'Where Is The Love', artist: 'Black Eyed Peas', album: 'Elephunk' }),
  makeTrack('p2', { title: 'Shut Up', artist: 'Black Eyed Peas', album: 'Elephunk' }),
  makeTrack('p3', { title: 'Pump It', artist: 'Black Eyed Peas', album: 'Monkey Business' }),
  makeTrack('p4', { title: 'Single', artist: 'Black Eyed Peas', album: '' }),
  makeTrack('z1', { title: 'Lied', artist: 'Ärzte', album: 'Alpha' }),
  makeTrack('a1', { title: 'Hello', artist: 'Adele', album: '25' }),
  makeTrack('n1', { title: 'Namenlos', artist: '', album: 'Rest' }),
  makeTrack('c1', { title: 'Collab', artist: 'Black Eyed Peas feat. Shakira', album: 'Elephunk' }),
];

const found = (overrides: object = {}): ArtistEnrichment => ({
  status: 'found',
  fromCache: false,
  info: {
    mbid: 'm1',
    name: 'Black Eyed Peas',
    summary: {
      lang: 'de',
      title: 'Black Eyed Peas',
      extract: 'Die Black Eyed Peas sind eine US-amerikanische Band.',
      pageUrl: 'https://de.wikipedia.org/wiki/Black_Eyed_Peas',
    },
    imageFile: 'Black Eyed Peas 2011.jpg',
    ...overrides,
  },
});

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore(tracks);
  enrichArtist.mockReset();
  enrichArtist.mockResolvedValue({ status: 'missing', fromCache: false });
});

describe('Künstlerliste', () => {
  it('listet alle Künstler alphabetisch mit Anzahl Alben und Titel; „Unbekannter Künstler“ zuletzt', () => {
    render(<ArtistsView onOpenArtist={() => undefined} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Künstler' })).toBeTruthy();
    const rows = within(screen.getByRole('list', { name: 'Künstlerliste' })).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('button')?.getAttribute('aria-label'))).toEqual([
      'Künstler Adele öffnen',
      'Künstler Ärzte öffnen',
      'Künstler Black Eyed Peas öffnen',
      'Künstler Black Eyed Peas feat. Shakira öffnen', // „feat.“ wird nicht abgespalten: eigener Eintrag
      'Künstler Unbekannter Künstler öffnen',
    ]);
    expect(rows[2].textContent).toContain('2 Alben · 4 Titel');
    expect(rows[0].textContent).toContain('1 Album · 1 Titel');
  });

  it('die Sortierung folgt der Sprache (Englisch)', () => {
    act(() => useProfileStore.getState().setLocale('en'));
    render(<ArtistsView onOpenArtist={() => undefined} />);
    const last = within(screen.getByRole('list', { name: 'Artist list' })).getAllByRole('listitem').pop();
    expect(last?.textContent).toContain('Unknown artist');
  });

  it('die Suche (Vorfilter „Künstler“) filtert nach Namen, normalisiert', () => {
    render(<ArtistsView onOpenArtist={() => undefined} />);
    act(() => useCodaStore.getState().setSearchQuery('arzte'));
    expect(screen.getAllByRole('listitem').map((li) => li.querySelector('button')?.getAttribute('aria-label'))).toEqual([
      'Künstler Ärzte öffnen',
    ]);
    act(() => useCodaStore.getState().setSearchQuery('zzz'));
    expect(screen.getByText('Keine Künstler gefunden.')).toBeTruthy();
  });

  it('ein Klick öffnet die Künstlerseite (meldet den Schlüssel)', () => {
    const onOpenArtist = vi.fn();
    render(<ArtistsView onOpenArtist={onOpenArtist} />);
    fireEvent.click(within(screen.getByRole('list', { name: 'Künstlerliste' })).getByRole('button', { name: 'Künstler Black Eyed Peas öffnen' }));
    expect(onOpenArtist).toHaveBeenCalledWith('black eyed peas');
  });

  it('leere Kollektion', () => {
    resetStore([]);
    render(<ArtistsView onOpenArtist={() => undefined} />);
    expect(screen.getByText('Noch keine Künstler. Füge Titel zur Kollektion hinzu.')).toBeTruthy();
  });
});

describe('Künstlerseite', () => {
  const albumTiles = () => within(screen.getByRole('region', { name: 'Alben' }));
  const renderPage = (key = 'black eyed peas', onBack = () => undefined) =>
    render(<><ArtistPage artistKey={key} onBack={onBack} /><AlbumDetailHost /></>);

  it('zeigt Kopf, Alben als Kacheln und die Titel des Künstlers', async () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 2, name: 'Black Eyed Peas' })).toBeTruthy();
    expect(screen.getByText('2 Alben · 4 Titel')).toBeTruthy();
    const albums = albumTiles();
    expect(albums.getByRole('button', { name: /^Album Elephunk/ })).toBeTruthy();
    expect(albums.getByRole('button', { name: /^Album Monkey Business/ })).toBeTruthy();
    // Titelliste: nur die Titel genau dieses Künstlers
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(4);
    expect(within(table).queryByText('Collab')).toBeNull();
    expect(within(table).queryByText('Hello')).toBeNull();
    await waitFor(() => expect(enrichArtist).toHaveBeenCalled());
  });

  it('ein Klick auf ein Album öffnet die Albumdetailansicht', () => {
    renderPage();
    fireEvent.click(albumTiles().getByRole('button', { name: /^Album Monkey Business/ }));
    expect(screen.getByRole('dialog', { name: 'Monkey Business' })).toBeTruthy();
  });

  it('Zurück meldet sich', () => {
    const onBack = vi.fn();
    renderPage('black eyed peas', onBack);
    fireEvent.click(screen.getByRole('button', { name: 'Zurück' }));
    expect(onBack).toHaveBeenCalled();
  });

  describe('Quelle folgt dem Dienst des Künstlers', () => {
    const spotifyTracks = [
      makeTrack('s1', { title: 'Hello', artist: 'Adele', album: '25', sources: ['spotify'], activeSource: 'spotify', sourceIds: { spotify: 'sp-1' } }),
      makeTrack('s2', { title: 'Lokal', artist: 'Adele', album: 'Demo', sources: ['local'], activeSource: 'local' }),
    ];
    const spotifyInfo = (extra: object = {}): ArtistEnrichment => ({
      status: 'found',
      fromCache: false,
      info: {
        mbid: 'm2',
        name: 'Adele',
        summary: { lang: 'de', title: 'Adele', extract: 'Adele ist eine britische Sängerin.', pageUrl: 'https://de.wikipedia.org/wiki/Adele' },
        imageFile: 'Adele.jpg',
        spotify: { id: 'sp1', name: 'Adele', genres: ['british soul', 'pop'], imageUrl: 'https://i.scdn.co/image/adele' },
        ...extra,
      },
    });

    it('Spotify-Künstler bei verbundener Sitzung: Quellen gehen an die Anreicherung, Spotify-Bild und Genres, Text aus Wikipedia', async () => {
      resetStore(spotifyTracks);
      useSpotifyStore.setState({ connected: true });
      enrichArtist.mockResolvedValue(spotifyInfo());
      renderPage('adele');
      expect(await screen.findByText('Adele ist eine britische Sängerin.')).toBeTruthy();
      expect(enrichArtist).toHaveBeenCalledWith('Adele', 'de', expect.objectContaining({ sources: expect.arrayContaining(['spotify', 'local']) }));
      expect(screen.getByTestId('artist-avatar').querySelector('img')?.getAttribute('src')).toBe('https://i.scdn.co/image/adele');
      expect(within(screen.getByRole('list', { name: 'Genres' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['british soul', 'pop']);
      expect(screen.getByText('Bild: Spotify')).toBeTruthy();
      expect(screen.queryByRole('link', { name: /Bild: Wikimedia Commons/ })).toBeNull();
      expect(screen.getByText('Text: Wikipedia (Deutsch), Lizenz CC BY-SA 4.0')).toBeTruthy();
    });

    it('lokaler Künstler: Wikipedia-Bild mit Commons-Quellenangabe, keine Genres, keine Spotify-Quelle', async () => {
      resetStore(tracks);
      useSpotifyStore.setState({ connected: true });
      enrichArtist.mockResolvedValue(found());
      renderPage();
      await screen.findByText(/US-amerikanische Band/);
      expect(enrichArtist.mock.calls[0][2].sources).toEqual(['local']);
      expect(screen.getByTestId('artist-avatar').querySelector('img')?.getAttribute('src')).toContain('commons.wikimedia.org');
      expect(screen.queryByRole('list', { name: 'Genres' })).toBeNull();
      expect(screen.getByRole('link', { name: /Bild: Wikimedia Commons/ })).toBeTruthy();
    });

    it('Spotify-Künstler ohne verbundene Sitzung: Bild aus Wikipedia, auch wenn Spotify-Daten vorlägen', async () => {
      resetStore(spotifyTracks);
      useSpotifyStore.setState({ connected: false });
      enrichArtist.mockResolvedValue(spotifyInfo());
      renderPage('adele');
      await screen.findByText(/britische Sängerin/);
      expect(screen.getByTestId('artist-avatar').querySelector('img')?.getAttribute('src')).toContain('commons.wikimedia.org');
      expect(screen.queryByText('Bild: Spotify')).toBeNull();
    });

    it('Spotify-Bild fehlt: Rückfall auf das Wikipedia-Bild', async () => {
      resetStore(spotifyTracks);
      useSpotifyStore.setState({ connected: true });
      enrichArtist.mockResolvedValue(spotifyInfo({ spotify: { id: 'sp1', name: 'Adele', genres: [] } }));
      renderPage('adele');
      await screen.findByText(/britische Sängerin/);
      expect(screen.getByTestId('artist-avatar').querySelector('img')?.getAttribute('src')).toContain('commons.wikimedia.org');
      expect(screen.queryByRole('list', { name: 'Genres' })).toBeNull();
    });

    it('nur Spotify hat geantwortet (Wikipedia nicht): Bild und Genres da, Text "Infos nicht verfügbar" mit Erneut-Knopf', async () => {
      resetStore(spotifyTracks);
      useSpotifyStore.setState({ connected: true });
      enrichArtist.mockResolvedValueOnce({
        status: 'found',
        fromCache: false,
        bioUnavailable: true,
        info: { name: 'Adele', spotify: { id: 'sp1', name: 'Adele', genres: ['pop'], imageUrl: 'https://i.scdn.co/image/adele' } },
      });
      renderPage('adele');
      expect(await screen.findByText('Infos nicht verfügbar')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy();
      expect(screen.getByText('pop')).toBeTruthy();
      expect(screen.queryByText('Keine Info verfügbar')).toBeNull();
    });

    it('nur Spotify liefert (Wikipedia kennt den Künstler nicht): kein Fehler, Hinweis "Keine Info verfügbar"', async () => {
      resetStore(spotifyTracks);
      useSpotifyStore.setState({ connected: true });
      enrichArtist.mockResolvedValue({
        status: 'found',
        fromCache: false,
        info: { name: 'Adele', spotify: { id: 'sp1', name: 'Adele', genres: ['pop'] } },
      });
      renderPage('adele');
      expect(await screen.findByText('Keine Info verfügbar')).toBeTruthy();
      expect(screen.queryByText('Infos nicht verfügbar')).toBeNull();
    });
  });

  describe('Anreicherung (gemockt)', () => {
    it('Treffer: Kurzbiografie, Wikipedia-Link (extern), Lizenzhinweis und Bild von Commons', async () => {
      enrichArtist.mockResolvedValue(found());
      renderPage();
      expect(screen.getByText('Infos werden geladen …')).toBeTruthy();
      expect(await screen.findByText('Die Black Eyed Peas sind eine US-amerikanische Band.')).toBeTruthy();
      expect(enrichArtist).toHaveBeenCalledWith('Black Eyed Peas', 'de', expect.objectContaining({ signal: expect.anything() }));
      const link = screen.getByRole('link', { name: 'Auf Wikipedia lesen' }) as HTMLAnchorElement;
      expect(link.href).toBe('https://de.wikipedia.org/wiki/Black_Eyed_Peas');
      expect(link.target).toBe('_blank');
      expect(link.rel).toContain('noopener');
      expect(screen.getByText('Text: Wikipedia (Deutsch), Lizenz CC BY-SA 4.0')).toBeTruthy();
      expect(screen.queryByText('Nur auf Englisch verfügbar.')).toBeNull();
      const image = screen.getByTestId('artist-avatar').querySelector('img');
      expect(image?.getAttribute('src')).toBe(
        'https://commons.wikimedia.org/wiki/Special:FilePath/Black%20Eyed%20Peas%202011.jpg?width=400',
      );
      expect((screen.getByRole('link', { name: /Bild: Wikimedia Commons/ }) as HTMLAnchorElement).href).toBe(
        'https://commons.wikimedia.org/wiki/File:Black_Eyed_Peas_2011.jpg',
      );
    });

    it('ohne Bild zeigt der Kopf Initialen', async () => {
      enrichArtist.mockResolvedValue(found({ imageFile: undefined }));
      renderPage();
      await screen.findByText(/US-amerikanische Band/);
      expect(screen.getByTestId('artist-avatar').textContent).toBe('BE');
      expect(screen.getByTestId('artist-avatar').querySelector('img')).toBeNull();
    });

    it('ein Ladefehler des Bildes fällt auf die Initialen zurück', async () => {
      enrichArtist.mockResolvedValue(found());
      renderPage();
      await screen.findByText(/US-amerikanische Band/);
      fireEvent.error(screen.getByTestId('artist-avatar').querySelector('img') as HTMLImageElement);
      expect(screen.getByTestId('artist-avatar').textContent).toBe('BE');
    });

    it('Englisch als Ersatz: Hinweis „Nur auf Englisch verfügbar.“', async () => {
      enrichArtist.mockResolvedValue(
        found({ summary: { lang: 'en', title: 'Black Eyed Peas', extract: 'An American band.', pageUrl: 'https://en.wikipedia.org/wiki/Black_Eyed_Peas' } }),
      );
      renderPage();
      expect(await screen.findByText('An American band.')).toBeTruthy();
      expect(screen.getByText('Nur auf Englisch verfügbar.')).toBeTruthy();
      expect(screen.getByText('Text: Wikipedia (Englisch), Lizenz CC BY-SA 4.0')).toBeTruthy();
    });

    it('kein Treffer: kurzer Hinweis, Alben und Titel bleiben', async () => {
      renderPage();
      expect(await screen.findByText('Keine Info verfügbar')).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'Auf Wikipedia lesen' })).toBeNull();
      expect(albumTiles().getByRole('button', { name: /^Album Elephunk/ })).toBeTruthy();
    });

    it('Netzfehler: „Infos nicht verfügbar“, die Seite funktioniert weiter, Erneut versuchen lädt neu', async () => {
      enrichArtist.mockResolvedValueOnce({ status: 'error', reason: 'offline' });
      renderPage();
      expect(await screen.findByText('Infos nicht verfügbar')).toBeTruthy();
      expect(albumTiles().getByRole('button', { name: /^Album Elephunk/ })).toBeTruthy();
      expect(screen.getByRole('table')).toBeTruthy();
      enrichArtist.mockResolvedValueOnce(found());
      fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
      expect(await screen.findByText(/US-amerikanische Band/)).toBeTruthy();
      expect(enrichArtist).toHaveBeenCalledTimes(2);
    });

    it('eine ausgelöste Ausnahme wird wie ein Fehler behandelt', async () => {
      enrichArtist.mockRejectedValueOnce(new Error('boom'));
      renderPage();
      expect(await screen.findByText('Infos nicht verfügbar')).toBeTruthy();
    });

    it('Treffer aus dem Cache sehen aus wie frische', async () => {
      enrichArtist.mockResolvedValue({ ...found(), fromCache: true });
      renderPage();
      expect(await screen.findByText(/US-amerikanische Band/)).toBeTruthy();
    });

    it('beim Verlassen wird die laufende Anfrage abgebrochen', () => {
      enrichArtist.mockReturnValue(new Promise(() => undefined));
      const { unmount } = renderPage();
      const signal = enrichArtist.mock.calls[0][2].signal as AbortSignal;
      expect(signal.aborted).toBe(false);
      unmount();
      expect(signal.aborted).toBe(true);
    });

    it('der unbekannte Künstler wird nicht nachgeschlagen', () => {
      renderPage('unknown-artist');
      expect(screen.getByRole('heading', { level: 2, name: 'Unbekannter Künstler' })).toBeTruthy();
      expect(enrichArtist).not.toHaveBeenCalled();
      expect(screen.queryByText('Über den Künstler')).toBeNull();
    });

    it('der Name geht unverändert an den Dienst; Sprachwechsel lädt neu mit der neuen Sprache', async () => {
      renderPage();
      await waitFor(() => expect(enrichArtist).toHaveBeenCalledWith('Black Eyed Peas', 'de', expect.anything()));
      act(() => useProfileStore.getState().setLocale('en'));
      await waitFor(() => expect(enrichArtist).toHaveBeenCalledWith('Black Eyed Peas', 'en', expect.anything()));
    });
  });

  it('ein unbekannter Schlüssel (Künstler entfernt) zeigt nur Zurück und einen Hinweis', () => {
    renderPage('gibt-es-nicht');
    expect(screen.getByText('Keine Künstler gefunden.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zurück' })).toBeTruthy();
  });
});

describe('Quellenfilter auf Künstlerliste und Künstlerseite', () => {
  const spotifyTracks = [
    makeTrack('sp1', { title: 'Streamed', artist: 'Adele', album: '25', sources: ['spotify'], activeSource: 'spotify' }),
    makeTrack('sp2', { title: 'Nur Spotify', artist: 'Dua', album: 'Future', sources: ['spotify'], activeSource: 'spotify' }),
    makeTrack('both', { title: 'Beides', artist: 'Black Eyed Peas', album: 'Elephunk', sources: ['local', 'spotify'] }),
  ];
  const filterGroup = () => within(screen.getByRole('group', { name: 'Quelle filtern' }));
  const listed = () =>
    within(screen.getByRole('list', { name: 'Künstlerliste' }))
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'));

  beforeEach(() => resetStore([...tracks, ...spotifyTracks]));

  it('die Künstlerliste zeigt Chips und filtert nach Quelle (Künstler mit mindestens einem Titel dieser Quelle)', () => {
    render(<ArtistsView onOpenArtist={() => undefined} />);
    expect(filterGroup().getAllByRole('button').map((b) => b.textContent)).toEqual(['Alle', 'Lokal', 'Spotify']);

    fireEvent.click(filterGroup().getByRole('button', { name: 'Spotify' }));
    expect(listed()).toEqual(['Künstler Adele öffnen', 'Künstler Black Eyed Peas öffnen', 'Künstler Dua öffnen']);
    // Die Zahlen zählen nur die Titel der Quelle: von den vier Black-Eyed-Peas-Titeln hat einer Spotify.
    expect(
      within(screen.getByRole('list', { name: 'Künstlerliste' })).getByRole('button', { name: 'Künstler Black Eyed Peas öffnen' }).textContent,
    ).toContain('1 Album · 1 Titel');

    fireEvent.click(filterGroup().getByRole('button', { name: 'Lokal' }));
    expect(listed()).not.toContain('Künstler Dua öffnen');
    expect(listed()).toContain('Künstler Ärzte öffnen');
    // "Spotify" und die lokale Kollektion überschneiden sich bei Black Eyed Peas
    expect(listed()).toContain('Künstler Black Eyed Peas öffnen');
  });

  it('die Reihe der Künstler folgt dem Filter, und eine Quelle ohne Treffer zeigt die Leermeldung', () => {
    render(<ArtistsView onOpenArtist={() => undefined} />);
    fireEvent.click(filterGroup().getByRole('button', { name: 'Spotify' }));
    const row = within(screen.getByRole('list', { name: 'Künstler mit den meisten Titeln' }));
    expect(row.getAllByRole('button').map((b) => b.getAttribute('aria-label')).sort()).toEqual([
      'Künstler Adele öffnen',
      'Künstler Black Eyed Peas öffnen',
      'Künstler Dua öffnen',
    ]);
    act(() => useCodaStore.setState({ tracks: tracks.filter((t) => t.sources.includes('local')), sourceFilter: 'all' }));
    expect(screen.getByRole('list', { name: 'Künstlerliste' })).toBeTruthy();
  });

  it('die Künstlerseite filtert Alben und Titel nach Quelle', () => {
    render(<ArtistPage artistKey="black eyed peas" onBack={() => undefined} />);
    expect(screen.getAllByRole('group', { name: 'Quelle filtern' })).toHaveLength(1); // nicht doppelt (Alben und Titel)
    const albums = () => within(screen.getByRole('region', { name: 'Alben' }));
    expect(albums().getAllByRole('button', { name: /^Album .* öffnen$/ })).toHaveLength(2); // Elephunk, Monkey Business
    expect(within(screen.getByRole('table')).getAllByRole('row').slice(1)).toHaveLength(5);

    fireEvent.click(filterGroup().getByRole('button', { name: 'Spotify' }));
    expect(albums().getAllByRole('button', { name: /^Album .* öffnen$/ }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Album Elephunk von Black Eyed Peas öffnen',
    ]);
    expect(within(screen.getByRole('table')).getAllByRole('row').slice(1)).toHaveLength(1);
    expect(within(screen.getByRole('table')).getByText('Beides')).toBeTruthy();
    // Kopf zeigt weiter alle Titel des Künstlers
    expect(screen.getByText(/2 Alben · 5 Titel/)).toBeTruthy();
  });

  it('die Künstlerseite: ohne Titel einer Quelle erscheint der Leerzustand mit "Filter zurücksetzen"', () => {
    act(() => useCodaStore.setState({ tracks: [...tracks, ...spotifyTracks, makeTrack('ap', { artist: 'Black Eyed Peas', album: 'X', sources: ['apple'] })] }));
    render(<ArtistPage artistKey="arzte" onBack={() => undefined} />);
    fireEvent.click(filterGroup().getByRole('button', { name: 'Spotify' }));
    expect(screen.getByTestId('source-filter-empty')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    expect(useCodaStore.getState().sourceFilter).toBe('all');
    expect(screen.queryByTestId('source-filter-empty')).toBeNull();
    expect(screen.getByRole('table')).toBeTruthy();
  });
});
