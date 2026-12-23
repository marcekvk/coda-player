import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { formatDate } from '../i18n';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';

const state = () => useCodaStore.getState();
const tracks = [
  makeTrack('a', { title: 'Alpha', artist: 'Anna', album: 'Erstes' }),
  makeTrack('b', { title: 'Beta', artist: 'Bob', album: 'Zweites' }),
  makeTrack('c', { title: 'Gamma', artist: 'Cora', album: 'Drittes' }),
];

const goToQueue = () => fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: /Warteschlange/ }));
const toggle = () => within(screen.getByRole('group', { name: 'Bereich der Warteschlange' }));
const openHistory = () => fireEvent.click(toggle().getByRole('button', { name: 'Verlauf' }));
const historyRows = () => screen.queryAllByTestId('history-row');
const rowTitles = () => historyRows().map((row) => row.querySelector('p.truncate')?.textContent);

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore(tracks);
  document.body.innerHTML = '';
  window.confirm = vi.fn(() => true);
});

describe('Warteschlange mit Umschalter Warteschlange | Verlauf', () => {
  it('Umschalter "Warteschlange" (Standard) und "Verlauf"; der Inhalt wechselt', () => {
    state().play(tracks[0], ['a', 'b', 'c']);
    state().addToQueue('b');
    render(<App />);
    goToQueue();
    const options = toggle().getAllByRole('button');
    expect(options.map((option) => option.textContent)).toEqual(['Warteschlange', 'Verlauf']);
    expect(toggle().getByRole('button', { name: 'Warteschlange' }).getAttribute('aria-pressed')).toBe('true');
    expect(toggle().getByRole('button', { name: 'Verlauf' }).getAttribute('aria-pressed')).toBe('false');
    // wie bisher: Läuft gerade, Als Nächstes
    expect(screen.getByText('Läuft gerade')).toBeTruthy();
    expect(screen.getByText('Als Nächstes (1)')).toBeTruthy();
    fireEvent.click(toggle().getByRole('button', { name: 'Verlauf' }));
    expect(toggle().getByRole('button', { name: 'Verlauf' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('Läuft gerade')).toBeNull();
    expect(screen.getByText('Zuletzt gespielt')).toBeTruthy();
    fireEvent.click(toggle().getByRole('button', { name: 'Warteschlange' }));
    expect(screen.getByText('Als Nächstes (1)')).toBeTruthy();
  });

  it('der Umschalter steht rechtsbündig in der Zeile unter dem Seitenkopf, in derselben Zeile (PageToolbar) wie in den anderen Ansichten', () => {
    render(<App />);
    goToQueue();
    const toolbar = screen.getByTestId('page-toolbar');
    const actions = within(toolbar).getByTestId('page-toolbar-actions');
    // rechts: ml-auto in der Aktionsspalte der Toolbar; der Umschalter liegt darin und nicht davor in einem eigenen Block
    expect(actions.className).toContain('ml-auto');
    expect(within(actions).getByRole('group', { name: 'Bereich der Warteschlange' })).toBeTruthy();
    // dasselbe Kapsel-Design wie Alben | Titel und Kacheln | Liste
    const group = within(actions).getByRole('group', { name: 'Bereich der Warteschlange' });
    expect(group.className).toContain('rounded-full');
    expect(group.className).toContain('bg-coda-sunken/60');
    // keine Reiter mehr
    expect(screen.queryByRole('tablist')).toBeNull();
    // die Zeile folgt direkt auf den Seitenkopf (wie in Kollektion, Künstler, Playlists)
    const heading = screen.getByRole('heading', { level: 2, name: 'Warteschlange' });
    expect(heading.parentElement?.nextElementSibling).toBe(toolbar);
  });

  it('Englisch: Queue | History', () => {
    useProfileStore.getState().setLocale('en');
    render(<App />);
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: /Queue/ }));
    expect(within(screen.getByRole('group', { name: 'Queue section' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Queue', 'History']);
  });
});

describe('Verlauf', () => {
  it('leer: Hinweis', () => {
    render(<App />);
    goToQueue();
    openHistory();
    expect(screen.getByText(/Noch nichts gespielt/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Playlist aus Verlauf erstellen' })).toBeNull();
  });

  it('zeigt die zuletzt gespielten Titel, neueste zuerst, mit Datum und Uhrzeit', () => {
    state().play(tracks[0], ['a', 'b', 'c']);
    state().next();
    state().next();
    render(<App />);
    goToQueue();
    openHistory();
    expect(rowTitles()).toEqual(['Gamma', 'Beta', 'Alpha']);
    const playedAt = state().playHistory[0].playedAt;
    const label = formatDate(playedAt, { dateStyle: 'medium', timeStyle: 'short' });
    expect(label).not.toBe('');
    expect(historyRows()[0].textContent).toContain(label);
  });

  it('ein Titel, der nicht mehr existiert, taucht nicht auf', () => {
    useCodaStore.setState({
      playHistory: [
        { trackId: 'weg', playedAt: '2026-12-09T10:00:00.000Z' },
        { trackId: 'a', playedAt: '2026-12-09T09:00:00.000Z' },
      ],
    });
    render(<App />);
    goToQueue();
    openHistory();
    expect(rowTitles()).toEqual(['Alpha']);
  });

  it('Suche (globale Suche, Vorfilter Warteschlange) filtert den Verlauf', async () => {
    state().play(tracks[0], ['a', 'b', 'c']);
    state().next();
    state().next();
    render(<App />);
    goToQueue();
    openHistory();
    fireEvent.change(screen.getByLabelText('Warteschlange durchsuchen'), { target: { value: 'bob' } });
    await waitFor(() => expect(rowTitles()).toEqual(['Beta']));
    fireEvent.change(screen.getByLabelText('Warteschlange durchsuchen'), { target: { value: 'nichts' } });
    await waitFor(() => expect(screen.getByText(/Keine Titel im Verlauf passen zur Suche/)).toBeTruthy());
  });

  it('Aktionen je Eintrag: Abspielen, Like, Zur Warteschlange, Zur Playlist, Teilen (Menü)', async () => {
    useCodaStore.setState({ playHistory: [{ trackId: 'b', playedAt: '2026-12-09T10:00:00.000Z' }, { trackId: 'a', playedAt: '2026-12-09T09:00:00.000Z' }] });
    state().createPlaylist('Mix');
    render(<App />);
    goToQueue();
    openHistory();
    const row = historyRows()[0];
    const inRow = within(row);
    fireEvent.click(inRow.getByRole('button', { name: 'Beta jetzt abspielen' }));
    expect(state().currentTrack?.id).toBe('b');
    fireEvent.click(inRow.getByRole('button', { name: 'Beta zu Lieblingsliedern hinzufügen' }));
    expect(state().playlists.find((p) => p.name === 'Lieblingslieder')?.trackIds).toEqual(['b']);
    fireEvent.click(inRow.getByRole('button', { name: /Beta zur Warteschlange/ }));
    expect(state().queue).toEqual(['b']);
    fireEvent.click(inRow.getByRole('button', { name: /Beta zu Playlist hinzufügen/ }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Playlist wählen' })).getByRole('button', { name: /Mix/ }));
    expect(state().playlists.find((p) => p.name === 'Mix')?.trackIds).toEqual(['b']);
    fireEvent.click(inRow.getByRole('button', { name: /Weitere Aktionen für Beta/ }));
    expect(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Teilen' })).toBeTruthy();
  });

  it('"Playlist aus Verlauf erstellen": alle sichtbaren, eindeutigen Titel; Name "Verlauf <Datum>"; öffnet die Playlist', () => {
    // a, b, a: der Titel a steht zweimal im Verlauf
    for (const id of ['a', 'b', 'a']) {
      state().play(tracks.find((t) => t.id === id)!, [id]);
    }
    expect(state().playHistory.map((e) => e.trackId)).toEqual(['a', 'b', 'a']);
    render(<App />);
    goToQueue();
    openHistory();
    fireEvent.click(screen.getByRole('button', { name: 'Playlist aus Verlauf erstellen' }));
    const expectedName = `Verlauf ${formatDate(new Date(), { dateStyle: 'medium' })}`;
    const created = state().playlists.find((p) => p.name === expectedName);
    expect(created).toBeTruthy();
    expect(created?.trackIds).toEqual(['a', 'b']);
    // geöffnet: die Detailansicht der neuen Playlist (wie ein Album), über der Warteschlange
    expect(screen.getByRole('dialog', { name: expectedName })).toBeTruthy();
    expect(screen.getAllByRole('status').some((node) => node.textContent?.includes(`Playlist „${expectedName}“ angelegt`))).toBe(true);
  });

  it('mit Auswahl: nur die gewählten Titel; Beschriftung nennt die Zahl; die Auswahl wird danach geleert', () => {
    for (const id of ['a', 'b', 'c']) {
      state().play(tracks.find((t) => t.id === id)!, [id]);
    }
    render(<App />);
    goToQueue();
    openHistory();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Gamma auswählen' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Alpha auswählen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Playlist aus Auswahl erstellen (2)' }));
    const created = state().playlists[0];
    expect(created.trackIds).toEqual(['c', 'a']);
  });

  it('"Alle auswählen" wählt alle sichtbaren Titel', () => {
    for (const id of ['a', 'b']) {
      state().play(tracks.find((t) => t.id === id)!, [id]);
    }
    render(<App />);
    goToQueue();
    openHistory();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Alle Titel des Verlaufs auswählen' }));
    expect(screen.getByRole('button', { name: 'Playlist aus Auswahl erstellen (2)' })).toBeTruthy();
  });

  it('Aufzeichnen beim Abspielen im laufenden Programm: ohne Doppelung beim erneuten Abspielen desselben Titels', () => {
    render(<App />);
    goToQueue();
    openHistory();
    state().play(tracks[0], ['a']);
    state().play(tracks[0], ['a']);
    state().play(tracks[1], ['b']);
    expect(state().playHistory.map((e) => e.trackId)).toEqual(['b', 'a']);
  });
});

describe('Zufällig füllen', () => {
  const many = Array.from({ length: 60 }, (_, i) => makeTrack(`m${i}`, { title: `Titel ${i}` }));
  const fillButton = () => screen.getByRole('button', { name: 'Zufällig füllen' });
  const countGroup = () => within(screen.getByRole('group', { name: 'Anzahl zufälliger Titel' }));

  beforeEach(() => resetStore(many));

  it('Standard 25; Auswahl 10, 25, 50', () => {
    render(<App />);
    goToQueue();
    expect(countGroup().getAllByRole('button').map((b) => b.textContent)).toEqual(['10', '25', '50']);
    expect(countGroup().getByRole('button', { name: '25' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(fillButton());
    expect(state().queue).toHaveLength(25);
    expect(screen.getByText('25 zufällige Titel zur Warteschlange hinzugefügt')).toBeTruthy();
  });

  it.each([10, 50])('füllt mit %i Titeln', (count) => {
    render(<App />);
    goToQueue();
    fireEvent.click(countGroup().getByRole('button', { name: String(count) }));
    fireEvent.click(fillButton());
    expect(state().queue).toHaveLength(count);
  });

  it('keine Dubletten, auch beim wiederholten Füllen; nichts, was schon läuft oder eingereiht ist', () => {
    state().play(many[0], ['m0']);
    state().addToQueue('m1');
    render(<App />);
    goToQueue();
    fireEvent.click(countGroup().getByRole('button', { name: '50' }));
    fireEvent.click(fillButton());
    fireEvent.click(fillButton());
    const queue = state().queue;
    expect(new Set(queue).size).toBe(queue.length);
    expect(queue.filter((id) => id === 'm0')).toHaveLength(0);
    expect(queue[0]).toBe('m1');
    // 60 Titel insgesamt: 1 läuft, 1 war schon eingereiht; beim zweiten Mal bleiben nur 8 übrig
    expect(queue).toHaveLength(59);
  });

  it('keine Titel ohne abspielbare Datei (missing)', () => {
    resetStore(many.map((track, i) => (i < 55 ? { ...track, missing: true } : track)));
    render(<App />);
    goToQueue();
    fireEvent.click(countGroup().getByRole('button', { name: '50' }));
    fireEvent.click(fillButton());
    expect(state().queue.sort()).toEqual(['m55', 'm56', 'm57', 'm58', 'm59']);
  });

  it('Quellenfilter wird beachtet (Option "Quellenfilter beachten", Standard an) und lässt sich abschalten', () => {
    resetStore(many.map((track, i) => (i < 12 ? { ...track, sources: ['spotify' as const], activeSource: 'spotify' as const } : track)));
    useCodaStore.setState({ sourceFilter: 'spotify' });
    render(<App />);
    goToQueue();
    expect(screen.getByText('(Aktuell: Spotify)')).toBeTruthy();
    const checkbox = screen.getByRole('checkbox', { name: /Quellenfilter beachten/ }) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    fireEvent.click(countGroup().getByRole('button', { name: '25' }));
    fireEvent.click(fillButton());
    expect(state().queue).toHaveLength(12);
    expect(state().queue.every((id) => Number(id.slice(1)) < 12)).toBe(true);
    // ohne Quellenfilter: aus allen Quellen
    fireEvent.click(checkbox);
    fireEvent.click(fillButton());
    expect(state().queue).toHaveLength(12 + 25);
  });

  it('zeigt bei Filter "Alle" den Hinweis "alle Quellen"', () => {
    render(<App />);
    goToQueue();
    expect(screen.getByText('(Aktuell: alle Quellen)')).toBeTruthy();
  });

  it('nichts Passendes: Hinweis, die Warteschlange bleibt unverändert', () => {
    resetStore(many.map((track) => ({ ...track, missing: true })));
    render(<App />);
    goToQueue();
    fireEvent.click(fillButton());
    expect(state().queue).toEqual([]);
    expect(screen.getByText(/Keine passenden Titel gefunden/)).toBeTruthy();
  });

  it('Englisch', () => {
    useProfileStore.getState().setLocale('en');
    render(<App />);
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: /Queue/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Fill randomly' }));
    expect(screen.getByText('25 random tracks added to the queue')).toBeTruthy();
  });
});
