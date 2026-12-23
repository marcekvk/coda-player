import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeLocalCoverRef } from '../adapters/localCovers';
import { saveLocalCover } from '../adapters/localFileStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { useCodaStore } from '../store/useCodaStore';
import { AlbumsView, LibraryModeToggle } from './AlbumsView';
import { AlbumDetailHost } from './AlbumDetail';
import { CoverImage } from './TrackTable';

const album = (id: string, trackNumber: number, overrides = {}) =>
  makeTrack(id, {
    title: `Lied ${trackNumber}`,
    artist: 'Lena Marrow',
    album: 'Nachtfahrt',
    albumArtist: 'Lena Marrow',
    trackNumber,
    year: 2021,
    ...overrides,
  });

const tracks = [
  album('t3', 3),
  album('t1', 1),
  album('t2', 2),
  makeTrack('solo', { title: 'Einzeltitel', artist: 'Tom', album: '' }),
];

describe('AlbumsView', () => {
  beforeEach(() => resetStore(tracks));

  it('zeigt Albumkarten mit Künstler, Titelanzahl und Jahr sowie "Ohne Album"', () => {
    render(<><AlbumsView tracks={tracks} mode="albums" onModeChange={() => undefined} /><AlbumDetailHost /></>);
    const nightdrive = screen.getByRole('button', { name: 'Album Nachtfahrt von Lena Marrow öffnen' });
    expect(within(nightdrive).getByText('3 Titel · 2021')).toBeTruthy();
    expect(within(nightdrive).getByText('Lena Marrow')).toBeTruthy();
    const noAlbum = screen.getByRole('button', { name: 'Album Ohne Album öffnen' });
    expect(within(noAlbum).getByText('1 Titel')).toBeTruthy();
  });

  it('öffnet ein Album als Detailansicht mit den Titeln in Titelnummer-Reihenfolge und schließt sie wieder', () => {
    render(<><AlbumsView tracks={tracks} mode="albums" onModeChange={() => undefined} /><AlbumDetailHost /></>);
    const card = screen.getByRole('button', { name: 'Album Nachtfahrt von Lena Marrow öffnen' });
    expect(card.getAttribute('aria-haspopup')).toBe('dialog');
    fireEvent.click(card);
    const dialog = screen.getByRole('dialog', { name: 'Nachtfahrt' });
    expect(within(dialog).getByText('2021 · 3 Titel · 1 Min.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Titelliste (Rückseite)' }));
    const plays = within(dialog).getAllByLabelText(/^Abspielen: /).map((el) => el.getAttribute('aria-label'));
    expect(plays).toEqual([
      'Abspielen: Lied 1 von Lena Marrow',
      'Abspielen: Lied 2 von Lena Marrow',
      'Abspielen: Lied 3 von Lena Marrow',
    ]);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }); // zurück zur Vorderseite
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }); // schließen
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(card);
    expect(screen.getByRole('button', { name: 'Album Ohne Album öffnen' })).toBeTruthy();
  });

  it('zeigt das ganze Album in der Detailansicht, auch wenn die Suche nur einen Titel trifft', () => {
    useCodaStore.setState({ searchQuery: 'Lied 2' });
    render(<><AlbumsView tracks={tracks} mode="albums" onModeChange={() => undefined} /><AlbumDetailHost /></>);
    fireEvent.click(screen.getByRole('button', { name: 'Album Nachtfahrt von Lena Marrow öffnen' }));
    expect(within(screen.getByRole('dialog')).getByText('2021 · 3 Titel · 1 Min.')).toBeTruthy();
  });

  it('rendert Karten mit Platzhalter-Verlauf statt Bild, wenn kein Cover da ist, und lädt Cover lazy', () => {
    const covered = [album('c1', 1, { coverUrl: 'https://example.test/a.jpg' })];
    resetStore(covered);
    const { container, rerender } = render(
      <AlbumsView tracks={covered} mode="albums" onModeChange={() => undefined} />,
    );
    expect(container.querySelector('img')?.getAttribute('loading')).toBe('lazy');
    const bare = [album('c2', 1, { coverUrl: '' })];
    resetStore(bare);
    rerender(<><AlbumsView tracks={bare} mode="albums" onModeChange={() => undefined} /><AlbumDetailHost /></>);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('button div')?.getAttribute('style')).toContain('linear-gradient');
  });

  it('wendet Suche an und zeigt einen Leertext', () => {
    useCodaStore.setState({ searchQuery: 'Einzeltitel' });
    render(<><AlbumsView tracks={tracks} mode="albums" onModeChange={() => undefined} /><AlbumDetailHost /></>);
    expect(screen.queryByRole('button', { name: /Nachtfahrt/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Album Ohne Album öffnen' })).toBeTruthy();
    act(() => useCodaStore.getState().setSearchQuery('gibtsnicht'));
    expect(screen.getByText('Keine Alben gefunden.')).toBeTruthy();
  });

  it('leere Bibliothek', () => {
    render(<><AlbumsView tracks={[]} mode="albums" onModeChange={() => undefined} /><AlbumDetailHost /></>);
    expect(screen.getByText('Deine Kollektion ist noch leer.')).toBeTruthy();
  });
});

describe('LibraryModeToggle', () => {
  it('markiert den aktiven Modus und meldet Wechsel', () => {
    const onChange = vi.fn();
    render(<LibraryModeToggle mode="tracks" onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Titel' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Alben' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Alben' }));
    expect(onChange).toHaveBeenCalledWith('albums');
  });
});

describe('CoverImage mit lokalem Cover', () => {
  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:test/cover', configurable: true });
  });
  afterEach(() => {
    Reflect.deleteProperty(URL, 'createObjectURL');
  });

  it('löst einen Cover-Verweis aus IndexedDB auf', async () => {
    await saveLocalCover('cov-1', new Blob(['png'], { type: 'image/png' }));
    const { container } = render(
      <CoverImage src={makeLocalCoverRef('cov-1', 'v1')} alt="Cover" seed="cov-1" />,
    );
    await waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:test/cover'));
  });

  it('zeigt den Platzhalter, solange kein Blob vorliegt, und reicht normale URLs durch', () => {
    const missing = render(<CoverImage src={makeLocalCoverRef('gibts-nicht', 'v1')} alt="Cover" seed="x" />);
    expect(missing.container.querySelector('img')).toBeNull();
    missing.unmount();
    const remote = render(<CoverImage src="https://example.test/c.jpg" alt="Cover" />);
    expect(remote.container.querySelector('img')?.getAttribute('src')).toBe('https://example.test/c.jpg');
  });
});

describe('AlbumsView mit vielen Alben', () => {
  const many = Array.from({ length: 600 }, (_, i) =>
    makeTrack(`m${String(i).padStart(3, '0')}`, { album: `Album ${i}`, artist: `Künstler ${i % 40}`, albumArtist: `Künstler ${i % 40}` }),
  );

  beforeEach(() => resetStore(many));

  it('rendert nur einen Ausschnitt der Karten, mit Abstandshaltern und Positionsangaben', () => {
    const { container } = render(<><AlbumsView tracks={many} mode="albums" onModeChange={() => undefined} /><AlbumDetailHost /></>);
    const cardItems = container.querySelectorAll('li[data-album-card]');
    expect(cardItems.length).toBeGreaterThan(0);
    expect(cardItems.length).toBeLessThan(60);
    expect(cardItems[0].getAttribute('aria-posinset')).toBe('1');
    expect(cardItems[0].getAttribute('aria-setsize')).toBe('600');
    const spacers = container.querySelectorAll('ul > li[aria-hidden="true"]');
    expect(spacers.length).toBe(1); // nur unten; oben ist man am Anfang
    expect(parseInt((spacers[0] as HTMLElement).style.height, 10)).toBeGreaterThan(1000);
  });

  it('die Suche verkleinert das Raster unter die Schwelle: dann alle Karten ohne Abstandshalter', () => {
    useCodaStore.getState().setSearchQuery('Album 59');
    const { container } = render(<><AlbumsView tracks={many} mode="albums" onModeChange={() => undefined} /><AlbumDetailHost /></>);
    expect(container.querySelectorAll('li[data-album-card]').length).toBe(11); // 59, 590–599
    expect(container.querySelectorAll('ul > li[aria-hidden="true"]').length).toBe(0);
  });
});

