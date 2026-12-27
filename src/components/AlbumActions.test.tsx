import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCodaStore } from '../store/useCodaStore';
import { useNoticeStore } from '../store/useNoticeStore';
import { makeTrack, resetStore } from '../test/fixtures';
import type { CodaTrack } from '../types/music';
import { albumKey } from '../utils/albums';
import { AlbumDetailHost, useAlbumDetail } from './AlbumDetail';
import { NoticeHost } from './NoticeHost';
import { ShelfAddIcon } from './ShelfAddIcon';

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
    ...overrides,
  });
const album = [song('t1', 1), song('t2', 2), song('t3', 3)];

function Harness() {
  const detail = useAlbumDetail();
  return (
    <div>
      <button type="button" onClick={(event) => detail.open(albumKey(album[0]), event.currentTarget)}>
        Öffnen
      </button>
      <AlbumDetailHost />
      <NoticeHost />
    </div>
  );
}

const dialog = () => screen.getByRole('dialog');
const face = (name: 'front' | 'back') => dialog().querySelector(`[data-face="${name}"]`) as HTMLElement;
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
const actions = (side: 'front' | 'back' = 'front') => within(face(side)).getByRole('group', { name: 'Aktionen für das Album' });
const writeText = vi.fn(async () => undefined);

beforeEach(() => {
  resetStore(album);
  useNoticeStore.setState({ message: null });
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('Album-Aktionszeile', () => {
  it('Zeile 1: Abspielen und Zufällig (mit Text); Zeile 2: Symbolknöpfe in fester Reihenfolge, jeder mit aria-label und Tooltip ', () => {
    render(<Harness />);
    open();
    const group = actions();
    const rows = group.children;
    expect(rows).toHaveLength(2);
    expect([...rows[0].querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Abspielen', 'Zufällig']);
    const icons = [...rows[1].querySelectorAll('button')];
    expect(icons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Zur Warteschlange',
      'Zu Playlist hinzufügen',
      'Ins Regal legen',
      'Album Nachtfahrt zu Lieblingsalben hinzufügen',
      'Nachtfahrt auf die Wunschliste setzen',
      'Album Nachtfahrt teilen',
    ]);
    for (const button of icons) {
      expect(button.textContent).toBe(''); // reine Symbolknöpfe
      expect(button.querySelector('svg')).not.toBeNull();
    }
    const tips = [...rows[1].querySelectorAll('[role="tooltip"]')].map((tip) => tip.textContent);
    expect(tips).toEqual(['Zur Warteschlange', 'Zu Playlist hinzufügen', 'Ins Regal legen', 'Zu Lieblingsalben hinzufügen', 'Auf die Wunschliste', 'Teilen']);
  });

  it('die Aktionszeile ist auf der Rückseite ebenfalls sichtbar (gleiches Layout)', () => {
    render(<Harness />);
    open();
    fireEvent.click(within(dialog()).getByRole('button', { name: /Titelliste \(Rückseite\)/ }));
    const back = actions('back');
    expect(within(back).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      'Abspielen',
      'Zufällig',
      'Zur Warteschlange',
      'Zu Playlist hinzufügen',
      'Ins Regal legen',
      'Album Nachtfahrt zu Lieblingsalben hinzufügen',
      'Nachtfahrt auf die Wunschliste setzen',
      'Album Nachtfahrt teilen',
    ]);
    // Die Vorderseite ist dann gesperrt, die Rückseite nicht.
    expect(face('front').getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(within(back).getByRole('button', { name: 'Zur Warteschlange' }));
    expect(state().queue).toEqual(['t1', 't2', 't3']);
  });

  it('Umdreh-Knopf und Schließen bleiben in der Kopfzeile, oberhalb der Aktionen', () => {
    render(<Harness />);
    open();
    const flip = within(dialog()).getByRole('button', { name: /Titelliste \(Rückseite\)/ });
    const close = within(dialog()).getByRole('button', { name: 'Dialog schließen' });
    const group = actions();
    expect(flip.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(close.compareDocumentPosition(flip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group.contains(flip)).toBe(false);
  });

  it('Regal: ein Umschalter mit aria-pressed, Tooltip und Symbolwechsel (Plus-Badge -> Haken)', () => {
    render(<Harness />);
    open();
    const group = actions();
    const shelf = within(group).getByRole('button', { name: 'Ins Regal legen' });
    expect(shelf.getAttribute('aria-pressed')).toBe('false');
    expect(shelf.querySelector('svg[data-icon="shelf-add"]')?.getAttribute('data-on-shelf')).toBe('false');
    expect(shelf.parentElement?.querySelector('[role="tooltip"]')?.textContent).toBe('Ins Regal legen');
    fireEvent.click(shelf);
    expect(state().shelfAlbumKeys).toEqual([albumKey(album[0])]);
    const pressed = within(group).getByRole('button', { name: 'Aus dem Regal entfernen' });
    expect(pressed.getAttribute('aria-pressed')).toBe('true');
    expect(pressed.querySelector('svg[data-icon="shelf-add"]')?.getAttribute('data-on-shelf')).toBe('true');
    fireEvent.click(pressed);
    expect(state().shelfAlbumKeys).toEqual([]);
  });

  it('Metadaten bearbeiten steht nicht in der Aktionszeile, sondern im Menü der Rückseiten-Zeile', () => {
    render(<Harness />);
    open();
    expect(within(actions()).queryByRole('button', { name: /Metadaten/ })).toBeNull();
    fireEvent.click(within(dialog()).getByRole('button', { name: /Titelliste \(Rückseite\)/ }));
    const row = within(face('back')).getAllByTestId('album-row')[0];
    fireEvent.click(within(row).getByRole('button', { name: 'Weitere Aktionen für Lied 1' }));
    expect(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Metadaten bearbeiten' })).toBeTruthy();
  });

  it('Album-Like: füllt das Herz, wenn das Album in "Lieblingsalben" steht; Klick schaltet um', () => {
    render(<Harness />);
    open();
    const like = within(actions()).getByRole('button', { name: 'Album Nachtfahrt zu Lieblingsalben hinzufügen' });
    expect(like.getAttribute('aria-pressed')).toBe('false');
    expect(like.parentElement?.querySelector('[role="tooltip"]')?.textContent).toBe('Zu Lieblingsalben hinzufügen');
    fireEvent.click(like);
    expect(state().favoriteAlbumKeys).toEqual([albumKey(album[0])]);
    const liked = within(actions()).getByRole('button', { name: 'Album Nachtfahrt aus Lieblingsalben entfernen' });
    expect(liked.getAttribute('aria-pressed')).toBe('true');
    expect(liked.querySelector('svg')?.getAttribute('class')).toContain('fill-current');
    fireEvent.click(liked);
    expect(state().favoriteAlbumKeys).toEqual([]);
  });

  it('Album-Like legt die Titel NICHT in die Lieblingslieder (Titel-Likes bleiben getrennt)', () => {
    state().toggleLike('t2');
    render(<Harness />);
    open();
    fireEvent.click(within(actions()).getByRole('button', { name: 'Album Nachtfahrt zu Lieblingsalben hinzufügen' }));
    expect(state().playlists.find((p) => p.id === state().favoritesPlaylistId)?.trackIds).toEqual(['t2']);
    expect(state().favoriteAlbumKeys).toEqual([albumKey(album[0])]);
  });

  it('Teilen (Browser): kopiert "Interpret\\nAlbum" und meldet "In die Zwischenablage kopiert"', async () => {
    render(<Harness />);
    open();
    fireEvent.click(within(actions()).getByRole('button', { name: 'Album Nachtfahrt teilen' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Lena Marrow\nNachtfahrt'));
    await waitFor(() =>
      expect(screen.getByText('In die Zwischenablage kopiert').closest('[role="status"]')).toBeTruthy(),
    );
  });

  it('Titel teilen im Menü der Rückseite: "Interpret\\nAlbum\\nTitel" in die Zwischenablage', async () => {
    render(<Harness />);
    open();
    fireEvent.click(within(dialog()).getByRole('button', { name: /Titelliste \(Rückseite\)/ }));
    const row = within(face('back')).getAllByTestId('album-row')[1];
    fireEvent.click(within(row).getByRole('button', { name: 'Weitere Aktionen für Lied 2' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Teilen' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Lena Marrow\nNachtfahrt\nLied 2'));
    await waitFor(() => expect(screen.getByText('In die Zwischenablage kopiert')).toBeTruthy());
  });
});

describe('ShelfAddIcon', () => {
  it('ist ein einzelnes dekoratives SVG; "im Regal" ersetzt das Plus durch einen Haken', () => {
    const { container, rerender } = render(<ShelfAddIcon />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    const plus = svg.lastElementChild!.getAttribute('d');
    rerender(<ShelfAddIcon onShelf />);
    expect(container.querySelector('svg')!.lastElementChild!.getAttribute('d')).not.toBe(plus);
    expect(container.querySelectorAll('svg')).toHaveLength(1);
  });
});
