import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { PROFILE_STORAGE_KEY } from '../profile/profile';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { useNavStore } from '../store/useNavStore';
import { makeTrack, resetStore } from '../test/fixtures';
import type { CollectionRecord } from '../types/music';

const state = () => useCodaStore.getState();
const nav = () => within(screen.getByRole('navigation', { name: 'Hauptnavigation' }));
const navNames = () => nav().getAllByRole('button').map((button) => button.textContent?.trim());
const goTo = (name: string | RegExp) => fireEvent.click(nav().getByRole('button', { name }));
const stored = () => JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? 'null') as Record<string, unknown> | null;

const record = (id: string, overrides: Partial<CollectionRecord> = {}): CollectionRecord => ({
  id,
  artist: `Künstler ${id}`,
  album: `Album ${id}`,
  format: 'vinyl',
  addedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore([makeTrack('t1', { title: 'Lied', artist: 'Lena Marrow', album: 'Nachtfahrt', albumArtist: 'Lena Marrow' })]);
  window.confirm = vi.fn(() => true);
  document.body.innerHTML = '';
});

/** Öffnet das Drei-Punkte-Menü der Platte (Liste oder Kachel) und wählt den Eintrag. */
const chooseFromMenu = (album: string, artist: string, item: string) => {
  fireEvent.click(screen.getByRole('button', { name: `Weitere Aktionen für ${album} von ${artist}` }));
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: item }));
};

const rowNames = () =>
  within(screen.getByRole('table', { name: 'Platten' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.getAttribute('data-record-id'));

/** Öffnet die Einstellungen auf der Plattensammlung (wie der Nutzer: Navigation, sonst über „Quelle hinzufügen“). */
function openSourcesPane() {
  fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Einstellungen' }));
  const records = dialog.queryByRole('button', { name: 'Plattensammlung' });
  if (records) {
    fireEvent.click(records);
    return;
  }
  fireEvent.click(dialog.getByRole('button', { name: 'Quelle hinzufügen' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Plattensammlung einrichten' }));
}

const closeSettings = () => fireEvent.keyDown(window, { key: 'Escape' });

describe('Sichtbarkeit der Navigation "Plattensammlung"', () => {
  it('Standard (aus, keine Einträge): unsichtbar', () => {
    render(<App />);
    expect(navNames()).toEqual(['Home', 'Kollektion', 'Playlists', 'Künstler', 'Wunschliste', 'Warteschlange', 'Einstellungen']);
    expect(screen.queryByRole('button', { name: 'Plattensammlung' })).toBeNull();
  });

  it('eingeschaltet: sichtbar, direkt nach der Kollektion und vor den Playlists', () => {
    useProfileStore.getState().setRecordsEnabled(true);
    render(<App />);
    expect(navNames()).toEqual(['Home', 'Kollektion', 'Plattensammlung', 'Playlists', 'Künstler', 'Wunschliste', 'Warteschlange', 'Einstellungen']);
  });

  it('ausgeschaltet, aber mit Einträgen: sichtbar', () => {
    useCodaStore.setState({ records: [record('r1')] });
    render(<App />);
    expect(navNames()).toContain('Plattensammlung');
  });

  it('Englisch: "Record collection"', () => {
    useProfileStore.getState().setRecordsEnabled(true);
    useProfileStore.getState().setLocale('en');
    render(<App />);
    expect(
      within(screen.getByRole('navigation')).getAllByRole('button').map((button) => button.textContent?.trim()),
    ).toContain('Record collection');
  });

  it('Einrichten in den Einstellungen zeigt die Plattensammlung; Vergessen entfernt sie samt Einträgen', async () => {
    render(<App />);
    openSourcesPane();
    fireEvent.click(screen.getByRole('button', { name: 'Plattensammlung einrichten' }));
    expect(stored()?.recordsEnabled).toBe(true);
    closeSettings();
    expect(navNames()).toContain('Plattensammlung');
    openSourcesPane();
    fireEvent.click(screen.getByRole('button', { name: 'Plattensammlung vergessen' }));
    const dialog = within(screen.getByRole('alertdialog'));
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Plattensammlung' } });
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Vergessen' }));
    });
    closeSettings();
    expect(navNames()).not.toContain('Plattensammlung');
  });
  it('wird die Ansicht verlassen müssen (letzter Eintrag gelöscht, Schalter aus), geht es zurück zur Kollektion', () => {
    useCodaStore.setState({ records: [record('r1')] });
    render(<App />);
    goTo('Plattensammlung');
    expect(screen.getByRole('heading', { name: 'Plattensammlung', level: 2 })).toBeTruthy();
    chooseFromMenu('Album r1', 'Künstler r1', 'Löschen');
    expect(state().records).toEqual([]);
    expect(screen.queryByRole('heading', { name: 'Plattensammlung', level: 2 })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Kollektion', level: 2 })).toBeTruthy();
  });
});

describe('Plattensammlung: Ansicht, Anlegen, Bearbeiten, Löschen', () => {
  beforeEach(() => useProfileStore.getState().setRecordsEnabled(true));

  it('leere Sammlung: Hinweis; keine Titel oder Alben der Kollektion werden erfunden', () => {
    render(<App />);
    goTo('Plattensammlung');
    expect(screen.getByText(/Noch keine Platten/)).toBeTruthy();
    expect(state().tracks).toHaveLength(1);
  });

  it('Liste (Standard): Tabelle nach Künstler, dann Album sortiert, mit allen Spalten', () => {
    useCodaStore.setState({
      records: [
        record('z', { artist: 'Zappa', album: 'Joe' }),
        record('b', { artist: 'Abba', album: 'Waterloo', year: 1974, label: 'Polar', notes: 'Rauschen' }),
        record('a', { artist: 'abba', album: 'Arrival', format: 'ep' }),
      ],
    });
    render(<App />);
    goTo('Plattensammlung');
    expect(rowNames()).toEqual(['a', 'b', 'z']);
    const row = within(screen.getByRole('table', { name: 'Platten' })).getAllByRole('row')[2];
    expect(row.textContent).toContain('Waterloo');
    expect(row.textContent).toContain('1974');
    expect(row.textContent).toContain('Polar');
    expect(row.textContent).toContain('Vinyl');
    // Die Notiz steht nicht in der Tabelle (nur im Formular); die Spalten sind LP-Nr, Künstler, Album, Jahr, Label, Größe, RPM, LP's, Genre, Stil, Format, Cover, Dateien.
    expect(row.textContent).not.toContain('Rauschen');
  });

  it('Umschalter Kacheln | Liste rechts; die Wahl wird gespeichert', () => {
    useCodaStore.setState({ records: [record('a'), record('b')] });
    render(<App />);
    goTo('Plattensammlung');
    const group = screen.getByRole('group', { name: 'Ansicht der Plattensammlung' });
    expect(screen.getByRole('table', { name: 'Platten' })).toBeTruthy();
    expect(within(group).getByRole('button', { name: 'Liste' }).getAttribute('aria-pressed')).toBe('true');
    // rechts in der Zeile unter dem Seitenkopf
    expect(screen.getByTestId('page-toolbar-actions').contains(group)).toBe(true);
    fireEvent.click(within(group).getByRole('button', { name: 'Kacheln' }));
    expect(screen.queryByRole('table')).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Platten' })).getAllByRole('listitem')).toHaveLength(2);
    expect(stored()?.recordLayout).toBe('grid');
    fireEvent.click(within(group).getByRole('button', { name: 'Liste' }));
    expect(stored()?.recordLayout).toBeUndefined();
  });

  it('Hinzufügen: Formular mit Künstler, Album, Jahr, Label, Format, Notiz; Pflichtfelder und Jahr werden geprüft', () => {
    render(<App />);
    goTo('Plattensammlung');
    fireEvent.click(screen.getByRole('button', { name: 'Platte hinzufügen' }));
    const dialog = screen.getByRole('dialog', { name: 'Platte hinzufügen' });
    const submit = within(dialog).getByRole('button', { name: 'Hinzufügen' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Künstler'), { target: { value: 'Pink Floyd' } });
    fireEvent.change(within(dialog).getByLabelText('Album'), { target: { value: 'The Wall' } });
    expect(submit.disabled).toBe(false);
    fireEvent.change(within(dialog).getByLabelText('Jahr'), { target: { value: '19x9' } });
    fireEvent.click(submit);
    expect(within(dialog).getByRole('alert').textContent).toMatch(/vierstellig/);
    expect(state().records).toEqual([]);
    fireEvent.change(within(dialog).getByLabelText('Jahr'), { target: { value: '1979' } });
    fireEvent.change(within(dialog).getByLabelText('Label'), { target: { value: 'Harvest' } });
    fireEvent.change(within(dialog).getByLabelText('Format'), { target: { value: 'cd' } });
    fireEvent.change(within(dialog).getByLabelText('Notiz'), { target: { value: 'Remaster' } });
    fireEvent.click(submit);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state().records[0]).toMatchObject({ artist: 'Pink Floyd', album: 'The Wall', year: 1979, label: 'Harvest', format: 'cd', notes: 'Remaster' });
    expect(rowNames()).toHaveLength(1);
  });

  it('Format: Standard ist Vinyl; alle sechs Formate stehen zur Wahl', () => {
    render(<App />);
    goTo('Plattensammlung');
    fireEvent.click(screen.getByRole('button', { name: 'Platte hinzufügen' }));
    const format = within(screen.getByRole('dialog')).getByLabelText('Format') as HTMLSelectElement;
    expect(format.value).toBe('vinyl');
    expect([...format.options].map((option) => option.textContent)).toEqual(['Vinyl', 'Single', 'EP', 'Kassette', 'CD', 'Sonstiges']);
  });

  it('Bearbeiten: Formular ist vorbelegt, Speichern ändert den Eintrag', () => {
    useCodaStore.setState({ records: [record('r1', { artist: 'Abba', album: 'Arrival', year: 1976 })] });
    render(<App />);
    goTo('Plattensammlung');
    chooseFromMenu('Arrival', 'Abba', 'Platte bearbeiten');
    const dialog = screen.getByRole('dialog', { name: 'Platte bearbeiten' });
    expect((within(dialog).getByLabelText('Künstler') as HTMLInputElement).value).toBe('Abba');
    expect((within(dialog).getByLabelText('Jahr') as HTMLInputElement).value).toBe('1976');
    fireEvent.change(within(dialog).getByLabelText('Album'), { target: { value: 'Arrival (Remaster)' } });
    fireEvent.change(within(dialog).getByLabelText('Jahr'), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    expect(state().records).toHaveLength(1);
    expect(state().records[0]).toMatchObject({ id: 'r1', album: 'Arrival (Remaster)' });
    expect(state().records[0].year).toBeUndefined();
  });

  it('Löschen mit Bestätigung: Abbrechen behält, Bestätigen löscht', () => {
    useCodaStore.setState({ records: [record('r1', { artist: 'Abba', album: 'Arrival' }), record('r2')] });
    render(<App />);
    goTo('Plattensammlung');
    window.confirm = vi.fn(() => false);
    chooseFromMenu('Arrival', 'Abba', 'Löschen');
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Arrival'));
    expect(state().records).toHaveLength(2);
    window.confirm = vi.fn(() => true);
    chooseFromMenu('Arrival', 'Abba', 'Löschen');
    expect(state().records.map((r) => r.id)).toEqual(['r2']);
  });

  it('Kacheln: Bearbeiten und Löschen (Drei-Punkte-Menü) funktionieren auch dort', () => {
    useProfileStore.getState().setRecordLayout('grid');
    useCodaStore.setState({ records: [record('r1', { artist: 'Abba', album: 'Arrival' })] });
    render(<App />);
    goTo('Plattensammlung');
    chooseFromMenu('Arrival', 'Abba', 'Platte bearbeiten');
    expect(screen.getByRole('dialog', { name: 'Platte bearbeiten' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dialog schließen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    window.confirm = vi.fn(() => true);
    chooseFromMenu('Arrival', 'Abba', 'Löschen');
    expect(state().records).toEqual([]);
  });

  it('Suche (globale Suche, Vorfilter Plattensammlung): Künstler, Album, Label; "keine Treffer" bei Leere', () => {
    useCodaStore.setState({
      records: [
        record('a', { artist: 'Abba', album: 'Arrival', label: 'Polar' }),
        record('b', { artist: 'Sigur Rós', album: 'Ágætis byrjun' }),
        record('c', { artist: 'Zappa', album: 'Joe' }),
      ],
    });
    render(<App />);
    goTo('Plattensammlung');
    const search = screen.getByLabelText('Plattensammlung durchsuchen');
    expect(screen.getByTestId('app-header').contains(search)).toBe(true);
    fireEvent.change(search, { target: { value: 'ros' } });
    return vi.waitFor(() => {
      expect(rowNames()).toEqual(['b']);
    }).then(() => {
      fireEvent.change(search, { target: { value: 'polar' } });
      return vi.waitFor(() => expect(rowNames()).toEqual(['a']));
    }).then(() => {
      fireEvent.change(search, { target: { value: 'gibtsnicht' } });
      return vi.waitFor(() => expect(screen.getByText('Keine Platten gefunden.')).toBeTruthy());
    });
  });
});

describe('Vinyl-Kennzeichnung in der Kollektion', () => {
  const tracks = [
    makeTrack('n1', { title: 'Lied Eins', artist: 'Lena Marrow', album: 'Nachtfahrt', albumArtist: 'Lena Marrow', trackNumber: 1 }),
    makeTrack('n2', { title: 'Lied Zwei', artist: 'Lena Marrow', album: 'Nachtfahrt', albumArtist: 'Lena Marrow', trackNumber: 2 }),
    makeTrack('s1', { title: 'Hello', artist: 'Sigur Rós', album: 'Ágætis byrjun', albumArtist: 'Sigur Rós' }),
    makeTrack('o1', { title: 'Anderes', artist: 'Jemand', album: 'Ohne Platte', albumArtist: 'Jemand' }),
  ];
  beforeEach(() => resetStore(tracks));

  const cards = () => screen.getAllByRole('listitem').filter((li) => li.hasAttribute('data-album-card'));
  const card = (title: string) => cards().find((li) => li.textContent?.includes(title)) as HTMLElement;

  it('Badge "Vinyl" nur an Alben mit passender Platte (Vinyl/Single/EP), normalisiert (Groß/Klein, Akzente)', () => {
    useCodaStore.setState({
      records: [
        record('r1', { artist: 'LENA marrow', album: 'nachtfahrt', format: 'vinyl' }),
        record('r2', { artist: 'Sigur Ros', album: 'Agætis byrjun', format: 'ep' }),
        record('r3', { artist: 'Jemand', album: 'Ohne Platte', format: 'cd' }),
      ],
    });
    render(<App />);
    expect(within(card('Nachtfahrt')).getByTestId('vinyl-badge').textContent).toBe('Vinyl');
    expect(within(card('Ágætis byrjun')).getByTestId('vinyl-badge')).toBeTruthy();
    // CD zählt nicht
    expect(within(card('Ohne Platte')).queryByTestId('vinyl-badge')).toBeNull();
    expect(screen.getAllByTestId('vinyl-badge')).toHaveLength(2);
    // Der Knopf nennt es auch für Hilfstechnik.
    expect(within(card('Nachtfahrt')).getByRole('button', { name: /auch auf Vinyl in deiner Plattensammlung/ })).toBeTruthy();
  });

  it('ohne passende Platte kein Vinyl-Badge; eine Platte ohne Titel erscheint (Regel seit B2) als Album mit "Nur Platte"', () => {
    useCodaStore.setState({ records: [record('r1', { artist: 'Nur auf Platte', album: 'Ohne MP3' })] });
    render(<App />);
    expect(screen.queryByTestId('vinyl-badge')).toBeNull();
    expect(cards()).toHaveLength(4);
    expect(within(card('Ohne MP3')).getByTestId('record-only-badge').textContent).toBe('Nur Platte');
    // Es entstehen keine erfundenen Titel.
    expect(state().tracks).toHaveLength(tracks.length);
  });

  it('Englisch: dasselbe Badge "Vinyl"', () => {
    useProfileStore.getState().setLocale('en');
    useCodaStore.setState({ records: [record('r1', { artist: 'Lena Marrow', album: 'Nachtfahrt' })] });
    render(<App />);
    expect(within(card('Nachtfahrt')).getByTestId('vinyl-badge').textContent).toBe('Vinyl');
  });

  it('Album-Detailansicht: Hinweis "Auf Platte in deiner Sammlung" mit Link, der zum Eintrag springt', () => {
    useCodaStore.setState({
      records: [record('r0', { artist: 'Zappa', album: 'Joe' }), record('r1', { artist: 'Lena Marrow', album: 'Nachtfahrt' })],
    });
    render(<App />);
    fireEvent.click(within(card('Nachtfahrt')).getByRole('button', { name: /^Album Nachtfahrt/ }));
    const dialog = screen.getByRole('dialog', { name: 'Nachtfahrt' });
    const notice = within(dialog).getByTestId('vinyl-notice');
    expect(notice.textContent).toContain('Auf Platte in deiner Sammlung');
    fireEvent.click(within(notice).getByRole('button', { name: /Eintrag in der Plattensammlung öffnen: Nachtfahrt/ }));
    // Die Albumansicht ist zu, die Plattensammlung offen, der Eintrag hervorgehoben.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Plattensammlung', level: 2 })).toBeTruthy();
    const highlighted = document.querySelector('[data-highlighted="true"]');
    expect(highlighted?.getAttribute('data-record-id')).toBe('r1');
    expect(nav().getByRole('button', { name: 'Plattensammlung' }).getAttribute('aria-current')).toBe('page');
  });

  it('Album ohne Platte: kein Hinweis in der Detailansicht', () => {
    useCodaStore.setState({ records: [record('r1', { artist: 'Jemand', album: 'Ohne Platte', format: 'cassette' })] });
    render(<App />);
    fireEvent.click(within(card('Ohne Platte')).getByRole('button', { name: /^Album Ohne Platte/ }));
    expect(within(screen.getByRole('dialog')).queryByTestId('vinyl-notice')).toBeNull();
  });
});

describe('Große Sammlungen: nur der sichtbare Ausschnitt wird gerendert', () => {
  const many = Array.from({ length: 1000 }, (_, i) => record(`r${String(i).padStart(4, '0')}`, { artist: `Band ${String(i).padStart(4, '0')}`, album: `Platte ${i}` }));
  beforeEach(() => {
    useProfileStore.getState().setRecordsEnabled(true);
    useCodaStore.setState({ records: many });
  });

  it('Liste: deutlich weniger Zeilen als Einträge, mit Abstandshalter', () => {
    render(<App />);
    goTo('Plattensammlung');
    const body = screen.getByRole('table', { name: 'Platten' }).querySelector('tbody') as HTMLElement;
    const rendered = body.querySelectorAll('tr[data-record-id]').length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(200);
    expect(body.querySelector('tr[aria-hidden="true"]')).not.toBeNull();
  });

  it('Kacheln: ebenfalls nur ein Ausschnitt', () => {
    useProfileStore.getState().setRecordLayout('grid');
    render(<App />);
    goTo('Plattensammlung');
    const rendered = screen.getByRole('list', { name: 'Platten' }).querySelectorAll('li[data-record-card]').length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(200);
  });

  it('Sprung zu einem Eintrag (Hervorhebung) rendert alles, damit das Ziel sichtbar wird', () => {
    render(<App />);
    goTo('Plattensammlung');
    // direkt über den Store springen, wie es der Hinweis im Album tut
    act(() => useNavStore.getState().openRecord('r0900'));
    return vi.waitFor(() => {
      expect(document.querySelector('[data-highlighted="true"]')?.getAttribute('data-record-id')).toBe('r0900');
    });
  });
});
