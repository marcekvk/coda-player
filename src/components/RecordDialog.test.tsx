import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveLocale } from '../i18n';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import type { CollectionRecord } from '../types/music';
import { RecordDialog } from './RecordDialog';

const mocks = vi.hoisted(() => ({
  resize: vi.fn(async (blob: Blob) => blob),
  save: vi.fn(async (id: string) => `coda-cover:${id}#v1`),
  remove: vi.fn(async () => undefined),
  search: vi.fn(),
  tags: vi.fn(),
  spotify: vi.fn(),
  importFiles: vi.fn(),
}));

vi.mock('../adapters/recordCovers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../adapters/recordCovers')>()),
  resizeCoverImage: mocks.resize,
  saveRecordCover: mocks.save,
  deleteRecordCover: mocks.remove,
  searchRecordCover: mocks.search,
}));
vi.mock('../adapters/musicBrainzReleases', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../adapters/musicBrainzReleases')>()),
  fetchReleaseTags: mocks.tags,
}));
vi.mock('../enrich/spotifyArtist', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../enrich/spotifyArtist')>()),
  fetchSpotifyArtist: mocks.spotify,
}));
vi.mock('../adapters/localImport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../adapters/localImport')>()),
  importLocalFiles: mocks.importFiles,
}));

const state = () => useCodaStore.getState();
const MB = '5b11f4ce-a62d-471e-81fc-a69a8278c7da';

const record = (id: string, overrides: Partial<CollectionRecord> = {}): CollectionRecord => ({
  id,
  artist: `Künstler ${id}`,
  album: `Album ${id}`,
  format: 'vinyl',
  addedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const typeInChips = (label: string, value: string) => {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  return input;
};
const chips = (label: string) => {
  const input = screen.getByLabelText(label);
  const wrapper = input.parentElement as HTMLElement;
  return Array.from(wrapper.querySelectorAll('[data-chip]')).map((chip) => chip.textContent);
};
const save = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /^(Hinzufügen|Speichern)$/ }));
  });
};

beforeEach(() => {
  setActiveLocale('de');
  useSpotifyStore.setState({ connected: false });
  resetStore();
  window.confirm = vi.fn(() => true);
  for (const mock of Object.values(mocks)) {
    mock.mockClear();
  }
  mocks.resize.mockImplementation(async (blob: Blob) => blob);
  mocks.save.mockImplementation(async (id: string) => `coda-cover:${id}#v1`);
  mocks.search.mockReset();
  mocks.tags.mockReset();
  mocks.spotify.mockReset();
  mocks.importFiles.mockReset();
});

describe('Formular: neue Felder und Pflichtangaben', () => {
  it('Pflicht sind Künstler und Album; ohne sie ist Hinzufügen gesperrt', () => {
    render(<RecordDialog onClose={() => undefined} />);
    const submit = () => screen.getByRole('button', { name: 'Hinzufügen' }) as HTMLButtonElement;
    expect(submit().disabled).toBe(true);
    type('Künstler', 'Kate Bush');
    expect(submit().disabled).toBe(true);
    type('Album', 'Hounds of Love');
    expect(submit().disabled).toBe(false);
  });

  it('alle Felder: LP-Nr, Künstler, Album, Jahr, Label, Format, Größe (Standard 12"), RPM, LP\'s (Standard 1), Genre, Stil, Notiz, Cover', () => {
    render(<RecordDialog onClose={() => undefined} />);
    for (const label of ['LP-Nr', 'Künstler', 'Album', 'Jahr', 'Label', 'Format', 'Größe', 'RPM', "LP's", 'Genre', 'Stil', 'Notiz']) {
      expect(screen.getByLabelText(label), label).toBeTruthy();
    }
    expect(screen.getByRole('group', { name: 'Cover' })).toBeTruthy();
    expect((screen.getByLabelText('Größe') as HTMLSelectElement).value).toBe('12"');
    expect((screen.getByLabelText("LP's") as HTMLInputElement).value).toBe('1');
    expect((screen.getByLabelText('Format') as HTMLSelectElement).value).toBe('vinyl');
    // Beim Anlegen gibt es weder Löschen noch Dateien.
    expect(screen.queryByRole('button', { name: 'Platte löschen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Audiodateien hinzufügen' })).toBeNull();
  });

  it('speichert eine neue Platte mit allen Angaben', async () => {
    const onClose = vi.fn();
    render(<RecordDialog onClose={onClose} />);
    type('LP-Nr', 'A-07');
    type('Künstler', 'Kate Bush');
    type('Album', 'Hounds of Love');
    type('Jahr', '1985');
    type('Label', 'EMI');
    fireEvent.change(screen.getByLabelText('Größe'), { target: { value: '10"' } });
    fireEvent.change(screen.getByLabelText('RPM'), { target: { value: '45' } });
    type("LP's", '2');
    const genre = typeInChips('Genre', 'Art Pop');
    fireEvent.keyDown(genre, { key: 'Enter' });
    const style = typeInChips('Stil', 'Synth');
    fireEvent.keyDown(style, { key: ',' });
    type('Notiz', 'Erstpressung');
    await save();
    expect(onClose).toHaveBeenCalled();
    expect(state().records[0]).toMatchObject({
      lpNumber: 'A-07',
      artist: 'Kate Bush',
      album: 'Hounds of Love',
      year: 1985,
      label: 'EMI',
      format: 'vinyl',
      formatSize: '10"',
      rpm: 45,
      discCount: 2,
      genres: ['Art Pop'],
      styles: ['Synth'],
      notes: 'Erstpressung',
    });
  });

  it('Größe "Sonstiges …": Freitext; beim Bearbeiten einer Freitext-Größe ist sie vorbelegt', async () => {
    const { unmount } = render(<RecordDialog onClose={() => undefined} />);
    type('Künstler', 'A');
    type('Album', 'B');
    fireEvent.change(screen.getByLabelText('Größe'), { target: { value: '__other' } });
    type('Größe (Freitext)', '7″ Maxi');
    await save();
    // Zollzeichen werden vereinheitlicht (″ wird zu "), der Freitext bleibt sonst erhalten.
    expect(state().records[0].formatSize).toBe('7" Maxi');
    unmount();
    render(<RecordDialog record={state().records[0]} onClose={() => undefined} />);
    expect((screen.getByLabelText('Größe') as HTMLSelectElement).value).toBe('__other');
    expect((screen.getByLabelText('Größe (Freitext)') as HTMLInputElement).value).toBe('7" Maxi');
  });

  it('Fehler der Prüfung stehen im Formular (RPM, LP-Anzahl, Jahr, zu lange LP-Nr); nichts wird gespeichert', async () => {
    render(<RecordDialog onClose={() => undefined} />);
    type('Künstler', 'A');
    type('Album', 'B');
    type("LP's", '0');
    await save();
    expect(screen.getByRole('alert').textContent).toContain('Anzahl der LPs');
    type("LP's", '1');
    type('Jahr', '19x');
    await save();
    expect(screen.getByRole('alert').textContent).toContain('Jahr');
    expect(state().records).toEqual([]);
  });

  it('Bearbeiten: Felder sind vorbelegt; Speichern ändert den Eintrag, nicht genannte Daten bleiben (Verknüpfung, MusicBrainz-ID)', async () => {
    useCodaStore.setState({
      records: [record('r1', { lpNumber: '12', formatSize: '7"', rpm: 45, discCount: 3, genres: ['Dub'], styles: ['Roots'], linkedAlbumKey: 'k', mbReleaseId: MB })],
    });
    render(<RecordDialog record={state().records[0]} onClose={() => undefined} />);
    expect((screen.getByLabelText('LP-Nr') as HTMLInputElement).value).toBe('12');
    expect((screen.getByLabelText('Größe') as HTMLSelectElement).value).toBe('7"');
    expect((screen.getByLabelText('RPM') as HTMLSelectElement).value).toBe('45');
    expect((screen.getByLabelText("LP's") as HTMLInputElement).value).toBe('3');
    expect(chips('Genre')).toEqual(['Dub']);
    expect(chips('Stil')).toEqual(['Roots']);
    type('Album', 'Neuer Titel');
    await save();
    expect(state().records[0]).toMatchObject({ album: 'Neuer Titel', lpNumber: '12', discCount: 3, linkedAlbumKey: 'k', mbReleaseId: MB, genres: ['Dub'] });
  });

  it('Löschen mit Bestätigung: Abbruch lässt alles, Bestätigung löscht Eintrag und Cover', () => {
    useCodaStore.setState({ records: [record('r1')] });
    const onClose = vi.fn();
    render(<RecordDialog record={state().records[0]} onClose={onClose} />);
    window.confirm = vi.fn(() => false);
    fireEvent.click(screen.getByRole('button', { name: 'Platte löschen' }));
    expect(state().records).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    window.confirm = vi.fn(() => true);
    fireEvent.click(screen.getByRole('button', { name: 'Platte löschen' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Album r1'));
    expect(state().records).toEqual([]);
    expect(mocks.remove).toHaveBeenCalledWith('r1');
    expect(onClose).toHaveBeenCalled();
  });

  it('Englisch: Beschriftungen in der aktiven Sprache', () => {
    setActiveLocale('en');
    render(<RecordDialog onClose={() => undefined} />);
    for (const label of ['LP no.', 'Artist', 'Album', 'Year', 'Size', 'RPM', 'Discs', 'Genre', 'Style']) {
      expect(screen.getByLabelText(label), label).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Find cover' })).toBeTruthy();
  });
});

describe('Genre und Stil: Chips mit Vorschlägen', () => {
  it('Enter, Komma und Semikolon fügen hinzu, Doppelte (ohne Groß-/Kleinschreibung) nicht, Rücktaste im leeren Feld nimmt zurück, das X entfernt', () => {
    render(<RecordDialog onClose={() => undefined} />);
    const input = typeInChips('Genre', 'Jazz');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: 'Blue Note' } });
    fireEvent.keyDown(input, { key: ',' });
    fireEvent.change(input, { target: { value: 'jazz' } });
    fireEvent.keyDown(input, { key: ';' });
    expect(chips('Genre')).toEqual(['Jazz', 'Blue Note']);
    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(chips('Genre')).toEqual(['Jazz']);
    fireEvent.click(screen.getByRole('button', { name: 'Jazz entfernen' }));
    expect(chips('Genre')).toEqual([]);
  });

  it('Enter im Chip-Feld schickt das Formular nicht ab; Verlassen des Feldes übernimmt den Text', () => {
    const onClose = vi.fn();
    render(<RecordDialog onClose={onClose} />);
    type('Künstler', 'A');
    type('Album', 'B');
    const input = typeInChips('Stil', 'Dub');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();
    expect(state().records).toEqual([]);
    fireEvent.change(input, { target: { value: 'Roots' } });
    fireEvent.blur(input);
    expect(chips('Stil')).toEqual(['Dub', 'Roots']);
  });

  it('Autovervollständigung: Vorschläge aus vorhandenen Platten (nach Häufigkeit) und aus dem Grundstock, gefiltert beim Tippen; Klick fügt hinzu', () => {
    useCodaStore.setState({
      records: [record('r1', { genres: ['Krautrock'], styles: ['Motorik'] }), record('r2', { genres: ['Krautrock', 'Dub'] })],
    });
    render(<RecordDialog onClose={() => undefined} />);
    const suggestions = () =>
      within(screen.getByRole('list', { name: 'Vorschläge für Genre' }))
        .getAllByRole('button')
        .map((button) => button.textContent);
    expect(suggestions().slice(0, 2)).toEqual(['Krautrock', 'Dub']);
    expect(suggestions()).toContain('Ambient'); // Grundstock (alphabetisch nach den vorhandenen Werten)
    typeInChips('Genre', 'kraut');
    expect(suggestions()).toEqual(['Krautrock']);
    fireEvent.click(screen.getByRole('button', { name: 'Krautrock hinzufügen' }));
    expect(chips('Genre')).toEqual(['Krautrock']);
    // gewählte Werte verschwinden aus den Vorschlägen; Stil kennt die vorhandenen Stile
    expect(screen.queryByRole('button', { name: 'Krautrock hinzufügen' })).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Vorschläge für Stil' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Motorik']);
  });
});

describe('Cover: hochladen, suchen, übernehmen', () => {
  const png = (name = 'cover.png') => new File(['bild'], name, { type: 'image/png' });
  const upload = (file: File) => fireEvent.change(screen.getByTestId('record-cover-input'), { target: { files: [file] } });

  it('Upload: wird verkleinert, beim Speichern in IndexedDB abgelegt (Schlüssel = Platten-ID); im Store steht nur der Verweis', async () => {
    render(<RecordDialog onClose={() => undefined} />);
    type('Künstler', 'A');
    type('Album', 'B');
    await act(async () => upload(png()));
    expect(mocks.resize).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/beim Speichern übernommen/)).toBeTruthy();
    expect(mocks.save).not.toHaveBeenCalled(); // erst mit Speichern
    await save();
    const saved = state().records[0];
    expect(mocks.save).toHaveBeenCalledWith(saved.id, expect.any(Blob));
    expect(saved.coverUrl).toBe(`coda-cover:${saved.id}#v1`);
    expect(saved.coverUrl?.startsWith('data:')).toBe(false);
  });

  it('Abbrechen ohne Speichern legt nichts ab', () => {
    const onClose = vi.fn();
    render(<RecordDialog onClose={onClose} />);
    type('Künstler', 'A');
    type('Album', 'B');
    act(() => upload(png()));
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(mocks.save).not.toHaveBeenCalled();
    expect(state().records).toEqual([]);
  });

  it('nur JPG und PNG, höchstens 5 MB: sonst Hinweis, kein Bild', async () => {
    render(<RecordDialog onClose={() => undefined} />);
    await act(async () => upload(new File(['x'], 'a.gif', { type: 'image/gif' })));
    expect(screen.getByRole('alert').textContent).toContain('JPG- und PNG');
    const big = png('gross.png');
    Object.defineProperty(big, 'size', { value: 5 * 1024 * 1024 + 1 });
    await act(async () => upload(big));
    expect(screen.getByRole('alert').textContent).toContain('größer als 5 MB');
    expect(mocks.resize).not.toHaveBeenCalled();
  });

  it('ein nicht lesbares Bild: Hinweis', async () => {
    mocks.resize.mockRejectedValueOnce(new Error('decode'));
    render(<RecordDialog onClose={() => undefined} />);
    await act(async () => upload(png()));
    expect(screen.getByRole('alert').textContent).toContain('nicht gelesen');
  });

  it('"Cover suchen": Treffer mit Vorschau; erst "Übernehmen" stellt es bereit und merkt die MusicBrainz-ID', async () => {
    mocks.search.mockResolvedValue({ status: 'found', releaseId: MB, blob: new Blob(['x'], { type: 'image/jpeg' }), title: 'Hounds of Love', artist: 'Kate Bush', year: 1985 });
    render(<RecordDialog onClose={() => undefined} />);
    type('Künstler', 'Kate Bush');
    type('Album', 'Hounds of Love');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cover suchen' })));
    expect(mocks.search).toHaveBeenCalledWith({ artist: 'Kate Bush', album: 'Hounds of Love' });
    const found = screen.getByRole('group', { name: 'Gefundenes Cover' });
    expect(found.textContent).toContain('Gefunden: Hounds of Love von Kate Bush');
    expect(screen.queryByText(/beim Speichern übernommen/)).toBeNull();
    await act(async () => fireEvent.click(within(found).getByRole('button', { name: 'Übernehmen' })));
    expect(screen.queryByRole('group', { name: 'Gefundenes Cover' })).toBeNull();
    expect(screen.getByText(/beim Speichern übernommen/)).toBeTruthy();
    await save();
    expect(state().records[0].mbReleaseId).toBe(MB);
    expect(state().records[0].coverUrl).toMatch(/^coda-cover:rec_/);
  });

  it('"Verwerfen" nimmt den Treffer zurück, ohne etwas zu ändern', async () => {
    mocks.search.mockResolvedValue({ status: 'found', releaseId: MB, blob: new Blob(['x'], { type: 'image/jpeg' }), title: 'T', artist: 'A' });
    render(<RecordDialog onClose={() => undefined} />);
    type('Künstler', 'A');
    type('Album', 'T');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cover suchen' })));
    fireEvent.click(screen.getByRole('button', { name: 'Verwerfen' }));
    expect(screen.queryByRole('group', { name: 'Gefundenes Cover' })).toBeNull();
    await save();
    expect(state().records[0].coverUrl).toBeUndefined();
    expect(state().records[0].mbReleaseId).toBeUndefined();
  });

  it('Fehler bleiben still: kein Treffer / 404 / Netzfehler zeigen nur einen Hinweis, keinen Alarm; die Suche braucht Künstler und Album', async () => {
    render(<RecordDialog onClose={() => undefined} />);
    expect((screen.getByRole('button', { name: 'Cover suchen' }) as HTMLButtonElement).disabled).toBe(true);
    type('Künstler', 'A');
    type('Album', 'B');
    mocks.search.mockResolvedValueOnce({ status: 'none' });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cover suchen' })));
    expect(screen.getAllByText('Kein Cover gefunden.').length).toBeGreaterThan(0);
    mocks.search.mockRejectedValueOnce(new Error('Keine Verbindung zu MusicBrainz.'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cover suchen' })));
    expect(screen.getByText('Keine Verbindung zu MusicBrainz.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Zuordnung ohne Cover (404): die Release-ID wird trotzdem gemerkt (für Genre-Vorschläge)', async () => {
    mocks.search.mockResolvedValue({ status: 'no-cover', releaseId: MB });
    render(<RecordDialog onClose={() => undefined} />);
    type('Künstler', 'A');
    type('Album', 'B');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cover suchen' })));
    await save();
    expect(state().records[0]).toMatchObject({ mbReleaseId: MB });
    expect(state().records[0].coverUrl).toBeUndefined();
  });

  it('Cover entfernen: das gespeicherte Cover wird beim Speichern gelöscht', async () => {
    useCodaStore.setState({ records: [record('r1', { coverUrl: 'coda-cover:r1#v1' })] });
    render(<RecordDialog record={state().records[0]} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cover entfernen' }));
    await save();
    expect(mocks.remove).toHaveBeenCalledWith('r1');
    expect(state().records[0].coverUrl).toBeUndefined();
  });
});

describe('Genre-Vorschläge holen (nur auf Knopfdruck)', () => {
  const fetchButton = () => screen.getByRole('button', { name: 'Vorschläge holen' }) as HTMLButtonElement;

  it('ohne MusicBrainz-Zuordnung (und ohne Spotify) gesperrt, mit Hinweis; es gibt keine Abfrage von selbst', () => {
    render(<RecordDialog onClose={() => undefined} />);
    expect(fetchButton().disabled).toBe(true);
    expect(screen.getByText(/braucht die Platte eine Zuordnung/)).toBeTruthy();
    expect(mocks.tags).not.toHaveBeenCalled();
  });

  it('mit mbReleaseId: Knopfdruck holt die Tags, sie erscheinen als Vorschläge für Genre und Stil', async () => {
    useCodaStore.setState({ records: [record('r1', { mbReleaseId: MB })] });
    mocks.tags.mockResolvedValue(['Shoegaze', 'Dream pop']);
    render(<RecordDialog record={state().records[0]} onClose={() => undefined} />);
    expect(mocks.tags).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(fetchButton()));
    expect(mocks.tags).toHaveBeenCalledWith(MB);
    expect(screen.getByText('2 Vorschläge ergänzt.')).toBeTruthy();
    const genreList = () => within(screen.getByRole('list', { name: 'Vorschläge für Genre' }));
    expect(genreList().getByRole('button', { name: 'Shoegaze hinzufügen' })).toBeTruthy();
    fireEvent.click(genreList().getByRole('button', { name: 'Dream pop hinzufügen' }));
    expect(chips('Genre')).toEqual(['Dream pop']);
    expect(within(screen.getByRole('list', { name: 'Vorschläge für Stil' })).getByRole('button', { name: 'Shoegaze hinzufügen' })).toBeTruthy();
  });

  it('ohne Treffer oder bei Fehler: nur die lokalen Vorschläge bleiben, ein leiser Hinweis', async () => {
    useCodaStore.setState({ records: [record('r1', { mbReleaseId: MB })] });
    render(<RecordDialog record={state().records[0]} onClose={() => undefined} />);
    mocks.tags.mockResolvedValueOnce([]);
    await act(async () => fireEvent.click(fetchButton()));
    expect(screen.getByText('Keine Vorschläge gefunden.')).toBeTruthy();
    mocks.tags.mockRejectedValueOnce(new Error('Keine Verbindung zu MusicBrainz.'));
    await act(async () => fireEvent.click(fetchButton()));
    expect(screen.getByText('Keine Verbindung zu MusicBrainz.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ambient hinzufügen' })).toBeTruthy(); // Grundstock bleibt
  });

  it('mit verbundenem Spotify: auch ohne Zuordnung möglich, Spotify-Genres kommen dazu', async () => {
    useSpotifyStore.setState({ connected: true });
    mocks.spotify.mockResolvedValue({ status: 'found', fromCache: true, artist: { id: 's', name: 'Kate Bush', genres: ['art pop', 'new wave'] } });
    render(<RecordDialog onClose={() => undefined} />);
    type('Künstler', 'Kate Bush');
    type('Album', 'Hounds of Love');
    expect(fetchButton().disabled).toBe(false);
    await act(async () => fireEvent.click(fetchButton()));
    expect(mocks.spotify).toHaveBeenCalledWith('Kate Bush', expect.any(Object));
    expect(mocks.tags).not.toHaveBeenCalled();
    expect(within(screen.getByRole('list', { name: 'Vorschläge für Genre' })).getByRole('button', { name: 'Art pop hinzufügen' })).toBeTruthy();
  });
});

describe('Audiodateien hinzufügen (Browser)', () => {
  const fileInput = () => screen.getByTestId('record-files-input');
  const record1 = () => record('r1', { artist: 'Lena Marrow', album: 'Nachtfahrt' });

  it('beim Bearbeiten: Anzahl der verknüpften Dateien (über den Album-Schlüssel) und der Knopf', () => {
    resetStore([
      makeTrack('t1', { artist: 'Lena Marrow', albumArtist: 'Lena Marrow', album: 'Nachtfahrt' }),
      makeTrack('t2', { artist: 'Lena Marrow', albumArtist: 'Lena Marrow', album: 'Nachtfahrt' }),
    ]);
    useCodaStore.setState({ records: [record1()] });
    render(<RecordDialog record={state().records[0]} onClose={() => undefined} />);
    expect(screen.getByText('2 Dateien verknüpft')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Audiodateien hinzufügen' })).toBeTruthy();
  });

  it('ohne Dateien: "Noch keine Dateien verknüpft."', () => {
    useCodaStore.setState({ records: [record1()] });
    render(<RecordDialog record={state().records[0]} onClose={() => undefined} />);
    expect(screen.getByText('Noch keine Dateien verknüpft.')).toBeTruthy();
  });

  it('der Knopf öffnet den vorhandenen Import; Künstler und Album der Platte gehen als Rückfall mit', async () => {
    useCodaStore.setState({ records: [record1()] });
    mocks.importFiles.mockImplementation(async (files: File[]) => {
      const trackId = state().addTrackToCoda({
        isrc: '',
        title: 'Lied',
        artist: 'Lena Marrow',
        album: 'Nachtfahrt',
        durationSec: 10,
        coverUrl: '',
        source: 'local',
      }).trackId;
      return { added: files.length, failed: [], trackIds: [trackId] };
    });
    render(<RecordDialog record={state().records[0]} onClose={() => undefined} />);
    const click = vi.spyOn(fileInput() as HTMLInputElement, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Audiodateien hinzufügen' }));
    expect(click).toHaveBeenCalled();
    await act(async () => fireEvent.change(fileInput(), { target: { files: [new File(['a'], 'lied.mp3', { type: 'audio/mpeg' })] } }));
    expect(mocks.importFiles).toHaveBeenCalledWith(expect.any(Array), undefined, { artist: 'Lena Marrow', album: 'Nachtfahrt' });
    // Die Titel passen zur Platte (Künstler + Album): die Verknüpfung entsteht über den Album-Schlüssel, kein extra linkedAlbumKey.
    expect(state().records[0].linkedAlbumKey).toBeUndefined();
    await waitFor(() => expect(screen.getByText('1 Datei verknüpft')).toBeTruthy());
  });

  it('nennen die Tags ein anderes Album, gewinnen die Tags und die Platte bleibt über den Album-Schlüssel verknüpft (linkedAlbumKey)', async () => {
    useCodaStore.setState({ records: [record1()] });
    let importedKey = '';
    mocks.importFiles.mockImplementation(async () => {
      const { trackId } = state().addTrackToCoda({
        isrc: '',
        title: 'Lied',
        artist: 'L. Marrow',
        album: 'Night Drive',
        durationSec: 10,
        coverUrl: '',
        source: 'local',
      });
      importedKey = (await import('../utils/albums')).albumKey(state().tracks.find((t) => t.id === trackId)!);
      return { added: 1, failed: [], trackIds: [trackId] };
    });
    render(<RecordDialog record={state().records[0]} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Audiodateien hinzufügen' }));
    await act(async () => fireEvent.change(fileInput(), { target: { files: [new File(['a'], 'lied.mp3', { type: 'audio/mpeg' })] } }));
    expect(state().records[0].linkedAlbumKey).toBe(importedKey);
    await waitFor(() => expect(screen.getByText('1 Datei verknüpft')).toBeTruthy());
  });

  it('Fehlgeschlagene Dateien werden gemeldet; es wird keine Verknüpfung erfunden', async () => {
    useCodaStore.setState({ records: [record1()] });
    mocks.importFiles.mockResolvedValue({ added: 0, failed: ['kaputt.mp3'], trackIds: [] });
    render(<RecordDialog record={state().records[0]} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Audiodateien hinzufügen' }));
    await act(async () => fireEvent.change(fileInput(), { target: { files: [new File(['a'], 'kaputt.mp3', { type: 'audio/mpeg' })] } }));
    expect(state().records[0].linkedAlbumKey).toBeUndefined();
    expect(screen.getByText('Noch keine Dateien verknüpft.')).toBeTruthy();
  });
});
