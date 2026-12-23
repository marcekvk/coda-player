import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEARCH_DEBOUNCE_MS } from '../hooks/useDebouncedValue';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { GlobalSearch } from './GlobalSearch';
import type { GlobalSearchProps } from './GlobalSearch';

const state = () => useCodaStore.getState();

const tracks = [
  makeTrack('1', { title: 'Where Is The Love', artist: 'Black Eyed Peas', album: 'Elephunk' }),
  makeTrack('2', { title: 'Pump It', artist: 'Black Eyed Peas', album: 'Monkey Business' }),
  makeTrack('3', { title: 'Café del Mar', artist: 'Energy 52', album: 'Café Sampler' }),
];

function setup(props: Partial<GlobalSearchProps> = {}) {
  const handlers = { onOpenAlbum: vi.fn(), onOpenArtist: vi.fn(), onOpenPlaylist: vi.fn() };
  const view = render(<GlobalSearch scope="global" resetKey="home" {...handlers} {...props} />);
  return { ...view, ...handlers };
}

const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const settle = () => act(() => void vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));

beforeEach(() => {
  vi.useFakeTimers();
  resetStore(tracks);
  state().createPlaylist('Pause Mix', 'Zum Entspannen');
});
afterEach(() => vi.useRealTimers());

describe('Debounce', () => {
  it('schreibt die Eingabe erst nach ca. 150 ms in den Store (Filter-Ansicht)', () => {
    expect(SEARCH_DEBOUNCE_MS).toBe(150);
    setup({ scope: 'tracks', resetKey: 'library' });
    const input = screen.getByLabelText('Titel durchsuchen');
    type(input, 'pum');
    act(() => void vi.advanceTimersByTime(149));
    expect(state().searchQuery).toBe('');
    act(() => void vi.advanceTimersByTime(1));
    expect(state().searchQuery).toBe('pum');
  });

  it('jede neue Eingabe startet die Wartezeit neu; Löschen wirkt sofort', () => {
    setup({ scope: 'tracks', resetKey: 'library' });
    const input = screen.getByLabelText('Titel durchsuchen');
    type(input, 'p');
    act(() => void vi.advanceTimersByTime(100));
    type(input, 'pu');
    act(() => void vi.advanceTimersByTime(100));
    expect(state().searchQuery).toBe('');
    act(() => void vi.advanceTimersByTime(50));
    expect(state().searchQuery).toBe('pu');
    type(input, '');
    act(() => void vi.advanceTimersByTime(0));
    expect(state().searchQuery).toBe('');
  });
});

describe('Vorfilter je Ansicht', () => {
  it.each([
    ['global', 'Alles durchsuchen', 'Titel, Alben, Künstler, Playlists …'],
    ['playlists', 'Playlists durchsuchen', 'Name oder Beschreibung …'],
    ['all', 'Kollektion durchsuchen', 'Titel, Alben, Künstler …'],
    ['tracks', 'Titel durchsuchen', 'Titel, Künstler oder Album …'],
    ['albums', 'Alben durchsuchen', 'Album oder Künstler …'],
    ['artists', 'Künstler durchsuchen', 'Name des Künstlers …'],
    ['queue', 'Warteschlange durchsuchen', 'Titel in Warteschlange und Verlauf …'],
  ] as const)('Scope %s: Beschriftung und Platzhalter', (scope, label, placeholder) => {
    setup({ scope });
    expect(screen.getByLabelText(label).getAttribute('placeholder')).toBe(placeholder);
  });

  it.each(['playlists', 'all', 'tracks', 'albums', 'artists', 'queue'] as const)(
    'Scope %s filtert über den Store und öffnet kein Ergebnis-Popup',
    (scope) => {
      setup({ scope });
      type(screen.getByRole('searchbox'), 'Peas');
      settle();
      expect(state().searchQuery).toBe('Peas');
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(screen.queryByRole('combobox')).toBeNull();
    },
  );

  it('global lässt den Store leer (nur das Popup sucht)', () => {
    setup();
    type(screen.getByRole('combobox'), 'Peas');
    settle();
    expect(state().searchQuery).toBe('');
  });

  it('der Wechsel des Scopes innerhalb derselben Ansicht behält den Text, ein anderer resetKey leert ihn', () => {
    const handlers = { onOpenAlbum: vi.fn(), onOpenArtist: vi.fn(), onOpenPlaylist: vi.fn() };
    const { rerender } = render(<GlobalSearch scope="tracks" resetKey="library" {...handlers} />);
    type(screen.getByRole('searchbox'), 'Peas');
    settle();
    rerender(<GlobalSearch scope="albums" resetKey="library" {...handlers} />);
    expect((screen.getByLabelText('Alben durchsuchen') as HTMLInputElement).value).toBe('Peas');
    expect(state().searchQuery).toBe('Peas');
    rerender(<GlobalSearch scope="artists" resetKey="artists" {...handlers} />);
    expect((screen.getByLabelText('Künstler durchsuchen') as HTMLInputElement).value).toBe('');
    expect(state().searchQuery).toBe('');
  });

  it('Mobil wie Desktop: es gibt genau ein Suchfeld', () => {
    setup({ scope: 'playlists' });
    expect(screen.getAllByRole('searchbox')).toHaveLength(1);
  });
});

describe('Globale Suche (Home)', () => {
  const search = (value: string) => {
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    type(input, value);
    settle();
    return input;
  };

  it('gruppiert Treffer nach Titel, Alben, Künstler und Playlists mit Direktaktion je Eintrag', () => {
    setup();
    search('e');
    const list = screen.getByRole('listbox', { name: 'Suchergebnisse' });
    const groups = within(list).getAllByRole('group');
    expect(groups.map((g) => g.firstElementChild?.textContent)).toEqual(['Titel', 'Alben', 'Künstler', 'Playlists']);
    expect(within(list).getAllByRole('option').some((o) => o.textContent?.includes('Abspielen'))).toBe(true);
    expect(within(list).getAllByRole('option').some((o) => o.textContent?.includes('Album öffnen'))).toBe(true);
    expect(within(list).getAllByRole('option').some((o) => o.textContent?.includes('Künstler öffnen'))).toBe(true);
    expect(within(list).getAllByRole('option').some((o) => o.textContent?.includes('Playlist öffnen'))).toBe(true);
    expect(screen.getByRole('combobox').getAttribute('aria-expanded')).toBe('true');
  });

  it('sucht normalisiert (Groß-/Kleinschreibung, Akzente)', () => {
    setup();
    search('CAFE');
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options.some((text) => text?.includes('Café del Mar'))).toBe(true);
    expect(options.some((text) => text?.includes('Pump It'))).toBe(false);
  });

  it('Klick auf einen Titel spielt ihn ab (Kontext: die gefundenen Titel) und leert die Suche', () => {
    setup();
    search('peas');
    fireEvent.click(screen.getByRole('option', { name: /Pump It/ }));
    expect(state().currentTrack?.id).toBe('2');
    expect(state().contextIds).toEqual(['1', '2']);
    expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('combobox').getAttribute('aria-expanded')).toBe('false');
  });

  it('Klick auf Album, Künstler und Playlist ruft die jeweilige Öffnen-Aktion auf', () => {
    const { onOpenAlbum, onOpenArtist, onOpenPlaylist } = setup();
    search('e');
    fireEvent.click(screen.getByRole('option', { name: /Elephunk/ }));
    expect(onOpenAlbum).toHaveBeenCalledWith(expect.stringContaining('elephunk'));
    search('peas');
    fireEvent.click(screen.getByRole('option', { name: /^Black Eyed Peas\s*Künstler öffnen/ }));
    expect(onOpenArtist).toHaveBeenCalledWith('black eyed peas');
    search('pause');
    fireEvent.click(screen.getByRole('option', { name: /Pause Mix/ }));
    expect(onOpenPlaylist).toHaveBeenCalledWith(state().playlists[0].id);
  });

  it('zeigt „Keine Treffer“ ohne Ergebnis', () => {
    setup();
    search('zzzz');
    expect(screen.getByText('Keine Treffer für „zzzz“.')).toBeTruthy();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  describe('Tastatur', () => {
    it('Pfeiltasten laufen durch die Ergebnisse (aria-activedescendant, zyklisch), Enter öffnet', () => {
      const { onOpenAlbum } = setup();
      const input = search('peas');
      const options = screen.getAllByRole('option');
      // 2 Titel, 2 Alben (Albumkünstler), 1 Künstler
      expect(options).toHaveLength(5);
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id);
      expect(options[0].getAttribute('aria-selected')).toBe('true');
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(input.getAttribute('aria-activedescendant')).toBe(options[1].id);
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      fireEvent.keyDown(input, { key: 'ArrowUp' });
      expect(input.getAttribute('aria-activedescendant')).toBe(options[4].id); // von oben zyklisch nach unten
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(options[2].getAttribute('aria-selected')).toBe('true'); // erstes Album
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onOpenAlbum).toHaveBeenCalledTimes(1);
    });

    it('Enter ohne Auswahl öffnet das erste Ergebnis', () => {
      setup();
      const input = search('peas');
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(state().currentTrack?.id).toBe('1');
    });

    it('Escape leert das Feld und schließt das Popup; ein zweites Escape verlässt das Feld', () => {
      setup();
      const input = search('peas');
      input.focus();
      fireEvent.keyDown(input, { key: 'Escape' });
      expect((input as HTMLInputElement).value).toBe('');
      expect(screen.queryByRole('listbox', { hidden: false })).toBeNull();
      expect(input.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(input);
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(document.activeElement).not.toBe(input);
    });

    it('Escape leert auch den Store in Filter-Ansichten', () => {
      setup({ scope: 'tracks' });
      const input = screen.getByRole('searchbox');
      type(input, 'peas');
      settle();
      expect(state().searchQuery).toBe('peas');
      fireEvent.keyDown(input, { key: 'Escape' });
      act(() => void vi.advanceTimersByTime(0));
      expect(state().searchQuery).toBe('');
      expect((input as HTMLInputElement).value).toBe('');
    });

    it('der Leeren-Knopf löscht Eingabe und Ergebnis', () => {
      setup();
      search('peas');
      fireEvent.click(screen.getByRole('button', { name: 'Suche leeren' }));
      expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe('');
    });

    it('Klick außerhalb schließt das Popup', () => {
      setup();
      search('peas');
      expect(screen.getByRole('combobox').getAttribute('aria-expanded')).toBe('true');
      fireEvent.mouseDown(document.body);
      expect(screen.getByRole('combobox').getAttribute('aria-expanded')).toBe('false');
    });

    it('Filter-Ansicht: Pfeil nach unten springt zum ersten Ergebnis der Liste', () => {
      render(
        <>
          <GlobalSearch scope="playlists" resetKey="p" onOpenAlbum={vi.fn()} onOpenArtist={vi.fn()} onOpenPlaylist={vi.fn()} />
          <main>
            <ul>
              <li>
                <button type="button">Erstes Ergebnis</button>
              </li>
            </ul>
          </main>
        </>,
      );
      const input = screen.getByRole('searchbox');
      input.focus();
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Erstes Ergebnis' }));
    });
  });
});
