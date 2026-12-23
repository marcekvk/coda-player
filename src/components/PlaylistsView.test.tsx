import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { useNavStore } from '../store/useNavStore';
import { AlbumDetailHost } from './AlbumDetail';
import { PlaylistsView } from './PlaylistsView';

const state = () => useCodaStore.getState();

function Harness() {
  const [folder, setFolder] = useState<string | null>(null);
  return (
    <>
      <PlaylistsView onOpenPlaylist={(id, trigger) => useNavStore.getState().openPlaylist(id, trigger)} openFolderId={folder} onOpenFolder={setFolder} />
      <AlbumDetailHost />
    </>
  );
}

const listItems = () => screen.queryAllByRole('listitem').map((li) => li.textContent ?? '');

beforeEach(() => {
  resetStore([makeTrack('a'), makeTrack('b', { sources: ['spotify'], activeSource: 'spotify' })]);
  window.confirm = vi.fn(() => true);
});

afterEach(() => vi.restoreAllMocks());

function moveViaMenu(playlistName: string, target: string) {
  fireEvent.click(screen.getByRole('button', { name: `${playlistName} in Ordner verschieben` }));
  const menu = screen.getByRole('group', { name: 'Ordner wählen' });
  fireEvent.click(within(menu).getByRole('button', { name: new RegExp(`^${target}`) }));
}

describe('Erstellen nur über das +-Menü', () => {
  it('hat auf der Übersicht weder Namensfeld, Erstellen-Knopf noch „Neuer Ordner“', () => {
    state().createPlaylist('Mix');
    render(<Harness />);
    expect(screen.queryByLabelText('Name der neuen Playlist')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Playlist erstellen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Neuer Ordner' })).toBeNull();
    expect(screen.queryByLabelText('Name des neuen Ordners')).toBeNull();
    // Auch die lokale Playlist-Suche ist weg: gesucht wird nur noch global in der Kopfzeile.
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('hat auch im geöffneten Ordner keine Erstellen-Felder', () => {
    state().movePlaylistToFolder(state().createPlaylist('Mix'), state().createFolder('Sommer'));
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Ordner Sommer öffnen' }));
    expect(screen.queryByLabelText('Name der neuen Playlist')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Playlist erstellen' })).toBeNull();
  });

  it('zeigt ohne Playlists einen Hinweis auf das +-Menü', () => {
    render(<Harness />);
    expect(
      screen.getByText('Noch keine Playlists vorhanden. Erstelle eine über das Plus-Symbol oben rechts („Hinzufügen“).'),
    ).toBeTruthy();
  });

  it('zeigt einen im Store angelegten Ordner als Karte über den Playlists', () => {
    state().createPlaylist('Mix');
    state().createFolder('Sommer');
    render(<Harness />);
    const card = screen.getByRole('button', { name: 'Ordner Sommer öffnen' });
    expect(card.textContent).toContain('0 Playlists');
    const [first] = listItems();
    expect(first).toContain('Sommer');
  });
});

describe('Playlist in Ordner verschieben', () => {
  beforeEach(() => {
    state().createPlaylist('Mix');
    state().createPlaylist('Rest');
    state().createFolder('Sommer');
  });

  it('bietet Wurzel und die Ordner an und verschiebt per Menü', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Mix in Ordner verschieben' }));
    const menu = screen.getByRole('group', { name: 'Ordner wählen' });
    expect(within(menu).getAllByRole('button').map((b) => b.textContent)).toEqual(['Wurzel', 'Sommer']);
    expect((within(menu).getByRole('button', { name: /Wurzel/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(menu).getByRole('button', { name: /^Sommer/ }));

    expect(state().playlists.find((p) => p.name === 'Mix')?.folderId).toBe(state().folders[0].id);
    expect(screen.queryByRole('group', { name: 'Ordner wählen' })).toBeNull();
    expect(screen.queryAllByRole('button', { name: /^Mix(?! in Ordner)/ })).toHaveLength(0); // nicht mehr in der Wurzel
    expect(screen.getByRole('button', { name: 'Ordner Sommer öffnen' }).textContent).toContain('1 Playlist');
  });

  it('öffnet den Ordner mit Breadcrumb, listet seine Playlists und führt zurück', () => {
    moveViaMenu_setup();
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Ordner Sommer öffnen' }));

    const crumbs = screen.getByRole('navigation', { name: 'Pfad' });
    expect(crumbs.textContent).toBe('Playlists/Sommer');
    expect(screen.getByRole('heading', { level: 2, name: 'Sommer' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Mix(?! in Ordner)/ })[0]).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /^Rest(?! in Ordner)/ })).toHaveLength(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Zurück' })[0]);
    expect(screen.getByRole('heading', { level: 2, name: 'Playlists' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Rest(?! in Ordner)/ })[0]).toBeTruthy();
  });

  it('kann die Playlist über „Wurzel“ wieder herausnehmen', () => {
    moveViaMenu_setup();
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Ordner Sommer öffnen' }));
    moveViaMenu('Mix', 'Wurzel');
    expect(state().playlists.find((p) => p.name === 'Mix')?.folderId).toBeUndefined();
    expect(screen.getByText('Dieser Ordner ist leer. Verschiebe Playlists über das Menü einer Playlist hierher.')).toBeTruthy();
  });

  it('gespiegelte Playlists dürfen in Ordner', () => {
    state().upsertMirroredPlaylist({ source: 'spotify', externalId: 'x', name: 'Von Spotify', trackIds: ['b'] });
    render(<Harness />);
    moveViaMenu('Von Spotify', 'Sommer');
    const mirrored = state().playlists.find((p) => p.name === 'Von Spotify');
    expect(mirrored?.folderId).toBe(state().folders[0].id);
    expect(mirrored?.origin?.source).toBe('spotify');
  });

  it('blendet das Menü aus, solange es keine Ordner gibt', () => {
    useCodaStore.setState({ folders: [] });
    render(<Harness />);
    expect(screen.queryByRole('button', { name: /in Ordner verschieben/ })).toBeNull();
  });

  it('bietet das Verschieben auch in der Detailansicht an', () => {
    render(<Harness />);
    fireEvent.click(screen.getAllByRole('button', { name: /^Mix(?! in Ordner)/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Mix in Ordner verschieben' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Ordner wählen' })).getByRole('button', { name: /^Sommer/ }));
    expect(state().playlists.find((p) => p.name === 'Mix')?.folderId).toBe(state().folders[0].id);
  });

  function moveViaMenu_setup() {
    const mix = state().playlists.find((p) => p.name === 'Mix');
    state().movePlaylistToFolder(mix?.id ?? '', state().folders[0].id);
  }
});

describe('Ordner umbenennen und löschen', () => {
  let playlistId: string;
  beforeEach(() => {
    playlistId = state().createPlaylist('Mix');
    const folder = state().createFolder('Sommer');
    state().movePlaylistToFolder(playlistId, folder);
  });

  it('benennt den Ordner um', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Ordner Sommer öffnen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ordner umbenennen' }));
    fireEvent.change(screen.getByLabelText('Name des Ordners'), { target: { value: 'Winter' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(state().folders[0].name).toBe('Winter');
    expect(screen.getByRole('heading', { level: 2, name: 'Winter' })).toBeTruthy();
  });

  it('löscht den Ordner nach Bestätigung; die Playlist bleibt in der Wurzel erhalten', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Ordner Sommer öffnen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ordner löschen' }));
    expect(window.confirm).toHaveBeenCalledWith(
      'Ordner „Sommer“ löschen? Die Playlists bleiben erhalten und wandern in die Wurzel.',
    );
    expect(state().folders).toEqual([]);
    expect(state().playlists).toHaveLength(1);
    expect(state().playlists[0].folderId).toBeUndefined();
    expect(screen.getByRole('heading', { level: 2, name: 'Playlists' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Mix(?! in Ordner)/ })[0]).toBeTruthy();
  });

  it('löscht nichts, wenn die Bestätigung abgelehnt wird', () => {
    window.confirm = vi.fn(() => false);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Ordner Sommer öffnen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ordner löschen' }));
    expect(state().folders).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2, name: 'Sommer' })).toBeTruthy();
  });
});

describe('Suche und Filter mit Ordnern', () => {
  beforeEach(() => {
    const folder = state().createFolder('Sommer');
    const inFolder = state().createPlaylist('Strandmix');
    state().createPlaylist('Alltag');
    state().createPlaylist('Strandlauf');
    state().movePlaylistToFolder(inFolder, folder);
    state().upsertMirroredPlaylist({ source: 'spotify', externalId: 's', name: 'Spotify Strand', trackIds: ['b'] });
    const mirrored = state().playlists.find((p) => p.name === 'Spotify Strand');
    state().movePlaylistToFolder(mirrored?.id ?? '', folder);
  });

  it('durchsucht auf der obersten Ebene alle Playlists (auch in Ordnern) als flache Liste', () => {
    render(<Harness />);
    act(() => state().setSearchQuery('strand'));
    const names = screen.getAllByRole('button', { name: /^(Strandmix|Strandlauf|Spotify Strand)(?! in Ordner)/ });
    expect(names).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /^Alltag(?! in Ordner)/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ordner Sommer öffnen' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Strandmix(?! in Ordner)/ }).textContent).toContain('Sommer');
  });

  it('im Ordner wirken Suche und Filter nur auf dessen Playlists', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Ordner Sommer öffnen' }));
    act(() => state().setSearchQuery('strand'));
    expect(screen.queryByRole('button', { name: /^Strandlauf(?! in Ordner)/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Strandmix(?! in Ordner)/ })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Playlists filtern' })).getByRole('button', { name: /^Spotify/ }));
    expect(screen.queryByRole('button', { name: /^Strandmix(?! in Ordner)/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Spotify Strand(?! in Ordner)/ })).toBeTruthy();
    act(() => state().setSearchQuery('zzz'));
    expect(screen.getByText('Keine Playlists in dieser Auswahl.')).toBeTruthy();
  });

  it('der Filter „Spotify“ findet auf der obersten Ebene auch Playlists in Ordnern', () => {
    render(<Harness />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Playlists filtern' })).getByRole('button', { name: /^Spotify/ }));
    expect(screen.getByRole('button', { name: /^Spotify Strand(?! in Ordner)/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Alltag(?! in Ordner)/ })).toBeNull();
  });
});

describe('Filter-Chips nur für vorhandene Arten', () => {
  const chipNames = () =>
    within(screen.getByRole('group', { name: 'Playlists filtern' }))
      .getAllByRole('button')
      .map((b) => (b.textContent ?? '').replace(/\d+$/, '').trim());

  it('ohne Spotify-Playlists gibt es keinen Spotify-Chip; ein gemerkter Filter fällt auf „Alle“ zurück', () => {
    state().createPlaylist('Alltag');
    localStorage.setItem('coda-playlist-filter', 'spotify');
    render(<Harness />);
    expect(chipNames()).not.toContain('Spotify');
    expect(chipNames()[0]).toBe('Alle');
    expect(screen.getByRole('button', { name: /^Alle\s?\d/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByRole('button', { name: /^Alltag(?! in Ordner)/ })[0]).toBeTruthy();
    expect(localStorage.getItem('coda-playlist-filter')).toBe('all');
  });
});

describe('Englisch', () => {
  it('übersetzt Ordner-Oberfläche inklusive Plural', () => {
    useProfileStore.getState().setLocale('en');
    const folder = state().createFolder('Summer');
    const a = state().createPlaylist('A');
    const b = state().createPlaylist('B');
    state().movePlaylistToFolder(a, folder);
    render(<Harness />);
    expect(screen.getByRole('button', { name: 'Open folder Summer' }).textContent).toContain('1 playlist');
    act(() => state().movePlaylistToFolder(b, folder));
    expect(screen.getByRole('button', { name: 'Open folder Summer' }).textContent).toContain('2 playlists');
    fireEvent.click(screen.getByRole('button', { name: 'Open folder Summer' }));
    expect(screen.getByRole('navigation', { name: 'Path' }).textContent).toBe('Playlists/Summer');
    expect(screen.getByRole('button', { name: 'Rename folder' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete folder' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move A to folder' })).toBeTruthy();
  });
});

describe('Übersicht als horizontale Reihen', () => {
  const tileRow = () => within(screen.getByRole('list', { name: 'Playlist-Kacheln' }));

  it('zeigt die Playlists als Kachel-Reihe und darunter die vollständige Liste unter "Alle Playlists"', () => {
    state().createPlaylist('Mix');
    state().createPlaylist('Rest');
    render(<Harness />);
    expect(screen.getByRole('heading', { level: 3, name: 'Deine Playlists' })).toBeTruthy();
    expect(tileRow().getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 3, name: 'Alle Playlists' })).toBeTruthy();
    // Die Kachel öffnet die Playlist wie die Liste
    fireEvent.click(tileRow().getByRole('button', { name: /^Rest/ }));
    expect(screen.getByRole('heading', { level: 2, name: 'Rest' })).toBeTruthy();
  });

  it('"Alle Playlists anzeigen" springt zur vollständigen Liste (Fokus auf deren Überschrift)', () => {
    state().createPlaylist('Mix');
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Alle Playlists anzeigen' }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 3, name: 'Alle Playlists' }));
  });

  it('Ordner stehen ebenfalls als Reihe; im Ordner zeigt die Reihe dessen Playlists', () => {
    const folder = state().createFolder('Sommer');
    state().movePlaylistToFolder(state().createPlaylist('Strand'), folder);
    state().createPlaylist('Wurzel');
    render(<Harness />);
    const folders = within(screen.getByRole('list', { name: 'Ordner' }));
    expect(folders.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(folders.getByRole('button', { name: 'Ordner Sommer öffnen' }));
    expect(screen.queryByRole('list', { name: 'Ordner' })).toBeNull();
    expect(tileRow().getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('Strand')]);
  });

  it('bei aktiver Filterwahl gibt es nur die Liste, keine Kachel-Reihe', () => {
    state().createPlaylist('Mix');
    render(<Harness />);
    expect(screen.getByRole('list', { name: 'Playlist-Kacheln' })).toBeTruthy();
    act(() => state().setSearchQuery('mix'));
    expect(screen.queryByRole('list', { name: 'Playlist-Kacheln' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Alle Playlists' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Mix/ })).toHaveLength(1);
  });

  it('ein gezogener Titel lässt sich auf eine Kachel der Reihe ablegen', () => {
    const id = state().createPlaylist('Ziel');
    render(<Harness />);
    const tile = tileRow().getByRole('button', { name: /^Ziel/ }).closest('li') as HTMLElement;
    const store = new Map<string, string>([['application/x-coda-tracks', JSON.stringify(['a'])]]);
    const transfer = { types: [...store.keys()], getData: (type: string) => store.get(type) ?? '', dropEffect: 'none' };
    fireEvent.dragOver(tile, { dataTransfer: transfer });
    fireEvent.drop(tile, { dataTransfer: transfer });
    expect(state().playlists.find((p) => p.id === id)?.trackIds).toEqual(['a']);
  });
});
