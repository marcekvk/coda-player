import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from './../App';
import { useCodaStore } from '../store/useCodaStore';
import { fakeDataTransfer } from '../test/dataTransfer';
import { makeTrack, resetStore } from '../test/fixtures';
import type { CodaTrack } from '../types/music';
import { albumKey } from '../utils/albums';

const state = () => useCodaStore.getState();

const song = (id: string, overrides: Partial<CodaTrack> = {}) =>
  makeTrack(id, { artist: 'Lena Marrow', album: 'Nachtfahrt', trackNumber: 1, year: 2021, ...overrides });

const tracks = [
  song('n1', { title: 'Lied 1', addedAt: '2026-05-01T00:00:00.000Z', coverUrl: 'https://example.test/n.jpg' }),
  song('n2', { title: 'Lied 2', trackNumber: 2, addedAt: '2026-05-02T00:00:00.000Z' }),
  song('o1', { title: 'Altes Lied', artist: 'Tom', album: 'Früher', addedAt: '2025-01-01T00:00:00.000Z' }),
  song('s1', { title: 'Einzeltitel', artist: 'Ann', album: '', addedAt: '2026-06-01T00:00:00.000Z' }),
];

/** Kollektion im Titel-Modus (Standard ist Alben). */
const showTrackRows = () => {
  fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Kollektion' }));
  fireEvent.click(within(screen.getByRole('group', { name: 'Ansicht der Kollektion' })).getByRole('button', { name: 'Titel' }));
};

const goDiscover = () =>
  fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Home' }));

beforeEach(() => {
  resetStore(tracks);
  document.body.innerHTML = '';
});

describe('Home', () => {
  it('zeigt das Regal leer mit Ablage-Knopf, darunter Album-Vorschläge als Reihe', () => {
    render(<App />);
    goDiscover();
    expect(screen.getByRole('heading', { level: 3, name: 'Im Regal' })).toBeTruthy();
    expect(screen.getByText('Noch leer. Lege Alben ab, die dir gerade wichtig sind.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Album ablegen' })).toBeTruthy();
    const row = screen.getByRole('list', { name: 'Alben' });
    expect(within(row).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(
      expect.arrayContaining(['Album Früher von Tom öffnen', 'Album Nachtfahrt von Lena Marrow öffnen']),
    );
  });

  it('legt ein Album über den Dialog ins Regal, und "Aus dem Regal entfernen" nimmt es wieder heraus', () => {
    render(<App />);
    goDiscover();
    fireEvent.click(screen.getByRole('button', { name: 'Album ablegen' }));
    const dialog = screen.getByRole('dialog', { name: 'Im Regal ablegen' });
    const toggle = within(dialog).getByRole('button', { name: 'Früher im Regal' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(state().shelfAlbumKeys).toEqual([albumKey(tracks[2])]);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Im Regal ablegen' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Früher aus dem Regal entfernen' }));
    expect(state().shelfAlbumKeys).toEqual([]);
  });

  it('ein Album im Regal erscheint als Karte; ein Album ohne Titel wird nicht gezeigt', () => {
    resetStore(tracks);
    useCodaStore.setState({ shelfAlbumKeys: [albumKey(tracks[2]), 'gone\u0000nichts'] });
    render(<App />);
    goDiscover();
    const shelf = within(screen.getByRole('list', { name: 'Im Regal' }));
    expect(shelf.getByRole('button', { name: 'Album Früher von Tom öffnen' })).toBeTruthy();
    expect(screen.queryByText('Nichts')).toBeNull();
  });

  it('zeigt Playlist-Kacheln mit Cover-Mosaik, einzelnem Cover oder Platzhalter', () => {
    const covers = ['a', 'b', 'c', 'd'].map((id) => song(`c-${id}`, { coverUrl: `https://example.test/${id}.jpg` }));
    resetStore([...tracks, ...covers]);
    const mosaic = state().createPlaylist('Mosaik');
    state().addTracksToPlaylist(mosaic, covers.map((c) => c.id));
    const single = state().createPlaylist('Einzeln');
    state().addTracksToPlaylist(single, ['n1']);
    state().createPlaylist('Leer');
    render(<App />);
    goDiscover();

    const kind = (name: string) =>
      screen.getByRole('button', { name: new RegExp(name) }).querySelector('[data-cover]')?.getAttribute('data-cover');
    expect(kind('Mosaik')).toBe('mosaic');
    expect(kind('Einzeln')).toBe('single');
    expect(kind('Leer')).toBe('none');
    expect(screen.getByRole('button', { name: /Mosaik/ }).querySelectorAll('img')).toHaveLength(4);
    expect(screen.getByRole('button', { name: /Leer/ }).querySelector('img')).toBeNull();
  });

  it('öffnet eine Playlist per Klick auf die Kachel', () => {
    const id = state().createPlaylist('Mix');
    render(<App />);
    goDiscover();
    fireEvent.click(screen.getByRole('button', { name: /^Mix/ }));
    expect(screen.getByRole('heading', { level: 2, name: 'Mix' })).toBeTruthy();
    expect(id).toBeTruthy();
  });

  it('Drag & Drop: ein Titel aus der Liste lässt sich auf eine Playlist-Kachel ziehen', () => {
    const id = state().createPlaylist('Ziel');
    render(<App />);
    showTrackRows();
    const row = screen.getByText('Einzeltitel').closest('tr') as HTMLElement;
    const transfer = fakeDataTransfer();
    fireEvent.dragStart(row, { dataTransfer: transfer });
    goDiscover();
    const tile = screen.getByRole('button', { name: /^Ziel/ }).closest('li') as HTMLElement;
    fireEvent.dragOver(tile, { dataTransfer: transfer });
    fireEvent.drop(tile, { dataTransfer: transfer });
    expect(state().playlists.find((p) => p.id === id)?.trackIds).toEqual(['s1']);
  });

  it('zeigt keine Überschrift "Neueste Titel" mehr (die Titelliste heißt "Titel")', () => {
    render(<App />);
    goDiscover();
    expect(screen.queryByRole('heading', { name: 'Neueste Titel' })).toBeNull();
  });

  it('ohne Titel gibt es keine Album-Reihe; der Leertext der Playlists bleibt', () => {
    resetStore([]);
    render(<App />);
    goDiscover();
    expect(screen.queryByRole('list', { name: 'Alben' })).toBeNull();
    expect(screen.getByText('Noch keine Playlists vorhanden.')).toBeTruthy();
  });
});

describe('Albumlink in der Titeltabelle', () => {
  it('öffnet die Detailansicht, ohne den Titel abzuspielen', () => {
    render(<App />);
    showTrackRows();
    fireEvent.click(screen.getAllByRole('button', { name: 'Nachtfahrt' })[0]);
    expect(screen.getByRole('dialog', { name: 'Nachtfahrt' })).toBeTruthy();
    expect(state().currentTrack).toBeNull();
  });
});

describe('Seitenleiste', () => {
  it('markiert die aktive Ansicht per aria-current und zeigt Logo und Einstellungen (Zahnrad)', () => {
    render(<App />);
    const nav = within(screen.getByRole('navigation'));
    expect(nav.getByRole('button', { name: 'Kollektion' }).getAttribute('aria-current')).toBe('page');
    expect(nav.getByRole('button', { name: 'Einstellungen' })).toBeTruthy();
    fireEvent.click(nav.getByRole('button', { name: 'Playlists' }));
    expect(nav.getByRole('button', { name: 'Playlists' }).getAttribute('aria-current')).toBe('page');
    expect(nav.getByRole('button', { name: 'Kollektion' }).getAttribute('aria-current')).toBeNull();
    expect(screen.getByText('Coda')).toBeTruthy();
    expect(screen.getByText('Music')).toBeTruthy();
  });

  it('zeigt die Warteschlangen-Zahl im Navigationspunkt', () => {
    state().addToQueue('n1');
    render(<App />);
    expect(within(screen.getByRole('navigation')).getByRole('button', { name: /Warteschlange/ }).textContent).toContain('1');
  });
});

describe('Kollektion: Titel/Alben', () => {
  it('wechselt zur Albumansicht und öffnet dort die Detailansicht', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Alben' }));
    fireEvent.click(screen.getByRole('button', { name: 'Album Nachtfahrt von Lena Marrow öffnen' }));
    expect(screen.getByRole('dialog', { name: 'Nachtfahrt' })).toBeTruthy();
  });
});
