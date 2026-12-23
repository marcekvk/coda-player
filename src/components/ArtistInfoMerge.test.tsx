import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArtistEnrichment } from '../enrich/artistEnrichment';
import { PROFILE_STORAGE_KEY } from '../profile/profile';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { ArtistInfoSettings } from './ArtistInfoSettings';
import { ArtistPage } from './ArtistPage';

// Zusammenführung der Künstlerinfo-Linien: Quellenwahl (lokal) + Hauptschalter, Spotify und eigenes Bild (Basis).
const enrichArtist = vi.hoisted(() => vi.fn());
vi.mock('../enrich/artistEnrichment', () => ({ enrichArtist }));

const WIKI_TEXT = 'Die Black Eyed Peas sind eine US-amerikanische Band.';
const found: ArtistEnrichment = {
  status: 'found',
  fromCache: false,
  info: {
    name: 'Black Eyed Peas',
    summary: { lang: 'de', title: 'Black Eyed Peas', extract: WIKI_TEXT, pageUrl: 'https://de.wikipedia.org/wiki/Black_Eyed_Peas' },
  },
};

const state = () => useCodaStore.getState();
const renderSettings = () => {
  render(<ArtistInfoSettings />);
  fireEvent.click(screen.getByRole('button', { expanded: false })); // standardmäßig zugeklappt
};
const renderPage = () => render(<ArtistPage artistKey="black eyed peas" onBack={() => undefined} />);
const storedProfile = () => JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) ?? '{}') as Record<string, unknown>;
const openEditor = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Info bearbeiten' }));
  return screen.getByRole('form', { name: 'Info bearbeiten' });
};

beforeEach(() => {
  useSpotifyStore.setState({ connected: false });
  resetStore([makeTrack('p1', { artist: 'Black Eyed Peas', album: 'Elephunk' })]);
  enrichArtist.mockReset();
  enrichArtist.mockResolvedValue(found);
});

describe('Profil: Hauptschalter, Standardquelle und Spotify nebeneinander', () => {
  it('der Hauptschalter sperrt Quellenwahl und Spotify und wird nur bei "aus" gespeichert', () => {
    renderSettings();
    const toggle = screen.getByRole('checkbox', { name: 'Künstlerinfos anzeigen' }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    expect(screen.getByRole('radio', { name: /^Wikipedia/ }).closest('fieldset')?.disabled).toBe(false);
    fireEvent.click(toggle);
    expect(useProfileStore.getState().artistInfo).toBe(false);
    expect(storedProfile()).toMatchObject({ artistInfo: false });
    expect(screen.getByRole('radio', { name: /^Wikipedia/ }).closest('fieldset')?.disabled).toBe(true);
    fireEvent.click(toggle);
    expect(storedProfile()).not.toHaveProperty('artistInfo');
  });

  it('Spotify ist eine eigene Wahl für Bild und Genres, keine Textquelle; sie wird nur bei "aus" gespeichert', () => {
    renderSettings();
    const spotify = screen.getByRole('checkbox', { name: /^Spotify/ }) as HTMLInputElement;
    expect(spotify.checked).toBe(true);
    expect(screen.getByText('Bild und Genres; nur mit verbundenem Spotify')).toBeTruthy();
    fireEvent.click(spotify);
    expect(useProfileStore.getState().artistInfoSpotify).toBe(false);
    expect(storedProfile()).toMatchObject({ artistInfoSpotify: false });
    // Die Textquelle bleibt davon unberührt.
    expect(useProfileStore.getState().artistInfoSource).toBe('wikipedia');
  });
});

describe('Künstlerseite: Künstlerinfos ausgeschaltet (Hauptschalter)', () => {
  it('fragt nichts ab und zeigt den Hinweis; ein eigener Text bleibt sichtbar', async () => {
    useProfileStore.setState({ artistInfo: false });
    renderPage();
    expect(await screen.findByText('Künstlerinfos sind in den Einstellungen ausgeschaltet.')).toBeTruthy();
    expect(screen.queryByText(WIKI_TEXT)).toBeNull();
    expect(enrichArtist).not.toHaveBeenCalled();

    state().setArtistInfo('black eyed peas', { source: 'custom', customText: 'Mein Text' });
    await waitFor(() => expect(screen.getByText('Mein Text')).toBeTruthy());
    expect(screen.queryByText('Künstlerinfos sind in den Einstellungen ausgeschaltet.')).toBeNull();
  });

  it('Spotify abgeschaltet: die Anfrage trägt allow.spotify = false', async () => {
    useProfileStore.setState({ artistInfoSpotify: false });
    renderPage();
    await screen.findByText(WIKI_TEXT);
    expect(enrichArtist.mock.calls[0]?.[2]).toMatchObject({ allow: { spotify: false } });
  });
});

describe('Künstlerseite: eigenes Bild (Basis) im gemeinsamen Editor', () => {
  it('die Bild-Adresse wird gespeichert und ersetzt das abgerufene Bild; Standard wiederherstellen entfernt sie', async () => {
    const { container } = renderPage();
    await screen.findByText(WIKI_TEXT);
    const form = await openEditor();
    fireEvent.change(within(form).getByLabelText(/Bild-Adresse/), { target: { value: 'https://example.test/b.jpg' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }));
    expect(state().artistEdits['black eyed peas']).toEqual({ imageUrl: 'https://example.test/b.jpg' });
    expect(container.querySelector('img[src="https://example.test/b.jpg"]')).not.toBeNull();
    // Das Bild allein ist keine Textwahl: der Text kommt weiter aus der Quelle.
    expect(state().artistInfo['black eyed peas']).toBeUndefined();
    expect(screen.getByText(WIKI_TEXT)).toBeTruthy();

    const again = await openEditor();
    fireEvent.click(within(again).getByRole('button', { name: 'Standard wiederherstellen' }));
    expect(state().artistEdits['black eyed peas']).toBeUndefined();
    expect(container.querySelector('img[src="https://example.test/b.jpg"]')).toBeNull();
  });

  it('eine Adresse ohne https:// wird abgelehnt und nichts gespeichert', async () => {
    renderPage();
    await screen.findByText(WIKI_TEXT);
    const form = await openEditor();
    fireEvent.change(within(form).getByLabelText(/Bild-Adresse/), { target: { value: 'ftp://example.test/b.jpg' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }));
    expect(within(form).getByRole('alert').textContent).toBe('Die Bild-Adresse muss mit https:// beginnen.');
    expect(state().artistEdits).toEqual({});
  });

  it('ein Stand der Basis (artistEdits.bio) wird beim Laden zum eigenen Text und hier angezeigt', async () => {
    // So kommt der Text in den Store: Laden bzw. Import gehen durch `reconcilePersisted`.
    const { reconcilePersisted } = await import('../store/useCodaStore');
    useCodaStore.setState(reconcilePersisted({ artistEdits: { 'black eyed peas': { bio: 'Alter Basis-Text' } } }));
    renderPage();
    expect(await screen.findByText('Alter Basis-Text')).toBeTruthy();
    expect(screen.getByText('Quelle: Eigener Text')).toBeTruthy();
  });
});
