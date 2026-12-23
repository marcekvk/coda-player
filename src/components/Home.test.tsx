import { act, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { fakeDataTransfer } from '../test/dataTransfer';
import { makeTrack, resetStore } from '../test/fixtures';
import type { CodaTrack } from '../types/music';
import { albumKey } from '../utils/albums';

const state = () => useCodaStore.getState();

const song = (id: string, overrides: Partial<CodaTrack> = {}) =>
  makeTrack(id, { title: `Lied ${id}`, artist: 'Lena Marrow', album: 'Nachtfahrt', trackNumber: 1, ...overrides });

const nacht = song('n1', { addedAt: '2026-05-01T00:00:00.000Z' });
const frueher = song('o1', { artist: 'Tom', album: 'Früher', addedAt: '2025-01-01T00:00:00.000Z' });
const strand = song('t1', { artist: 'Ann', album: 'Strand', addedAt: '2026-03-01T00:00:00.000Z' });
const spot = song('sp1', {
  artist: 'Spotty',
  album: 'Streaming',
  addedAt: '2026-04-01T00:00:00.000Z',
  sources: ['spotify'],
  activeSource: 'spotify',
});
const tracks = [nacht, frueher, strand, spot];

const keyOf = (track: CodaTrack) => albumKey(track);
const goTo = (name: string) => fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name }));
const goHome = () => fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Home' }));
const sectionHeadings = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
const selectionList = () => within(screen.getByRole('list', { name: 'Im Regal' }));
const selectionTitles = () =>
  selectionList()
    .getAllByRole('button', { name: /^Album .* öffnen$/ })
    .map((b) => b.getAttribute('aria-label')?.replace(/^Album | von .* öffnen$| öffnen$/g, ''));

/** dragover mit Mausposition (jsdom setzt clientX bei Drag-Ereignissen nicht aus den Optionen). */
function dragOverAt(element: Element, dataTransfer: ReturnType<typeof fakeDataTransfer>, clientX: number) {
  const event = createEvent.dragOver(element, { dataTransfer });
  Object.defineProperty(event, 'clientX', { value: clientX });
  fireEvent(element, event);
}

function openAlbumMenu(scope: ReturnType<typeof within>, title: string) {
  fireEvent.click(scope.getByRole('button', { name: `Weitere Aktionen für Album ${title}` }));
  return screen.getByRole('menu', { name: `Aktionen für Album ${title}` });
}

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore(tracks);
  document.body.innerHTML = '';
});

describe('Home: Reihenfolge der Bereiche', () => {
  it('zeigt von oben nach unten nur Im Regal, Alben, Playlists', () => {
    render(<App />);
    goHome();
    expect(sectionHeadings()).toEqual(['Im Regal', 'Alben', 'Playlists']);
  });

  it('die Bereiche Zuletzt hinzugefügt, Künstler und Titel sind von Home entfernt (samt Titelliste und "Alle anzeigen")', () => {
    render(<App />);
    goHome();
    expect(screen.queryByRole('heading', { name: 'Zuletzt hinzugefügt' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Künstler' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Titel' })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Zuletzt hinzugefügte Alben' })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Künstler mit den meisten Titeln' })).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    // "Alle Alben anzeigen" gibt es seit A2 in der Reihe "Alben" (siehe unten); Titel und Künstler bleiben weg.
    for (const name of ['Alle Titel anzeigen', 'Alle Künstler anzeigen']) {
      expect(screen.queryByRole('button', { name }), name).toBeNull();
    }
  });

  it('der Bereich heißt überall "Home": kein "Start", "Startseite" oder "Entdecken" in Navigation, Überschrift und Tooltips', () => {
    render(<App />);
    const navButton = within(screen.getByRole('navigation')).getByRole('button', { name: 'Home' });
    goHome();
    expect(screen.getByRole('heading', { level: 2, name: 'Home' })).toBeTruthy();
    expect(navButton.textContent).toBe('Home');
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/Startseite|Entdecken/);
    expect(screen.queryByText(/^Start$/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Start$/ })).toBeNull();
  });

  it('die Reihe heißt "Alben" (nicht "Alben für dich") und hat "Alle Alben anzeigen"; das öffnet die Kollektion im Alben-Modus', () => {
    render(<App />);
    goHome();
    expect(screen.getByRole('heading', { level: 3, name: 'Alben' })).toBeTruthy();
    expect(screen.queryByText('Alben für dich')).toBeNull();
    // Zuerst in den Titel-Modus der Kollektion wechseln: "Alle Alben anzeigen" muss zurück in den Alben-Modus führen.
    goTo('Kollektion');
    fireEvent.click(within(screen.getByRole('group', { name: 'Ansicht der Kollektion' })).getByRole('button', { name: 'Titel' }));
    goHome();
    fireEvent.click(screen.getByRole('button', { name: 'Alle Alben anzeigen' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Kollektion' })).toBeTruthy();
    const group = within(screen.getByRole('group', { name: 'Ansicht der Kollektion' }));
    expect(group.getByRole('button', { name: 'Alben' }).getAttribute('aria-pressed')).toBe('true');
    expect(group.getByRole('button', { name: 'Titel' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('"Alle Playlists anzeigen" führt zu den Playlists', () => {
    state().createPlaylist('Mix');
    render(<App />);
    goHome();
    fireEvent.click(screen.getByRole('button', { name: 'Alle Playlists anzeigen' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Playlists' })).toBeTruthy();
  });
});

describe('Home: leerer Zustand', () => {
  it('ohne Titel: Hinweis in Im Regal, keine Albenreihe, Leertext bei Playlists', () => {
    resetStore([]);
    render(<App />);
    goHome();
    expect(sectionHeadings()).toEqual(['Im Regal', 'Playlists']);
    expect(screen.getByText(/Noch leer\. Lege Alben ab/)).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Alben' })).toBeNull();
    expect(screen.getByText('Noch keine Playlists vorhanden.')).toBeTruthy();
  });

  it('mit Titeln, aber ohne Regal: Hinweis und Kachel "Album ablegen" bleiben; die Reihe zeigt nur die Kachel', () => {
    render(<App />);
    goHome();
    expect(screen.getByText(/Noch leer\. Lege Alben ab/)).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Im Regal' })).getByRole('button', { name: 'Album ablegen' })).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Im Regal' })).queryAllByRole('button', { name: /^Album .* öffnen$/ })).toHaveLength(0);
  });
});

describe('Home: Im Regal', () => {
  it('ein Album über das Albummenü hinzufügen und wieder entfernen', () => {
    render(<App />);
    goHome();
    const suggestions = within(screen.getByRole('list', { name: 'Alben' }));
    const menu = openAlbumMenu(suggestions, 'Früher');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Ins Regal legen' }));
    expect(state().shelfAlbumKeys).toEqual([keyOf(frueher)]);
    expect(selectionTitles()).toEqual(['Früher']);
    expect(screen.queryByText(/Noch leer\. Lege Alben ab/)).toBeNull();

    // Dasselbe Menü bietet jetzt "Aus dem Regal nehmen"
    const again = openAlbumMenu(selectionList(), 'Früher');
    fireEvent.click(within(again).getByRole('menuitem', { name: 'Aus dem Regal nehmen' }));
    expect(state().shelfAlbumKeys).toEqual([]);
    expect(screen.getByText(/Noch leer\. Lege Alben ab/)).toBeTruthy();
  });

  it('ein bereits enthaltenes Album wird nicht doppelt aufgenommen', () => {
    act(() => {
      state().addToShelf(keyOf(frueher));
      state().addToShelf(keyOf(frueher));
    });
    expect(state().shelfAlbumKeys).toEqual([keyOf(frueher)]);
  });

  it('zeigt die Auswahl in gespeicherter Reihenfolge, nicht gefiltert und ohne verschwundene Alben', () => {
    act(() => {
      state().addToShelf(keyOf(strand));
      state().addToShelf('gibt-es-nicht');
      state().addToShelf(keyOf(spot));
    });
    render(<App />);
    goHome();
    expect(selectionTitles()).toEqual(['Strand', 'Streaming']);
    // Home hat keinen Quellenfilter mehr: die Vorschläge kommen aus allen Quellen.
    expect(within(screen.getByRole('list', { name: 'Alben' })).getAllByRole('button', { name: /Streaming/ }).length).toBeGreaterThan(0);
  });

  describe('Reihenfolge', () => {
    beforeEach(() => {
      act(() => {
        for (const track of [nacht, frueher, strand]) {
          state().addToShelf(keyOf(track));
        }
      });
    });

    it('per Menü: nach rechts und nach links verschieben; an den Enden fehlt der Punkt', () => {
      render(<App />);
      goHome();
      expect(selectionTitles()).toEqual(['Nachtfahrt', 'Früher', 'Strand']);
      let menu = openAlbumMenu(selectionList(), 'Nachtfahrt');
      expect(within(menu).queryByRole('menuitem', { name: 'Nach links verschieben' })).toBeNull();
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Nach rechts verschieben' }));
      expect(selectionTitles()).toEqual(['Früher', 'Nachtfahrt', 'Strand']);
      expect(screen.getByText('Nachtfahrt: Position 2 von 3')).toBeTruthy(); // Ansage für Hilfstechnik

      menu = openAlbumMenu(selectionList(), 'Strand');
      expect(within(menu).queryByRole('menuitem', { name: 'Nach rechts verschieben' })).toBeNull();
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Nach links verschieben' }));
      expect(selectionTitles()).toEqual(['Früher', 'Strand', 'Nachtfahrt']);
      expect(state().shelfAlbumKeys).toEqual([keyOf(frueher), keyOf(strand), keyOf(nacht)]);
    });

    it('per Tastatur: Alt + Pfeil rechts/links auf der Karte verschiebt und behält den Fokus', () => {
      render(<App />);
      goHome();
      const card = () => selectionList().getByRole('button', { name: /^Album Früher/ });
      card().focus();
      fireEvent.keyDown(card(), { key: 'ArrowRight', altKey: true });
      expect(selectionTitles()).toEqual(['Nachtfahrt', 'Strand', 'Früher']);
      expect(document.activeElement).toBe(card());
      fireEvent.keyDown(card(), { key: 'ArrowLeft', altKey: true });
      fireEvent.keyDown(card(), { key: 'ArrowLeft', altKey: true });
      expect(selectionTitles()).toEqual(['Früher', 'Nachtfahrt', 'Strand']);
      // am Anfang bleibt es stehen
      fireEvent.keyDown(card(), { key: 'ArrowLeft', altKey: true });
      expect(selectionTitles()).toEqual(['Früher', 'Nachtfahrt', 'Strand']);
    });

    it('Pfeil ohne Alt springt nur zur Nachbarkarte, ohne zu verschieben', () => {
      render(<App />);
      goHome();
      const first = selectionList().getByRole('button', { name: /^Album Nachtfahrt/ });
      first.focus();
      fireEvent.keyDown(first, { key: 'ArrowRight' });
      expect(document.activeElement).toBe(selectionList().getByRole('button', { name: /^Album Früher/ }));
      expect(selectionTitles()).toEqual(['Nachtfahrt', 'Früher', 'Strand']);
    });

    it('per Drag & Drop: auf die rechte Hälfte einer Karte ziehen setzt dahinter ein', () => {
      render(<App />);
      goHome();
      const items = () => selectionList().getAllByRole('listitem');
      const transfer = fakeDataTransfer();
      fireEvent.dragStart(items()[0], { dataTransfer: transfer });
      // jsdom hat keine Geometrie (Breite 0): clientX 1 liegt rechts der Mitte = "danach"
      dragOverAt(items()[2], transfer, 1);
      fireEvent.drop(items()[2], { dataTransfer: transfer });
      expect(selectionTitles()).toEqual(['Früher', 'Strand', 'Nachtfahrt']);
      // auf die linke Hälfte der ersten Karte: davor
      const t2 = fakeDataTransfer();
      fireEvent.dragStart(items()[2], { dataTransfer: t2 });
      dragOverAt(items()[0], t2, -1);
      fireEvent.drop(items()[0], { dataTransfer: t2 });
      expect(selectionTitles()).toEqual(['Nachtfahrt', 'Früher', 'Strand']);
    });

    it('ein gezogener Titel (Playlist-Ablage) wird nicht als Umsortieren behandelt', () => {
      render(<App />);
      goHome();
      const items = selectionList().getAllByRole('listitem');
      const transfer = fakeDataTransfer();
      transfer.setData('application/x-coda-tracks', JSON.stringify(['n1']));
      fireEvent.drop(items[1], { dataTransfer: transfer });
      expect(selectionTitles()).toEqual(['Nachtfahrt', 'Früher', 'Strand']);
    });
  });

  it('die Auswahl steht im Haupt-Store und damit im Export', async () => {
    const { buildBackup, parseBackup, serializeBackup } = await import('../store/backup');
    act(() => state().addToShelf(keyOf(frueher)));
    const parsed = parseBackup(serializeBackup(buildBackup()));
    expect(parsed.ok && parsed.state.shelfAlbumKeys).toEqual([keyOf(frueher)]);
  });
});

describe('Home: ohne Quellenfilter', () => {
  it('zeigt keine Quellen-Chips; die Vorschläge kommen aus allen Quellen', () => {
    render(<App />);
    goHome();
    expect(screen.queryByRole('group', { name: 'Quelle filtern' })).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Alben' })).getByRole('button', { name: /^Album Streaming/ })).toBeTruthy();
  });
});

describe('Album-Detail: Ins Regal', () => {
  it('der Knopf in der Albumansicht fügt hinzu und entfernt wieder', () => {
    render(<App />);
    goHome();
    fireEvent.click(screen.getAllByRole('button', { name: 'Album Früher von Tom öffnen' })[0]);
    const dialog = screen.getByRole('dialog', { name: 'Früher' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ins Regal legen' }));
    expect(state().shelfAlbumKeys).toEqual([keyOf(frueher)]);
    expect(within(dialog).getByRole('status').textContent).toBe('Ins Regal gelegt.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aus dem Regal entfernen' }));
    expect(state().shelfAlbumKeys).toEqual([]);
    expect(within(dialog).getByRole('status').textContent).toBe('Aus dem Regal genommen.');
  });
});

describe('Home auf Englisch', () => {
  it('übersetzt Bereiche, Menü und Hinweise', () => {
    act(() => useProfileStore.getState().setLocale('en'));
    try {
      render(<App />);
      fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Home' }));
      expect(sectionHeadings()).toEqual(['On the shelf', 'Albums', 'Playlists']);
      expect(screen.getByText(/Nothing here yet\. Put the albums/)).toBeTruthy();
      fireEvent.click(
        within(screen.getByRole('list', { name: 'Albums' })).getByRole('button', {
          name: 'More actions for album Früher',
        }),
      );
      expect(screen.getByRole('menuitem', { name: 'Put on shelf' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Show all albums' })).toBeTruthy();
    } finally {
      act(() => useProfileStore.getState().setLocale('de'));
    }
  });
});

describe('Home: Regal und Vorschläge nebeneinander (Zusammenführung)', () => {
  it('"Album ablegen" und "Aus dem Regal entfernen" (Basis) arbeiten auf derselben Reihe wie das Albummenü', () => {
    render(<App />);
    goHome();
    fireEvent.click(screen.getByRole('button', { name: 'Album ablegen' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Im Regal ablegen' })).getByRole('button', { name: 'Früher im Regal' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(selectionTitles()).toEqual(['Früher']);
    // Das Kreuz auf der Karte der Basis und das Menü des lokalen Stands wirken gleich: Eintrag aus shelfAlbumKeys.
    fireEvent.click(screen.getByRole('button', { name: 'Früher aus dem Regal entfernen' }));
    expect(state().shelfAlbumKeys).toEqual([]);
  });

  it('"Alben" bleibt mit "Neu mischen"; die Reihe enthält nur Alben der Kollektion (nicht "Ohne Album")', () => {
    render(<App />);
    goHome();
    const heading = screen.getByRole('heading', { level: 3, name: 'Alben' });
    expect(heading).toBeTruthy();
    const section = heading.closest('section') as HTMLElement;
    const row = within(screen.getByRole('list', { name: 'Alben' }));
    expect(row.getAllByRole('button', { name: /^Album .* öffnen$/ })).toHaveLength(4);
    fireEvent.click(within(section).getByRole('button', { name: 'Neu mischen' }));
    expect(row.getAllByRole('button', { name: /^Album .* öffnen$/ })).toHaveLength(4);
  });

  it('Playlists: Reihe in gespeicherter Reihenfolge; "Neu mischen" erscheint ab zwei Playlists und behält alle', () => {
    state().createPlaylist('Eins');
    render(<App />);
    goHome();
    const playlistSection = () => screen.getByRole('heading', { level: 3, name: 'Playlists' }).closest('section') as HTMLElement;
    expect(within(playlistSection()).queryByRole('button', { name: 'Neu mischen' })).toBeNull();
    state().createPlaylist('Zwei');
    state().createPlaylist('Drei');
    act(() => undefined);
    // Neu rendern, damit die Reihe die neuen Playlists zeigt
    document.body.innerHTML = '';
    render(<App />);
    goHome();
    const list = () => within(screen.getByRole('list', { name: 'Playlists' }));
    expect(list().getAllByRole('button', { name: /^(Eins|Zwei|Drei)/ }).map((b) => b.textContent?.slice(0, 4))).toEqual(['Eins', 'Zwei', 'Drei']);
    fireEvent.click(within(playlistSection()).getByRole('button', { name: 'Neu mischen' }));
    expect(list().getAllByRole('button', { name: /^(Eins|Zwei|Drei)/ })).toHaveLength(3);
  });
});
