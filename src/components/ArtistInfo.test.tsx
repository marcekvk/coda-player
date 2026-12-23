import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArtistEnrichment } from '../enrich/artistEnrichment';
import { PROFILE_STORAGE_KEY } from '../profile/profile';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { MAX_CUSTOM_TEXT_LENGTH } from '../utils/artistInfo';
import { ArtistInfoSettings } from './ArtistInfoSettings';
import { ArtistPage } from './ArtistPage';

const enrichArtist = vi.hoisted(() => vi.fn());
vi.mock('../enrich/artistEnrichment', () => ({ enrichArtist }));

const WIKI_TEXT = 'Die Black Eyed Peas sind eine US-amerikanische Band.';

const rich = (overrides: object = {}): ArtistEnrichment => ({
  status: 'found',
  fromCache: false,
  info: {
    mbid: 'm1',
    name: 'Black Eyed Peas',
    disambiguation: 'US hip hop group',
    wikidataId: 'Q11036',
    descriptions: { de: 'US-amerikanische Band', en: 'American group' },
    summary: { lang: 'de', title: 'Black Eyed Peas', extract: WIKI_TEXT, pageUrl: 'https://de.wikipedia.org/wiki/Black_Eyed_Peas' },
    ...overrides,
  },
});

const state = () => useCodaStore.getState();
const lastSource = () => enrichArtist.mock.calls[enrichArtist.mock.calls.length - 1]?.[2]?.textSource;
/** Der Bereich ist standardmäßig zugeklappt (Profil kompakt): für Tests der Einstellungen zuerst ausklappen. */
const renderSettings = () => {
  render(<ArtistInfoSettings />);
  fireEvent.click(screen.getByRole('button', { expanded: false }));
};
const renderPage = () => render(<ArtistPage artistKey="black eyed peas" onBack={() => undefined} />);
const openEditor = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Info bearbeiten' }));
  return screen.getByRole('form', { name: 'Info bearbeiten' });
};

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore([makeTrack('p1', { artist: 'Black Eyed Peas', album: 'Elephunk' })]);
  enrichArtist.mockReset();
  enrichArtist.mockResolvedValue(rich());
});

describe('Profil: Standardquelle für Künstlerinfos', () => {
  it('ist standardmäßig zugeklappt: Titel und Kurzstatus sichtbar, Optionen verborgen; der Knopf klappt auf und zu', () => {
    render(<ArtistInfoSettings />);
    const button = screen.getByRole('button', { name: 'Künstlerinfos' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('profile-enrich-summary').textContent).toBe('Standardquelle: Wikipedia');
    // zugeklappt: Schalter und Quellenwahl nicht sichtbar/erreichbar
    expect(screen.queryByRole('checkbox', { name: 'Künstlerinfos anzeigen' })).toBeNull();
    expect(screen.queryByRole('radio', { name: /^Wikipedia/ })).toBeNull();
    expect(document.getElementById(button.getAttribute('aria-controls') ?? '')?.hidden).toBe(true);
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/solange eine Künstlerseite offen ist/)).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Künstlerinfos anzeigen' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /^Wikipedia/ })).toBeTruthy();
    fireEvent.click(button);
    expect(screen.queryByRole('radio', { name: /^Wikipedia/ })).toBeNull();
  });

  it('die Zusammenfassung nennt die gewählte Standardquelle bzw. „Ausgeschaltet“', () => {
    act(() => useProfileStore.getState().setArtistInfoSource('musicbrainz'));
    render(<ArtistInfoSettings />);
    expect(screen.getByTestId('profile-enrich-summary').textContent).toBe('Standardquelle: MusicBrainz-Notiz');
    fireEvent.click(screen.getByRole('button', { name: 'Künstlerinfos' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Künstlerinfos anzeigen' }));
    expect(screen.getByTestId('profile-enrich-summary').textContent).toBe('Ausgeschaltet');
  });

  it('zeigt die vier Optionen mit Lizenz und angefragten Diensten; Wikipedia ist vorgewählt, Spotify keine Textquelle', () => {
    renderSettings();
    const group = screen.getByRole('group', { name: 'Standardquelle für Künstlerinfos' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(['wikipedia', 'wikidata', 'musicbrainz', 'none']);
    expect((radios[0] as HTMLInputElement).checked).toBe(true);
    expect(within(group).queryByRole('radio', { name: /Spotify/ })).toBeNull();
    expect(screen.getByText('Lizenz: CC BY-SA 4.0. Die Künstlerseite verlinkt den Artikel.')).toBeTruthy();
    expect(screen.getByText('Lizenz: CC0.')).toBeTruthy();
    expect(screen.getByText('Lizenz der Daten: CC0.')).toBeTruthy();
    expect(screen.getByText('Angefragt wird: MusicBrainz, Wikidata, Wikipedia.')).toBeTruthy();
    expect(screen.getByText('Angefragt wird: MusicBrainz, Wikidata.')).toBeTruthy();
    expect(screen.getByText('Angefragt wird: MusicBrainz.')).toBeTruthy();
    expect(screen.getByText('Angefragt wird: nichts.')).toBeTruthy();
  });

  it('der Spotify-Hinweis steht im Bereich', () => {
    renderSettings();
    expect(
      screen.getByText('Spotify liefert keine Künstlerbiografie; Bild und Genres kommen bei verbundenem Spotify automatisch.'),
    ).toBeTruthy();
  });

  it('die Wahl wird übernommen und im Profil gespeichert; Wikipedia (Standard) wird nicht gespeichert', () => {
    renderSettings();
    fireEvent.click(screen.getByRole('radio', { name: /^Wikidata-Kurzbeschreibung/ }));
    expect(useProfileStore.getState().artistInfoSource).toBe('wikidata');
    expect(JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? '{}')).toMatchObject({ artistInfoSource: 'wikidata' });
    fireEvent.click(screen.getByRole('radio', { name: /^Wikipedia/ }));
    expect(JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? '{}')).not.toHaveProperty('artistInfoSource');
  });

  it('englische Texte', () => {
    act(() => useProfileStore.getState().setLocale('en'));
    renderSettings();
    expect(screen.getByRole('group', { name: 'Default source for artist info' })).toBeTruthy();
    expect(screen.getByText('Licence: CC BY-SA 4.0. The artist page links to the article.')).toBeTruthy();
    expect(
      screen.getByText('Spotify provides no artist biography; image and genres come automatically while Spotify is connected.'),
    ).toBeTruthy();
  });
});

describe('Künstlerseite: Quelle des Textes', () => {
  it('Standard Wikipedia: Text, Quelle, Lizenz und Link zum Artikel', async () => {
    renderPage();
    expect(await screen.findByText(WIKI_TEXT)).toBeTruthy();
    expect(screen.getByText('Quelle: Wikipedia')).toBeTruthy();
    expect(screen.getByText('Text: Wikipedia (Deutsch), Lizenz CC BY-SA 4.0')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Auf Wikipedia lesen' }).getAttribute('href')).toBe(
      'https://de.wikipedia.org/wiki/Black_Eyed_Peas',
    );
    expect(lastSource()).toBe('wikipedia');
  });

  it('Standardquelle im Profil umstellen: Seite fragt die neue Quelle ab und zeigt deren Text mit Lizenz (CC0)', async () => {
    act(() => useProfileStore.getState().setArtistInfoSource('wikidata'));
    renderPage();
    expect(await screen.findByText('US-amerikanische Band')).toBeTruthy();
    expect(lastSource()).toBe('wikidata');
    expect(screen.getByText('Quelle: Wikidata')).toBeTruthy();
    expect(screen.getByText('Kurzbeschreibung: Wikidata (Deutsch), Lizenz CC0')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Auf Wikidata ansehen' }).getAttribute('href')).toBe('https://www.wikidata.org/wiki/Q11036');
  });

  it('MusicBrainz-Notiz mit Lizenz und Link', async () => {
    act(() => useProfileStore.getState().setArtistInfoSource('musicbrainz'));
    renderPage();
    expect(await screen.findByText('US hip hop group')).toBeTruthy();
    expect(screen.getByText('Notiz: MusicBrainz, Daten unter CC0')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Auf MusicBrainz ansehen' }).getAttribute('href')).toBe('https://musicbrainz.org/artist/m1');
  });

  it('Quelle nur für diesen Künstler ändern und speichern; sie gilt nach dem Neuöffnen weiter', async () => {
    const { unmount } = renderPage();
    await screen.findByText(WIKI_TEXT);
    const form = await openEditor();
    expect(within(form).getByRole('radio', { name: 'Standard (Wikipedia)' })).toBeTruthy();
    fireEvent.click(within(form).getByRole('radio', { name: 'MusicBrainz' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }));

    expect(state().artistInfo['black eyed peas']).toMatchObject({ source: 'musicbrainz' });
    expect(await screen.findByText('US hip hop group')).toBeTruthy();
    expect(screen.queryByText(WIKI_TEXT)).toBeNull();
    expect(lastSource()).toBe('musicbrainz');
    // andere Künstler und das Profil bleiben unberührt
    expect(useProfileStore.getState().artistInfoSource).toBe('wikipedia');

    unmount();
    renderPage();
    expect(await screen.findByText('US hip hop group')).toBeTruthy();
  });

  it('Abbrechen verwirft die Änderung', async () => {
    renderPage();
    await screen.findByText(WIKI_TEXT);
    const form = await openEditor();
    fireEvent.click(within(form).getByRole('radio', { name: 'Wikidata' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Abbrechen' }));
    expect(state().artistInfo).toEqual({});
    expect(screen.getByText(WIKI_TEXT)).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Info bearbeiten' })).toBeNull();
  });
});

describe('Künstlerseite: eigener Text', () => {
  it('Text eingeben, Zähler zählt mit, Speichern zeigt ihn mit Label "Eigener Text" und fragt nichts ab', async () => {
    renderPage();
    await screen.findByText(WIKI_TEXT);
    const callsBefore = enrichArtist.mock.calls.length;
    const form = await openEditor();
    fireEvent.click(within(form).getByRole('radio', { name: 'Eigener Text' }));
    const area = within(form).getByRole('textbox', { name: 'Eigener Text' }) as HTMLTextAreaElement;
    expect(within(form).getByRole('button', { name: 'Speichern' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByTestId('artist-custom-counter').textContent).toBe('0 / 2.000 Zeichen');
    fireEvent.change(area, { target: { value: 'Meine Notiz\nzweite Zeile' } });
    expect(screen.getByTestId('artist-custom-counter').textContent).toBe('24 / 2.000 Zeichen');
    fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }));

    expect(state().artistInfo['black eyed peas']).toMatchObject({ source: 'custom', customText: 'Meine Notiz\nzweite Zeile' });
    const shown = await screen.findByText(/Meine Notiz/);
    expect(shown.textContent).toBe('Meine Notiz\nzweite Zeile');
    expect(screen.getByText('Quelle: Eigener Text')).toBeTruthy();
    expect(screen.queryByText(WIKI_TEXT)).toBeNull();
    expect(screen.queryByText(/Lizenz/)).toBeNull();
    // Kein Netz für den Text: Spotify ist nicht verbunden, also gar keine Anfrage mehr.
    expect(enrichArtist.mock.calls.length).toBe(callsBefore);
  });

  it('die Länge ist auf 2000 Zeichen begrenzt', async () => {
    renderPage();
    const form = await openEditor();
    fireEvent.click(within(form).getByRole('radio', { name: 'Eigener Text' }));
    const area = within(form).getByRole('textbox', { name: 'Eigener Text' }) as HTMLTextAreaElement;
    expect(area.maxLength).toBe(MAX_CUSTOM_TEXT_LENGTH);
    fireEvent.change(area, { target: { value: 'x'.repeat(MAX_CUSTOM_TEXT_LENGTH + 100) } });
    expect(area.value).toHaveLength(MAX_CUSTOM_TEXT_LENGTH);
    expect(screen.getByTestId('artist-custom-counter').textContent).toBe('2.000 / 2.000 Zeichen');
    fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }));
    expect(state().artistInfo['black eyed peas'].customText).toHaveLength(MAX_CUSTOM_TEXT_LENGTH);
  });

  it('nur Leerzeichen lassen sich nicht speichern', async () => {
    renderPage();
    const form = await openEditor();
    fireEvent.click(within(form).getByRole('radio', { name: 'Eigener Text' }));
    fireEvent.change(within(form).getByRole('textbox', { name: 'Eigener Text' }), { target: { value: '   ' } });
    expect(within(form).getByRole('button', { name: 'Speichern' }).hasAttribute('disabled')).toBe(true);
  });

  it('der Editor startet mit dem gespeicherten Text; ein Quellenwechsel hebt ihn auf, ohne ihn zu löschen', async () => {
    state().setArtistInfo('black eyed peas', { source: 'custom', customText: 'Gespeichert' });
    renderPage();
    expect(await screen.findByText('Gespeichert')).toBeTruthy();
    let form = await openEditor();
    expect((within(form).getByRole('textbox', { name: 'Eigener Text' }) as HTMLTextAreaElement).value).toBe('Gespeichert');
    fireEvent.click(within(form).getByRole('radio', { name: 'Wikidata' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('US-amerikanische Band')).toBeTruthy();
    expect(state().artistInfo['black eyed peas']).toMatchObject({ source: 'wikidata', customText: 'Gespeichert' });
    form = await openEditor();
    fireEvent.click(within(form).getByRole('radio', { name: 'Eigener Text' }));
    expect((within(form).getByRole('textbox', { name: 'Eigener Text' }) as HTMLTextAreaElement).value).toBe('Gespeichert');
  });

  it('offline: der eigene Text bleibt sichtbar', async () => {
    enrichArtist.mockResolvedValue({ status: 'error', reason: 'offline' });
    state().setArtistInfo('black eyed peas', { source: 'custom', customText: 'Gespeichert' });
    renderPage();
    expect(await screen.findByText('Gespeichert')).toBeTruthy();
    expect(screen.queryByText('Infos nicht verfügbar')).toBeNull();
  });
});

describe('Künstlerseite: Standard wiederherstellen', () => {
  it('setzt Quelle und Text des Künstlers zurück; es gilt wieder die Standardquelle', async () => {
    state().setArtistInfo('black eyed peas', { source: 'custom', customText: 'Gespeichert' });
    state().setArtistInfo('adele', { source: 'wikidata' });
    renderPage();
    await screen.findByText('Gespeichert');
    const form = await openEditor();
    fireEvent.click(within(form).getByRole('button', { name: 'Standard wiederherstellen' }));
    expect(state().artistInfo['black eyed peas']).toBeUndefined();
    expect(state().artistInfo.adele).toBeDefined(); // andere Künstler bleiben
    expect(await screen.findByText(WIKI_TEXT)).toBeTruthy();
    expect(lastSource()).toBe('wikipedia');
  });

  it('ist ohne Überschreibung nicht wählbar', async () => {
    renderPage();
    const form = await openEditor();
    expect(within(form).getByRole('button', { name: 'Standard wiederherstellen' }).hasAttribute('disabled')).toBe(true);
  });
});

describe('Künstlerseite: nicht verfügbar, Ersatzquelle, keine Quelle, Fehler', () => {
  it('ohne Text: "Keine Info verfügbar" und der Knopf "Info bearbeiten"; bei Standard "keine" wird nichts abgefragt', async () => {
    act(() => useProfileStore.getState().setArtistInfoSource('none'));
    renderPage();
    expect(await screen.findByText('Keine Info verfügbar')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Info bearbeiten' })).toBeTruthy();
    expect(enrichArtist).not.toHaveBeenCalled();
    const form = await openEditor();
    expect(within(form).getByRole('radio', { name: 'Standard (keine automatische Quelle)' })).toBeTruthy();
  });

  it('gewählte Quelle ohne Ergebnis: sichtbarer Hinweis, KEIN stiller Wechsel auf Wikipedia', async () => {
    enrichArtist.mockResolvedValue(rich({ descriptions: undefined }));
    state().setArtistInfo('black eyed peas', { source: 'wikidata' });
    renderPage();
    expect(await screen.findByText('Quelle: Wikidata. Dort ist zu diesem Künstler nichts verfügbar.')).toBeTruthy();
    expect(screen.getByText('Keine Info verfügbar')).toBeTruthy();
    expect(screen.queryByText(WIKI_TEXT)).toBeNull();
  });

  it('Standardquelle Wikipedia ohne Artikel, ohne eigene Wahl: Ersatzquelle mit Hinweis', async () => {
    enrichArtist.mockResolvedValue(rich({ summary: undefined }));
    renderPage();
    expect(await screen.findByText('US-amerikanische Band')).toBeTruthy();
    expect(screen.getByText('Die Standardquelle Wikipedia hat keine Info. Ersatzquelle: Wikidata.')).toBeTruthy();
    expect(screen.getByText('Kurzbeschreibung: Wikidata (Deutsch), Lizenz CC0')).toBeTruthy();
  });

  it('Netzfehler: Hinweis und erneut versuchen', async () => {
    enrichArtist.mockResolvedValueOnce({ status: 'error', reason: 'offline' });
    renderPage();
    expect(await screen.findByText('Infos nicht verfügbar')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText(WIKI_TEXT)).toBeTruthy();
  });

  it('beim Quellenwechsel erscheint nie kurz das Ergebnis der alten Quelle', async () => {
    let release: (value: ArtistEnrichment) => void = () => undefined;
    renderPage();
    await screen.findByText(WIKI_TEXT);
    enrichArtist.mockReturnValueOnce(new Promise<ArtistEnrichment>((resolve) => (release = resolve)));
    const form = await openEditor();
    fireEvent.click(within(form).getByRole('radio', { name: 'Wikidata' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Infos werden geladen …')).toBeTruthy();
    expect(screen.queryByText(WIKI_TEXT)).toBeNull();
    await act(async () => release(rich()));
    await waitFor(() => expect(screen.getByText('US-amerikanische Band')).toBeTruthy());
  });
});
