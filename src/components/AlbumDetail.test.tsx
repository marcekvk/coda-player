import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import type { CodaTrack } from '../types/music';
import { albumKey } from '../utils/albums';
import { AlbumDetailHost, useAlbumDetail } from './AlbumDetail';
import { CoverImage } from './CoverImage';

const state = () => useCodaStore.getState();

const song = (id: string, number: number, overrides: Partial<CodaTrack> = {}) =>
  makeTrack(id, {
    title: `Lied ${number}`,
    artist: 'Lena Marrow',
    album: 'Nachtfahrt',
    albumArtist: 'Lena Marrow',
    trackNumber: number,
    year: 2021,
    durationSec: 100,
    coverUrl: 'https://example.test/cover.jpg',
    ...overrides,
  });

const album = [song('t3', 3), song('t1', 1), song('t2', 2, { artist: 'Gast' })];
const solo = makeTrack('solo', { title: 'Einzeltitel', artist: 'Tom', album: '', coverUrl: '' });

function Harness({ albumKeyToOpen = albumKey(album[0]) }: { albumKeyToOpen?: string }) {
  const detail = useAlbumDetail();
  return (
    <div>
      <button type="button" onClick={(event) => detail.open(albumKeyToOpen, event.currentTarget)}>
        Öffnen
      </button>
      <AlbumDetailHost />
    </div>
  );
}

const dialog = () => screen.getByRole('dialog');
const flipButton = () => within(dialog()).getByRole('button', { name: /Titelliste \(Rückseite\)|Zur Vorderseite/ });
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
const face = (name: 'front' | 'back') => dialog().querySelector(`[data-face="${name}"]`) as HTMLElement;
const pressEscape = (target: Element = document.activeElement ?? document.body) =>
  fireEvent.keyDown(target, { key: 'Escape' });

function mockReducedMotion(reduced: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      matches: reduced && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

beforeEach(() => resetStore([...album, solo]));
afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
});

describe('AlbumDetail: Vorderseite', () => {
  it('zeigt Cover, Titel, Künstler, Jahr, Titelanzahl und Gesamtdauer sowie die Aktionen', () => {
    render(<Harness />);
    open();
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    expect(dialog().getAttribute('aria-label')).toBe('Nachtfahrt');
    const front = within(face('front'));
    expect(front.getByRole('heading', { level: 2, name: 'Nachtfahrt' })).toBeTruthy();
    expect(front.getByText('Lena Marrow')).toBeTruthy();
    expect(front.getByText('2021 · 3 Titel · 5 Min.')).toBeTruthy();
    for (const name of ['Abspielen', 'Zufällig', 'Zur Warteschlange', 'Zu Playlist hinzufügen']) {
      expect(front.getByRole('button', { name })).toBeTruthy();
    }
    expect(face('front').getAttribute('aria-hidden')).toBe('false');
    expect(face('back').getAttribute('aria-hidden')).toBe('true');
  });

  it('Abspielen startet den ersten Titel mit dem Album als Kontext, Zufällig behält alle Titel', () => {
    render(<Harness />);
    open();
    fireEvent.click(within(face('front')).getByRole('button', { name: 'Abspielen' }));
    expect(state().currentTrack?.id).toBe('t1');
    expect(state().contextIds).toEqual(['t1', 't2', 't3']);

    fireEvent.click(within(face('front')).getByRole('button', { name: 'Zufällig' }));
    expect([...state().contextIds].sort()).toEqual(['t1', 't2', 't3']);
    expect(state().currentTrack?.id).toBe(state().contextIds[0]);
    expect(state().shuffle).toBe(false);
  });

  it('Zur Warteschlange hängt alle Titel in Albumreihenfolge an und meldet es', () => {
    render(<Harness />);
    open();
    fireEvent.click(within(face('front')).getByRole('button', { name: 'Zur Warteschlange' }));
    expect(state().queue).toEqual(['t1', 't2', 't3']);
    expect(within(face('front')).getByRole('status').textContent).toBe('3 Titel zur Warteschlange hinzugefügt.');
  });

  it('Zu Playlist hinzufügen legt alle Titel in einer Playlist ab', () => {
    const playlistId = state().createPlaylist('Mix');
    render(<Harness />);
    open();
    fireEvent.click(within(face('front')).getByRole('button', { name: 'Zu Playlist hinzufügen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mix' }));
    expect(state().playlists.find((p) => p.id === playlistId)?.trackIds).toEqual(['t1', 't2', 't3']);
  });
});

describe('AlbumDetail: Umdrehen', () => {
  it('dreht per Klick auf den Button um und zurück; derselbe Button beschriftet sich um', () => {
    render(<Harness />);
    open();
    expect(flipButton().tagName).toBe('BUTTON'); // Enter und Leertaste lösen native Buttons als Klick aus
    expect(flipButton().getAttribute('type')).toBe('button');
    expect(flipButton().textContent).toBe('Titelliste (Rückseite)');

    fireEvent.click(flipButton());
    expect(dialog().querySelector('.flip-card')?.getAttribute('data-flipped')).toBe('true');
    expect(face('back').getAttribute('aria-hidden')).toBe('false');
    expect(face('front').getAttribute('aria-hidden')).toBe('true');
    expect(flipButton().textContent).toBe('Zur Vorderseite');

    fireEvent.click(flipButton());
    expect(dialog().querySelector('.flip-card')?.getAttribute('data-flipped')).toBe('false');
    expect(face('front').getAttribute('aria-hidden')).toBe('false');
  });

  it('sperrt die abgewandte Seite für Tastatur und Hilfstechnik (inert, aria-hidden)', () => {
    render(<Harness />);
    open();
    expect((face('back') as HTMLElement & { inert: boolean }).inert).toBe(true);
    expect((face('front') as HTMLElement & { inert: boolean }).inert).toBe(false);
    // Hilfstechnik sieht nur die aktive Seite: die Titelliste fehlt im Zugänglichkeitsbaum der Vorderseite.
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(flipButton());
    expect(screen.getByRole('table')).toBeTruthy();
    expect((face('front') as HTMLElement & { inert: boolean }).inert).toBe(true);
  });

  it('Escape dreht von der Rückseite zuerst zurück und schließt erst auf der Vorderseite', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Öffnen' });
    open();
    fireEvent.click(flipButton());
    pressEscape();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(face('front').getAttribute('aria-hidden')).toBe('false');
    expect(document.activeElement).toBe(flipButton());
    pressEscape();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('bei reduzierter Bewegung gilt data-motion="reduced" (keine Drehung), sonst "full"', () => {
    mockReducedMotion(true);
    const reduced = render(<Harness />);
    open();
    expect(dialog().getAttribute('data-motion')).toBe('reduced');
    expect(dialog().querySelector('.flip-card')?.getAttribute('data-motion')).toBe('reduced');
    fireEvent.click(flipButton());
    expect(face('back').getAttribute('aria-hidden')).toBe('false'); // Umschalten funktioniert ohne Animation
    reduced.unmount();

    mockReducedMotion(false);
    render(<Harness />);
    open();
    expect(dialog().getAttribute('data-motion')).toBe('full');
  });
});

describe('AlbumDetail: Kopfzeile', () => {
  const headerButtons = () => {
    const closeButton = within(dialog()).getByRole('button', { name: 'Dialog schließen' });
    return { closeButton, header: closeButton.parentElement?.parentElement as HTMLElement };
  };

  it('das Schließen-X steht links, direkt vor dem Umdreh-Knopf (Reihenfolge: X, Umdrehen)', () => {
    render(<Harness />);
    open();
    const { closeButton, header } = headerButtons();
    // Das 3-Punkte-Menü steht rechts und gehört nicht zur Reihe links.
    const buttons = Array.from(header.querySelectorAll('button')).filter((b) => !b.getAttribute('aria-label')?.startsWith('Aktionen für'));
    expect(buttons).toEqual([closeButton, flipButton()]);
    expect(closeButton.compareDocumentPosition(flipButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // linksbündig statt "space-between": X und Umdrehen sitzen nebeneinander am linken Rand
    expect(header.className).not.toContain('justify-between');
    expect(header.className).toContain('items-center');
  });

  it('der Fokus beginnt mit Tab beim X: es ist das erste fokussierbare Element im Dialog', () => {
    render(<Harness />);
    open();
    const first = Array.from(dialog().querySelectorAll<HTMLElement>('button, input, [href]')).filter(
      (el) => el.closest('[aria-hidden="true"]') === null,
    )[0];
    expect(first).toBe(headerButtons().closeButton);
    // Shift+Tab vom X springt zum letzten Element, Tab vom letzten zum X (Tab-Falle)
    const last = Array.from(dialog().querySelectorAll<HTMLElement>('button, input, [href]')).filter(
      (el) => el.closest('[aria-hidden="true"]') === null,
    ).pop() as HTMLElement;
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
  });

  it('das X schließt weiter, und Escape ebenfalls', () => {
    render(<Harness />);
    open();
    fireEvent.click(headerButtons().closeButton);
    expect(screen.queryByRole('dialog')).toBeNull();
    open();
    pressEscape();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('die Reihenfolge gilt auch auf der Rückseite', () => {
    render(<Harness />);
    open();
    fireEvent.click(flipButton());
    const { closeButton, header } = headerButtons();
    expect(Array.from(header.querySelectorAll('button')).filter((b) => !b.getAttribute('aria-label')?.startsWith('Aktionen für'))).toEqual([closeButton, flipButton()]);
  });
});

describe('AlbumDetail: Fokus und Dialog', () => {
  it('setzt den Fokus beim Öffnen auf den Dialog, schließt mit Escape und gibt den Fokus zurück', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Öffnen' });
    trigger.focus();
    open();
    expect(document.activeElement).toBe(dialog());
    pressEscape();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('gibt den Fokus an den Auslöser zurück, auch wenn dieser beim Klick keinen Fokus bekam (Safari)', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Öffnen' });
    (document.activeElement as HTMLElement | null)?.blur();
    open();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Dialog schließen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('hält Tab im Dialog: vom letzten Element zum ersten und mit Shift+Tab zurück', () => {
    render(<Harness />);
    open();
    const items = Array.from(
      dialog().querySelectorAll<HTMLElement>('button, input, [href]'),
    ).filter((el) => el.closest('[aria-hidden="true"]') === null);
    const first = items[0];
    const last = items[items.length - 1];
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('füllt das ganze Fenster (Vollbild) und schließt nicht durch Klicks im Dialog', () => {
    render(<Harness />);
    open();
    const frame = dialog().parentElement as HTMLElement;
    expect(frame.className).toContain('fixed');
    expect(frame.className).toContain('top-0');
    expect(dialog().className).toContain('w-full');
    expect(dialog().className).toContain('h-full');
    fireEvent.mouseDown(dialog());
    fireEvent.click(dialog());
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('schließt sich, wenn das Album verschwindet', () => {
    render(<Harness />);
    open();
    act(() => useCodaStore.setState({ tracks: [solo] }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('AlbumDetail: Rückseite', () => {
  const backRows = () => within(face('back')).getAllByTestId('album-row');

  it('zeigt eine Tabelle mit Spaltenköpfen und den Titeln in Albumreihenfolge', () => {
    render(<Harness />);
    open();
    fireEvent.click(flipButton());
    const table = within(face('back')).getByRole('table', { name: 'Titelliste von Nachtfahrt' });
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(expect.arrayContaining(['Nr.', 'Titel', 'Artist', 'Dauer']));
    expect(backRows().map((row) => within(row).getByText(/^Lied \d$/).textContent)).toEqual([
      'Lied 1',
      'Lied 2',
      'Lied 3',
    ]);
    // Nummer und Dauer pro Zeile; der Künstler erscheint nur, wenn er vom Album-Künstler abweicht.
    const second = backRows()[1];
    expect(within(second).getByText('2')).toBeTruthy();
    expect(within(second).getByText('1:40')).toBeTruthy();
    expect(within(second).getAllByText('Gast').length).toBeGreaterThan(0);
    expect(within(backRows()[0]).queryByText('Lena Marrow')).toBeNull();
  });

  it('ein Klick auf einen Titel spielt das Album ab dieser Position mit Album-Kontext', () => {
    render(<Harness />);
    open();
    fireEvent.click(flipButton());
    fireEvent.click(backRows()[1]);
    expect(state().currentTrack?.id).toBe('t2');
    expect(state().isPlaying).toBe(true);
    expect(state().contextIds).toEqual(['t1', 't2', 't3']);

    // Der Play-Button der Zeile verhält sich gleich; "Weiter" folgt der Albumreihenfolge.
    fireEvent.click(within(backRows()[2]).getByRole('button', { name: 'Abspielen: Lied 3 von Lena Marrow' }));
    expect(state().currentTrack?.id).toBe('t3');
    expect(state().contextIds).toEqual(['t1', 't2', 't3']);
    act(() => {
      state().previous();
    });
    expect(state().currentTrack?.id).toBe('t2');
  });

  it('pausiert beim erneuten Klick auf den laufenden Titel', () => {
    render(<Harness />);
    open();
    fireEvent.click(flipButton());
    fireEvent.click(backRows()[0]);
    expect(state().isPlaying).toBe(true);
    fireEvent.click(backRows()[0]);
    expect(state().isPlaying).toBe(false);
  });

  it('Rückseite: je Zeile nur Like, Wunschliste und das Menü; Warteschlange und Metadaten bearbeiten stehen im Menü', () => {
    render(<Harness />);
    open();
    fireEvent.click(flipButton());
    const row = backRows()[0];
    // Keine Einzelknöpfe der früheren Zeilenaktionen mehr (Warteschlange, Playlist, Metadaten).
    expect(within(row).queryByRole('button', { name: 'Lied 1 zur Warteschlange hinzufügen' })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'Lied 1 zu Playlist hinzufügen' })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'Metadaten von Lied 1 bearbeiten' })).toBeNull();
    expect(within(row).getByRole('button', { name: 'Lied 1 zu Lieblingsliedern hinzufügen' })).toBeTruthy();

    fireEvent.click(within(row).getByRole('button', { name: 'Weitere Aktionen für Lied 1' }));
    const menu = screen.getByRole('menu', { name: 'Aktionen für Lied 1' });
    // Der Prüfstand hat keine App-Navigation, daher ohne "Zum Künstler".
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Zur Warteschlange',
      'Metadaten bearbeiten',
      'Zu Playlist hinzufügen',
      'Auf die Wunschliste',
      'Teilen',
    ]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Zur Warteschlange' }));
    expect(state().queue).toEqual(['t1']);
    expect(state().isPlaying).toBe(false); // Klick auf eine Aktion spielt nicht ab

    fireEvent.click(within(row).getByRole('button', { name: 'Weitere Aktionen für Lied 1' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Metadaten bearbeiten' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(2);
  });

  it('Rückseite: Playlist-Aufnahme geht über die Auswahl (Sammelleiste)', () => {
    state().createPlaylist('Mix');
    render(<Harness />);
    open();
    fireEvent.click(flipButton());
    fireEvent.click(within(face('back')).getByLabelText('Lied 1 auswählen'));
    const bar = screen.getByRole('region', { name: 'Sammelaktionen' });
    fireEvent.click(within(bar).getByRole('button', { name: /Zu Playlist hinzufügen/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Mix' }));
    expect(state().playlists[0].trackIds).toEqual(['t1']);
  });

  it('Escape im Metadaten-Dialog schließt nur diesen, nicht die Albumansicht', () => {
    render(<Harness />);
    open();
    fireEvent.click(flipButton());
    fireEvent.click(within(backRows()[0]).getByRole('button', { name: 'Weitere Aktionen für Lied 1' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Metadaten bearbeiten' }));
    const edit = screen.getByRole('dialog', { name: /Metadaten/ });
    pressEscape(within(edit).getByLabelText(/^Titel$/));
    expect(screen.queryByRole('dialog', { name: /Metadaten/ })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Nachtfahrt' })).toBeTruthy();
    expect(face('back').getAttribute('aria-hidden')).toBe('false');
  });

  it('wählt Zeilen per Checkbox aus und zeigt die Sammelleiste', () => {
    render(<Harness />);
    open();
    fireEvent.click(flipButton());
    expect(screen.queryByRole('region', { name: 'Sammelaktionen' })).toBeNull();
    fireEvent.click(within(face('back')).getByLabelText('Lied 1 auswählen'));
    fireEvent.click(within(face('back')).getByLabelText('Lied 3 auswählen'));
    const bar = screen.getByRole('region', { name: 'Sammelaktionen' });
    expect(within(bar).getByText('2 ausgewählt')).toBeTruthy();
    expect(state().currentTrack).toBeNull(); // Auswahl spielt nicht ab

    fireEvent.click(within(face('back')).getByLabelText('Alle Titel auswählen'));
    expect(within(bar).getByText('3 ausgewählt')).toBeTruthy();
    fireEvent.click(within(bar).getByRole('button', { name: 'Auswahl aufheben' }));
    expect(screen.queryByRole('region', { name: 'Sammelaktionen' })).toBeNull();
  });

  it('trennt mehrere Discs mit Zwischenüberschriften', () => {
    const multi = [song('m1', 1, { discNumber: 1 }), song('m2', 1, { discNumber: 2, title: 'Disc-2-Lied' })];
    resetStore(multi);
    render(<Harness albumKeyToOpen={albumKey(multi[0])} />);
    open();
    fireEvent.click(flipButton());
    expect(within(face('back')).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Disc 1', 'Disc 2']);
  });
});

describe('AlbumDetail: Cover und Platzhalter', () => {
  it('lädt das Cover einmal pro Darstellung aus derselben URL: Hintergrund und große Fläche teilen sie', () => {
    render(<Harness />);
    open();
    const images = Array.from(dialog().querySelectorAll('img'));
    expect(images.length).toBeGreaterThanOrEqual(2);
    expect(new Set(images.map((img) => img.getAttribute('src')))).toEqual(
      new Set(['https://example.test/cover.jpg']),
    );
    const backdrop = within(dialog()).getByTestId('album-backdrop');
    expect(backdrop.getAttribute('aria-hidden')).toBe('true');
    expect(backdrop.querySelector('img')?.className).toContain('blur-3xl');
  });

  it('zeigt ohne Cover Farbverlauf statt Bild, auch im Hintergrund (kein kaputtes Bild)', () => {
    const bare = [song('b1', 1, { coverUrl: '' })];
    resetStore(bare);
    render(<Harness albumKeyToOpen={albumKey(bare[0])} />);
    open();
    expect(dialog().querySelector('img')).toBeNull();
    const backdrop = within(dialog()).getByTestId('album-backdrop');
    expect(backdrop.getAttribute('style')).toContain('linear-gradient');
  });

  it('fällt bei einem Ladefehler im Hintergrund auf den Verlauf zurück', () => {
    render(<Harness />);
    open();
    const backdrop = within(dialog()).getByTestId('album-backdrop');
    fireEvent.error(backdrop.querySelector('img') as HTMLImageElement);
    expect(backdrop.querySelector('img')).toBeNull();
    expect(backdrop.getAttribute('style')).toContain('linear-gradient');
  });
});

describe('AlbumDetail: Ohne Album', () => {
  it('hat dieselbe Struktur, aber keine Cover-Fläche', () => {
    render(<Harness albumKeyToOpen="no-album" />);
    open();
    expect(dialog().getAttribute('aria-label')).toBe('Ohne Album');
    const front = within(face('front'));
    expect(front.getByRole('heading', { level: 2, name: 'Ohne Album' })).toBeTruthy();
    expect(front.getByText('1 Titel · 1 Min.')).toBeTruthy();
    expect(dialog().querySelector('img')).toBeNull();
    expect(front.queryByText('Tom')).toBeNull(); // kein Album-Künstler
    fireEvent.click(flipButton());
    expect(within(face('back')).getByRole('table')).toBeTruthy();
    // Ohne Album-Künstler zeigt jede Zeile ihren Künstler.
    expect(within(face('back')).getAllByText('Tom').length).toBeGreaterThan(0);
  });
});

describe('CoverImage: Platzhalter', () => {
  it('rendert ohne URL keinen img-Tag, sondern einen Farbverlauf', () => {
    const { container } = render(<CoverImage src="" alt="" seed="x" className="h-10 w-10" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.firstElementChild?.getAttribute('style')).toContain('linear-gradient');
  });

  it('lädt Bilder lazy und fällt bei einem Fehler auf den Platzhalter zurück', () => {
    const { container } = render(<CoverImage src="https://example.test/x.jpg" alt="" seed="x" />);
    const img = container.querySelector('img') as HTMLImageElement;
    expect(img.getAttribute('loading')).toBe('lazy');
    fireEvent.error(img);
    expect(container.querySelector('img')).toBeNull();
  });
});

describe('Aufräumen', () => {
  it('stellt das Scrollen der Seite beim Schließen wieder her', () => {
    document.body.style.overflow = 'auto';
    render(<Harness />);
    open();
    expect(document.body.style.overflow).toBe('hidden');
    pressEscape();
    expect(document.body.style.overflow).toBe('auto');
    document.body.style.overflow = '';
    vi.restoreAllMocks();
  });
});

describe('AlbumDetail: Englisch', () => {
  it('enthält in beiden Seiten keinen deutschen Text', () => {
    useProfileStore.getState().setLocale('en');
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    const front = dialog().textContent ?? '';
    expect(front).toContain('Tracklist (back)');
    expect(front).toContain('3 tracks');
    expect(front).toContain('5 min');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Tracklist (back)' }));
    const labels = Array.from(dialog().querySelectorAll('[aria-label]')).map((el) => el.getAttribute('aria-label'));
    const all = `${dialog().textContent}\n${labels.join('\n')}\n${dialog().getAttribute('aria-label')}`;
    expect(all).not.toMatch(/[äöüÄÖÜß„]/);
    expect(all).not.toMatch(/\b(Titel|Rückseite|Vorderseite|Abspielen|Warteschlange|Zufällig)\b/);
    expect(within(face('back')).getByRole('table', { name: 'Tracklist of Nachtfahrt' })).toBeTruthy();
  });
});

describe('Quellenfilter beim Öffnen eines Albums', () => {
  beforeEach(() => {
    resetStore([...album, makeTrack('sp', { album: 'Spotify Album', artist: 'Pop', sources: ['spotify'], activeSource: 'spotify' })]);
  });

  it('Filter Spotify, rein lokales Album -> Filter wird "Alle"', () => {
    act(() => state().setSourceFilter('spotify'));
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    expect(state().sourceFilter).toBe('all');
  });

  it('nennt alle Quellen der Titel, nicht nur die, über die Coda abspielt', () => {
    resetStore([song('t1', 1, { sources: ['spotify', 'tidal'], activeSource: 'spotify' })]);
    act(() => state().setSourceFilter('tidal'));
    render(<Harness />);
    open();
    expect(within(face('front')).getByText('Spotify')).toBeTruthy();
    expect(within(face('front')).getByText('Tidal')).toBeTruthy();
    expect(state().sourceFilter).toBe('tidal');
  });

  it('Filter Spotify bleibt, wenn das Album Spotify-Titel hat', () => {
    act(() => state().setSourceFilter('spotify'));
    render(<Harness albumKeyToOpen={albumKey(makeTrack('sp', { album: 'Spotify Album', artist: 'Pop' }))} />);
    fireEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    expect(state().sourceFilter).toBe('spotify');
  });
});
