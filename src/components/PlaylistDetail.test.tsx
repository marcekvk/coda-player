import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { saveLocalCover } from '../adapters/localFileStore';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { useNavStore } from '../store/useNavStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { AlbumDetailHost } from './AlbumDetail';

const mocks = vi.hoisted(() => ({
  resize: vi.fn(async (blob: Blob) => blob),
  save: vi.fn(async (id: string) => `coda-cover:${id}#v1`),
  remove: vi.fn(async () => undefined),
}));

vi.mock('../adapters/recordCovers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../adapters/recordCovers')>()),
  resizeCoverImage: mocks.resize,
  savePlaylistCover: mocks.save,
  deletePlaylistCover: mocks.remove,
}));
vi.mock('../enrich/artistEnrichment', () => ({
  enrichArtist: vi.fn().mockResolvedValue({ status: 'missing', fromCache: false }),
}));

const state = () => useCodaStore.getState();
const nav = () => useNavStore.getState();
const playlist = (id: string) => state().playlists.find((p) => p.id === id)!;

const cover = (n: number) => `https://img.test/${n}.jpg`;
const tracks = [
  makeTrack('t1', { title: 'Eins', artist: 'Anna', coverUrl: cover(1) }),
  makeTrack('t2', { title: 'Zwei', artist: 'Ben', coverUrl: cover(2) }),
  makeTrack('t3', { title: 'Drei', artist: 'Cleo', coverUrl: cover(3) }),
  makeTrack('t4', { title: 'Vier', artist: 'Dan', coverUrl: cover(4) }),
  makeTrack('t5', { title: 'Fünf', artist: 'Eva' }),
];

let id = '';

beforeEach(() => {
  useProfileStore.getState().setLocale('de');
  document.body.innerHTML = '';
  mocks.resize.mockClear();
  mocks.save.mockClear();
  mocks.remove.mockClear();
  resetStore(tracks);
  useNavStore.setState({ album: null });
  id = state().createPlaylist('Mix');
});

const fill = (ids: string[]) => state().addTracksToPlaylist(id, ids);
const open = (playlistId = id) => {
  const view = render(<AlbumDetailHost />);
  act(() => nav().openPlaylist(playlistId));
  return view;
};
const dialog = () => screen.getByRole('dialog', { name: /./ });
const face = (name: 'front' | 'back') => dialog().querySelector(`[data-face="${name}"]`) as HTMLElement;
const front = () => within(face('front'));
const back = () => within(face('back'));
const flip = () => fireEvent.click(within(dialog()).getByRole('button', { name: /Titelliste \(Rückseite\)|Zur Vorderseite/ }));
const rowTitles = () =>
  within(face('back'))
    .getAllByTestId('album-row')
    .map((row) => within(row).getByText(/^(Eins|Zwei|Drei|Vier|Fünf)$/).textContent);

describe('Cover: Streaming-Cover, eigenes, Mosaik und Platzhalter', () => {
  it('ein gesetztes Cover (Streamingdienst) füllt die große Fläche und den Hintergrund', () => {
    fill(['t1', 't2']);
    const { playlistId } = state().upsertMirroredPlaylist({ source: 'spotify', externalId: 'x', name: 'Spotify', trackIds: ['t1'], coverUrl: 'https://i.scdn.co/sync' });
    open(playlistId);
    const area = face('front').querySelector('[data-cover]') as HTMLElement;
    expect(area.getAttribute('data-cover')).toBe('cover');
    expect(area.querySelector('img')?.getAttribute('src')).toBe('https://i.scdn.co/sync');
    // Hintergrund mit Unschärfe: dasselbe Bild
    expect(screen.getByTestId('album-backdrop').querySelector('img')?.getAttribute('src')).toBe('https://i.scdn.co/sync');
  });

  it('ein eigenes Cover (Verweis auf IndexedDB) wird aufgelöst und ersetzt das Mosaik', async () => {
    fill(['t1', 't2', 't3', 't4']);
    await saveLocalCover(id, new Blob(['bild'], { type: 'image/png' }));
    state().setPlaylistCover(id, `coda-cover:${id}#v1`);
    Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:eigen'), configurable: true });
    open();
    const area = face('front').querySelector('[data-cover]') as HTMLElement;
    expect(area.getAttribute('data-cover')).toBe('cover');
    await waitFor(() => expect(area.querySelector('img')?.getAttribute('src')).toBe('blob:eigen'));
    expect(area.querySelectorAll('img')).toHaveLength(1);
    await waitFor(() => expect(screen.getByTestId('album-backdrop').querySelector('img')?.getAttribute('src')).toBe('blob:eigen'));
  });

  it('ein eigenes Cover ohne gespeichertes Bild zeigt den Platzhalter statt eines kaputten Bildes', () => {
    fill(['t1']);
    state().setPlaylistCover(id, `coda-cover:${id}#fehlt`);
    open();
    const area = face('front').querySelector('[data-cover]') as HTMLElement;
    expect(area.getAttribute('data-cover')).toBe('cover');
    expect(area.querySelector('img')).toBeNull();
  });

  it('ohne Cover: Mosaik aus vier Titel-Covern', () => {
    fill(['t1', 't2', 't3', 't4', 't5']);
    open();
    const area = face('front').querySelector('[data-cover]') as HTMLElement;
    expect(area.getAttribute('data-cover')).toBe('mosaic');
    expect(Array.from(area.querySelectorAll('img')).map((img) => img.getAttribute('src'))).toEqual([cover(1), cover(2), cover(3), cover(4)]);
  });

  it('ohne Cover und mit wenigen Titel-Covern: ein einzelnes Cover', () => {
    fill(['t1', 't5']);
    open();
    const area = face('front').querySelector('[data-cover]') as HTMLElement;
    expect(area.getAttribute('data-cover')).toBe('single');
    expect(area.querySelectorAll('img')).toHaveLength(1);
  });

  it('ohne jedes Cover: Platzhalter-Verlauf mit Symbol', () => {
    fill(['t5']);
    open();
    const area = face('front').querySelector('[data-cover]') as HTMLElement;
    expect(area.getAttribute('data-cover')).toBe('none');
    expect(area.querySelector('img')).toBeNull();
    expect(area.querySelector('svg')).toBeTruthy();
    expect(screen.getByTestId('album-backdrop').querySelector('img')).toBeNull();
  });

  it('eine leere Playlist zeigt den Platzhalter und auf der Rückseite einen Hinweis statt einer Tabelle', () => {
    open();
    expect((face('front').querySelector('[data-cover]') as HTMLElement).getAttribute('data-cover')).toBe('none');
    expect(front().queryByRole('button', { name: 'Abspielen' })).toBeNull();
    expect(back().getByText(/noch leer/)).toBeTruthy();
    expect(back().queryByRole('table')).toBeNull();
  });
});

describe('Bearbeiten: Name, Beschreibung, Cover', () => {
  const menu = (item: string) => {
    fireEvent.click(screen.getByRole('button', { name: /^Aktionen für Playlist/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: item }));
  };
  const editor = () => screen.getByRole('dialog', { name: 'Playlist bearbeiten' });
  const png = () => new File(['bild'], 'cover.png', { type: 'image/png' });
  const upload = (file: File) => fireEvent.change(within(editor()).getByTestId('playlist-cover-input'), { target: { files: [file] } });
  const save = async () => {
    await act(async () => fireEvent.click(within(editor()).getByRole('button', { name: 'Speichern' })));
  };

  it('Name und Beschreibung ändern; leerer Name lässt sich nicht speichern', async () => {
    fill(['t1']);
    open();
    menu('Playlist bearbeiten');
    const name = within(editor()).getByLabelText('Name der Playlist') as HTMLInputElement;
    expect(document.activeElement).toBe(name);
    fireEvent.change(name, { target: { value: '  ' } });
    expect((within(editor()).getByRole('button', { name: 'Speichern' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(name, { target: { value: 'Neuer Name' } });
    fireEvent.change(within(editor()).getByLabelText('Beschreibung'), { target: { value: 'Text' } });
    await save();
    expect(playlist(id)).toMatchObject({ name: 'Neuer Name', description: 'Text' });
    expect(screen.queryByRole('dialog', { name: 'Playlist bearbeiten' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Neuer Name' })).toBeTruthy();
  });

  it('"Cover ändern" im Menü fokussiert den Cover-Knopf; Hochladen verkleinert, legt beim Speichern ab und setzt den Verweis', async () => {
    fill(['t1']);
    open();
    menu('Cover ändern');
    expect(document.activeElement).toBe(within(editor()).getByRole('button', { name: 'Cover ändern' }));
    await act(async () => upload(png()));
    expect(mocks.resize).toHaveBeenCalledTimes(1);
    expect(within(editor()).getByText(/beim Speichern übernommen/)).toBeTruthy();
    expect(mocks.save).not.toHaveBeenCalled(); // erst mit Speichern
    await save();
    expect(mocks.save).toHaveBeenCalledWith(id, expect.any(Blob));
    expect(playlist(id)).toMatchObject({ coverUrl: `coda-cover:${id}#v1`, customCover: true });
    expect(playlist(id).coverUrl?.startsWith('data:')).toBe(false);
  });

  it('Abbrechen legt nichts ab', async () => {
    open();
    menu('Cover ändern');
    await act(async () => upload(png()));
    fireEvent.click(within(editor()).getByRole('button', { name: 'Abbrechen' }));
    expect(mocks.save).not.toHaveBeenCalled();
    expect(playlist(id).customCover).toBeUndefined();
  });

  it('nur JPG und PNG, höchstens 5 MB', async () => {
    open();
    menu('Cover ändern');
    await act(async () => upload(new File(['x'], 'a.gif', { type: 'image/gif' })));
    expect(within(editor()).getByRole('alert').textContent).toContain('JPG- und PNG');
    const big = png();
    Object.defineProperty(big, 'size', { value: 5 * 1024 * 1024 + 1 });
    await act(async () => upload(big));
    expect(within(editor()).getByRole('alert').textContent).toContain('größer als 5 MB');
    expect(mocks.resize).not.toHaveBeenCalled();
  });

  it('"Sync-Cover wiederherstellen" bei einer Spotify-Playlist mit eigenem Cover', async () => {
    const { playlistId } = state().upsertMirroredPlaylist({ source: 'spotify', externalId: 'x', name: 'Spotify', trackIds: [], coverUrl: 'https://i.scdn.co/sync' });
    state().setPlaylistCover(playlistId, `coda-cover:${playlistId}#v1`);
    open(playlistId);
    menu('Cover ändern');
    expect(within(editor()).getByText('Eigenes Cover')).toBeTruthy();
    fireEvent.click(within(editor()).getByRole('button', { name: 'Sync-Cover wiederherstellen' }));
    expect(within(editor()).getByText(/beim Speichern entfernt/)).toBeTruthy();
    await save();
    expect(playlist(playlistId)).toMatchObject({ coverUrl: 'https://i.scdn.co/sync' });
    expect(playlist(playlistId).customCover).toBeUndefined();
    expect(mocks.remove).toHaveBeenCalledWith(playlistId);
  });

  it('ohne eigenes Cover gibt es keinen Knopf zum Entfernen; eine eigene Playlist nennt ihn "Eigenes Cover entfernen"', async () => {
    open();
    menu('Cover ändern');
    expect(within(editor()).queryByRole('button', { name: /wiederherstellen|entfernen/ })).toBeNull();
    expect(within(editor()).getByText(/Mosaik/)).toBeTruthy();
    fireEvent.click(within(editor()).getByRole('button', { name: 'Abbrechen' }));

    state().setPlaylistCover(id, `coda-cover:${id}#v1`);
    menu('Cover ändern');
    expect(within(editor()).queryByRole('button', { name: 'Sync-Cover wiederherstellen' })).toBeNull();
    fireEvent.click(within(editor()).getByRole('button', { name: 'Eigenes Cover entfernen' }));
    await save();
    expect(playlist(id).coverUrl).toBeUndefined();
    expect(playlist(id).customCover).toBeUndefined();
  });

  it('der Sync überschreibt nach dem Speichern eines eigenen Covers dieses nicht', async () => {
    const { playlistId } = state().upsertMirroredPlaylist({ source: 'spotify', externalId: 'x', name: 'Spotify', trackIds: [], coverUrl: 'https://i.scdn.co/sync' });
    open(playlistId);
    menu('Cover ändern');
    await act(async () => upload(png()));
    await save();
    act(() => {
      state().upsertMirroredPlaylist({ source: 'spotify', externalId: 'x', name: 'Spotify', trackIds: [], coverUrl: 'https://i.scdn.co/neu' });
    });
    expect(playlist(playlistId).coverUrl).toBe(`coda-cover:${playlistId}#v1`);
    expect(playlist(playlistId).syncCoverUrl).toBe('https://i.scdn.co/neu');
  });

  it('scheitert das Ablegen, bleiben Name und Beschreibung gespeichert und ein Hinweis erscheint', async () => {
    mocks.save.mockRejectedValueOnce(new Error('idb'));
    open();
    menu('Cover ändern');
    fireEvent.change(within(editor()).getByLabelText('Name der Playlist'), { target: { value: 'Anders' } });
    await act(async () => upload(png()));
    await save();
    expect(playlist(id).name).toBe('Anders');
    expect(playlist(id).customCover).toBeUndefined();
    expect(within(editor()).getByRole('alert').textContent).toContain('Cover ließ sich aber nicht ablegen');
  });
});

describe('Rückseite: Titelliste in Playlist-Reihenfolge, Umsortieren, Entfernen', () => {
  beforeEach(() => fill(['t3', 't1', 't2']));

  it('listet die Titel in der Reihenfolge der Playlist (nicht nach Album) mit Positionsnummern und Künstler', () => {
    open();
    flip();
    expect(rowTitles()).toEqual(['Drei', 'Eins', 'Zwei']);
    const rows = back().getAllByTestId('album-row');
    expect(rows.map((row) => within(row).getAllByRole('cell')[1].textContent)).toEqual(['1', '2', '3']);
    expect(rows[0].textContent).toContain('Cleo');
  });

  it('Alt + Pfeil runter/hoch auf einer Zeile ordnet um und sagt die neue Position an', () => {
    open();
    flip();
    const playButton = (title: string) => within(back().getByText(title).closest('tr') as HTMLElement).getAllByRole('button')[0];
    fireEvent.keyDown(playButton('Drei'), { key: 'ArrowDown', altKey: true });
    expect(playlist(id).trackIds).toEqual(['t1', 't3', 't2']);
    expect(rowTitles()).toEqual(['Eins', 'Drei', 'Zwei']);
    expect(screen.getAllByRole('status').some((node) => node.textContent === 'Drei an Position 2 von 3 verschoben.')).toBe(true);
    fireEvent.keyDown(playButton('Zwei'), { key: 'ArrowUp', altKey: true });
    expect(playlist(id).trackIds).toEqual(['t1', 't2', 't3']);
    // An den Rändern passiert nichts.
    fireEvent.keyDown(playButton('Eins'), { key: 'ArrowUp', altKey: true });
    expect(playlist(id).trackIds).toEqual(['t1', 't2', 't3']);
    // Ohne Alt (und mit Alt + links/rechts, das gehört dem Verlauf) bleibt es bei der Reihenfolge.
    fireEvent.keyDown(playButton('Eins'), { key: 'ArrowDown' });
    fireEvent.keyDown(playButton('Eins'), { key: 'ArrowRight', altKey: true });
    expect(playlist(id).trackIds).toEqual(['t1', 't2', 't3']);
  });

  it('der Fokus bleibt nach dem Verschieben auf der bewegten Zeile', () => {
    open();
    flip();
    const playButton = () => within(back().getByText('Drei').closest('tr') as HTMLElement).getAllByRole('button')[0];
    playButton().focus();
    fireEvent.keyDown(playButton(), { key: 'ArrowDown', altKey: true });
    expect(document.activeElement).toBe(playButton());
  });

  it('Ziehen: eine Zeile vor bzw. hinter eine andere ablegen (Einfügemarke vor/nach der Hälfte)', () => {
    open();
    flip();
    const data = new Map<string, string>();
    const dataTransfer = {
      types: [] as string[],
      effectAllowed: '',
      dropEffect: '',
      setData: (type: string, value: string) => {
        data.set(type, value);
        dataTransfer.types = [...data.keys()];
      },
      getData: (type: string) => data.get(type) ?? '',
    };
    const row = (title: string) => back().getByText(title).closest('tr') as HTMLElement;
    const rectOf = (element: HTMLElement) =>
      vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ top: 100, height: 40, bottom: 140, left: 0, right: 0, width: 0, x: 0, y: 100, toJSON: () => ({}) });

    // jsdom kennt kein DragEvent: die Zeigerhöhe kommt als Eigenschaft ans Ereignis.
    const over = (element: HTMLElement, clientY: number) => {
      const event = createEvent.dragOver(element, { dataTransfer });
      Object.defineProperty(event, 'clientY', { value: clientY });
      fireEvent(element, event);
    };

    fireEvent.dragStart(row('Drei'), { dataTransfer });
    rectOf(row('Zwei'));
    over(row('Zwei'), 135); // untere Hälfte: danach
    expect(row('Zwei').getAttribute('data-drop')).toBe('after');
    fireEvent.drop(row('Zwei'), { dataTransfer });
    expect(playlist(id).trackIds).toEqual(['t1', 't2', 't3']);
    expect(row('Zwei').getAttribute('data-drop')).toBeNull();

    fireEvent.dragStart(row('Drei'), { dataTransfer });
    rectOf(row('Eins'));
    over(row('Eins'), 105); // obere Hälfte: davor
    expect(row('Eins').getAttribute('data-drop')).toBe('before');
    fireEvent.drop(row('Eins'), { dataTransfer });
    expect(playlist(id).trackIds).toEqual(['t3', 't1', 't2']);
  });

  it('ein Drag fremder Art (ohne Titel-Daten) ändert nichts', () => {
    open();
    flip();
    const dataTransfer = { types: ['Files'], getData: () => '', setData: () => undefined };
    const row = back().getByText('Eins').closest('tr') as HTMLElement;
    fireEvent.dragOver(row, { dataTransfer });
    fireEvent.drop(row, { dataTransfer });
    expect(playlist(id).trackIds).toEqual(['t3', 't1', 't2']);
  });

  it('der Entfernen-Knopf nimmt den Titel nur aus der Playlist; er bleibt in der Kollektion', () => {
    open();
    flip();
    fireEvent.click(back().getByRole('button', { name: 'Eins aus Playlist entfernen' }));
    expect(playlist(id).trackIds).toEqual(['t3', 't2']);
    expect(state().tracks.some((track) => track.id === 't1')).toBe(true);
    expect(rowTitles()).toEqual(['Drei', 'Zwei']);
    expect(front().getByText(/^2 Titel/)).toBeTruthy();
  });

  it('Like je Titel schaltet die Lieblingslieder um; das Titelmenü ist da', () => {
    open();
    flip();
    fireEvent.click(back().getByRole('button', { name: 'Eins zu Lieblingsliedern hinzufügen' }));
    expect(state().playlists.find((p) => p.name === 'Lieblingslieder')?.trackIds).toEqual(['t1']);
    expect(back().getByRole('button', { name: 'Eins aus Lieblingsliedern entfernen' })).toBeTruthy();
    expect(back().getByRole('button', { name: 'Weitere Aktionen für Eins' })).toBeTruthy();
  });

  it('die Auswahl mit Checkbox bietet "Aus Playlist entfernen" für mehrere Titel', () => {
    open();
    flip();
    fireEvent.click(back().getByLabelText('Eins auswählen'));
    fireEvent.click(back().getByLabelText('Zwei auswählen'));
    fireEvent.click(back().getByRole('button', { name: /Aus Playlist entfernen/ }));
    expect(playlist(id).trackIds).toEqual(['t3']);
  });

  it('Titel ohne Datei bleiben in der Liste und tragen den Hinweis "Datei fehlt"', () => {
    useCodaStore.setState((s) => ({
      tracks: s.tracks.map((track) => (track.id === 't1' ? { ...track, localPath: '/a/b.mp3', localSourceId: 's', missing: true } : track)),
    }));
    open();
    flip();
    expect(rowTitles()).toEqual(['Drei', 'Eins', 'Zwei']);
    const badges = back().getAllByText('Datei fehlt');
    expect(badges).toHaveLength(1);
    expect(badges[0].closest('tr')?.textContent).toContain('Eins');
  });

  it('Titel, die es im Store nicht mehr gibt, fallen aus der Liste; "oben/unten" überspringt sie', () => {
    useCodaStore.setState((s) => ({
      playlists: s.playlists.map((p) => (p.id === id ? { ...p, trackIds: ['t3', 'weg', 't1', 't2'] } : p)),
    }));
    open();
    flip();
    expect(rowTitles()).toEqual(['Drei', 'Eins', 'Zwei']);
    fireEvent.keyDown(within(back().getByText('Drei').closest('tr') as HTMLElement).getAllByRole('button')[0], { key: 'ArrowDown', altKey: true });
    expect(rowTitles()).toEqual(['Eins', 'Drei', 'Zwei']);
  });

  it('große Playlisten rendern nur einen Ausschnitt der Zeilen (Windowing im Dialog)', () => {
    const many = Array.from({ length: 3000 }, (_, index) => makeTrack(`m${index}`, { title: `Lied ${index}` }));
    resetStore(many);
    const bigId = state().createPlaylist('Gross');
    state().addTracksToPlaylist(bigId, many.map((track) => track.id));
    open(bigId);
    flip();
    const rendered = back().getAllByTestId('album-row').length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(100);
    expect(front().getByText(/^3[.,]?000 Titel/)).toBeTruthy();
    // Das Umsortieren bleibt auf Playlist-Ebene korrekt (Titel außerhalb des Ausschnitts zählen mit).
    expect(playlist(bigId).trackIds).toHaveLength(3000);
  });
});

describe('Verlauf, X und Escape wie beim Album', () => {
  const nav2 = () => within(screen.getByRole('navigation'));
  const header = () => within(screen.getByTestId('app-header'));
  const historyBack = () => header().getByRole('button', { name: 'Zurück' }) as HTMLButtonElement;
  const historyForward = () => header().getByRole('button', { name: 'Vor' }) as HTMLButtonElement;

  beforeEach(() => fill(['t1', 't2']));

  it('Playlist öffnen ist ein Schritt: Zurück schließt die Ansicht, Vor öffnet sie wieder', () => {
    render(<App />);
    fireEvent.click(nav2().getByRole('button', { name: 'Playlists' }));
    fireEvent.click(screen.getAllByRole('button', { name: /^Mix/ })[0]);
    expect(screen.getByRole('dialog', { name: 'Mix' })).toBeTruthy();
    expect(historyBack().disabled).toBe(false);

    fireEvent.click(historyBack());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(nav2().getByRole('button', { name: 'Playlists' }).getAttribute('aria-current')).toBe('page');
    expect(historyForward().disabled).toBe(false);

    fireEvent.click(historyForward());
    expect(screen.getByRole('dialog', { name: 'Mix' })).toBeTruthy();
    expect(historyForward().disabled).toBe(true);
  });

  it('X schließt und gibt den Fokus an die Kachel zurück; das Schließen zählt als Schritt zurück', () => {
    render(<App />);
    fireEvent.click(nav2().getByRole('button', { name: 'Playlists' }));
    const tile = screen.getAllByRole('button', { name: /^Mix/ })[0];
    tile.focus();
    fireEvent.click(tile);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dialog schließen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(tile);
    // Zurück steht wieder auf der Playlists-Ansicht, Vor öffnet die Playlist erneut (kein doppelter Eintrag).
    expect(historyForward().disabled).toBe(false);
    fireEvent.click(historyForward());
    expect(screen.getByRole('dialog', { name: 'Mix' })).toBeTruthy();
  });

  it('Escape dreht erst zur Vorderseite zurück, dann schließt es; Umdrehen-Knopf wie beim Album', () => {
    open();
    expect(face('front').getAttribute('aria-hidden')).toBe('false');
    flip();
    expect(face('back').getAttribute('aria-hidden')).toBe('false');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(face('front').getAttribute('aria-hidden')).toBe('false');
    expect(screen.getByRole('dialog', { name: 'Mix' })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('der X-Knopf steht links neben dem Umdrehen-Knopf', () => {
    open();
    const buttons = within(dialog()).getAllByRole('button');
    expect(buttons[0].getAttribute('aria-label')).toBe('Dialog schließen');
    expect(buttons[1].textContent).toContain('Titelliste (Rückseite)');
  });

  it('Playlists aus Home, Suche und Warteschlange öffnen dieselbe Ansicht (Quelle: Navigation)', () => {
    render(<App />);
    fireEvent.click(nav2().getByRole('button', { name: 'Home' }));
    act(() => nav().openPlaylist(id));
    expect(screen.getByRole('dialog', { name: 'Mix' })).toBeTruthy();
    expect(nav().album).toMatchObject({ playlistId: id });
  });
});

describe('Was beim Dienst verschwindet, bleibt sichtbar gekennzeichnet', () => {
  const mirror = (patch: object) =>
    act(() =>
      useCodaStore.setState({
        playlists: [
          {
            ...playlist(id),
            trackIds: ['t1', 't2'],
            origin: { source: 'tidal', externalId: 'x', lastSyncedAt: '2026-12-20T10:00:00.000Z' },
            ...patch,
          },
        ],
      }),
    );

  it('nur fehlende Titel tragen „Nur in Coda“', () => {
    mirror({ goneTrackIds: ['t2'] });
    open();
    flip();
    const rows = back().getAllByTestId('album-row');
    expect(rows.map((row) => within(row).queryByText('Nur in Coda') !== null)).toEqual([false, true]);
    expect(screen.queryByTestId('playlist-missing')).toBeNull();
  });

  it('eine beim Dienst fehlende Playlist zeigt den Hinweis mit Datum', () => {
    mirror({
      origin: { source: 'tidal', externalId: 'x', lastSyncedAt: '2026-12-20T10:00:00.000Z', missingSince: '2026-12-24T10:00:00.000Z' },
    });
    open();
    expect(front().getByTestId('playlist-missing').textContent).toMatch(/Nicht mehr in deinem Konto bei Tidal \(bemerkt am .*24.*\)/);
  });
});
