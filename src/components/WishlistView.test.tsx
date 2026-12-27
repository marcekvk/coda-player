import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildBackup, parseBackup, serializeBackup } from '../store/backup';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { groupTracksByAlbum } from '../utils/albums';
import { wishTracks } from '../hooks/useWish';
import { sanitizeWishlist } from '../utils/wishlist';
import { AlbumCard } from './AlbumCard';
import { BulkActionBar } from './BulkActionBar';
import { TrackRowActions } from './TrackRowActions';
import { WishlistView } from './WishlistView';

const { save } = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('../utils/saveTextFile', () => ({ saveTextFile: save }));

const state = () => useCodaStore.getState();
const wish = { artist: 'AC/DC', album: 'Live & Loud', year: 1992 };

beforeEach(() => {
  save.mockReset().mockResolvedValue(true);
  resetStore();
});

describe('Wunschliste', () => {
  it('nimmt ein Album von Hand auf, aber nicht doppelt', () => {
    render(<WishlistView />);
    const add = screen.getByRole('button', { name: 'Hinzufügen' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    const fill = (artist: string, album: string) => {
      fireEvent.change(screen.getByLabelText('Künstler'), { target: { value: artist } });
      fireEvent.change(screen.getByLabelText('Album'), { target: { value: album } });
      fireEvent.click(add);
    };
    fill('Adele', '25');
    fill('adele', '25');
    expect(state().wishlist).toHaveLength(1);
    expect(within(screen.getByRole('list', { name: /^Alben/ })).getByText('25')).toBeTruthy();
  });

  it('verlinkt die Shopsuche mit kodierter Anfrage und entfernt Einträge', () => {
    state().addWish(wish);
    render(<WishlistView />);
    const link = screen.getByRole('link', { name: 'Live & Loud bei Bandcamp suchen' }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('https://bandcamp.com/search?q=AC%2FDC%20Live%20%26%20Loud&item_type=a');
    fireEvent.click(screen.getByRole('button', { name: 'Live & Loud von der Wunschliste nehmen' }));
    expect(state().wishlist).toEqual([]);
  });

  it('zeigt, ob es das Album als Datei gibt; ein Streaming-Album zählt nicht', () => {
    state().addWish(wish);
    const track = makeTrack('t', { artist: wish.artist, album: wish.album, sources: ['tidal'], activeSource: 'tidal' });
    useCodaStore.setState({ tracks: [track] });
    const { unmount } = render(<WishlistView />);
    expect(screen.queryByText('Als Datei vorhanden')).toBeNull();
    unmount();
    useCodaStore.setState({ tracks: [{ ...track, sources: ['local'], activeSource: 'local' }] });
    render(<WishlistView />);
    expect(screen.getByText('Als Datei vorhanden')).toBeTruthy();
  });

  it('exportiert als CSV', () => {
    state().addWish(wish);
    render(<WishlistView />);
    fireEvent.click(screen.getByRole('button', { name: 'Als CSV exportieren' }));
    expect(save.mock.calls[0][1]).toContain('AC/DC;;Live & Loud;1992;');
  });

  it('das Albummenü setzt ein Album darauf und nimmt es wieder herunter', () => {
    const [group] = groupTracksByAlbum([makeTrack('a', { artist: 'Adele', album: '25', coverUrl: 'https://img.test/a.jpg' })]);
    render(<AlbumCard group={group} onOpen={() => undefined} />);
    const choose = (name: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'Weitere Aktionen für Album 25' }));
      fireEvent.click(screen.getByRole('menuitem', { name }));
    };
    choose('Auf die Wunschliste');
    expect(state().wishlist[0]).toMatchObject({ artist: 'Adele', album: '25', coverUrl: 'https://img.test/a.jpg' });
    choose('Von der Wunschliste nehmen');
    expect(state().wishlist).toEqual([]);
  });

  it('steht im Backup; ungültige Einträge fallen beim Laden weg', () => {
    state().addWish(wish);
    const parsed = parseBackup(serializeBackup(buildBackup()));
    expect(parsed.ok && parsed.state.wishlist).toMatchObject([wish]);
    expect(sanitizeWishlist([null, { id: 'x' }, { id: 'y', artist: 'A', album: 'B', coverUrl: 'javascript:1' }])).toEqual([
      { id: 'y', artist: 'A', album: 'B', addedAt: '' },
    ]);
    expect(sanitizeWishlist(undefined)).toEqual([]);
  });
});

describe('Titel auf der Wunschliste', () => {
  const stream = (id: string, title = id) => makeTrack(id, { title, artist: 'Lena', album: 'Mix', sources: ['spotify'], activeSource: 'spotify' });

  it('der Knopf in der Titelzeile schaltet um; Album und Titel gleichen Namens sind verschiedene Wünsche', () => {
    state().addWish({ artist: 'Lena', album: 'Nacht' });
    render(<TrackRowActions track={stream('t', 'Nacht')} />);
    const button = screen.getByRole('button', { name: 'Nacht auf die Wunschliste setzen' });
    fireEvent.click(button);
    expect(state().wishlist).toHaveLength(2);
    expect(state().wishlist[0]).toMatchObject({ title: 'Nacht', artist: 'Lena', album: 'Mix' });
    fireEvent.click(button);
    expect(state().wishlist).toHaveLength(1);
    expect(state().wishlist[0].title).toBeUndefined();
  });

  it('eine Playlist bringt nur Titel mit, die es nicht als Datei gibt, auch wenn die Datei ein eigener Titel ist', () => {
    const [a, b] = [stream('a', 'Eins'), stream('b', 'Zwei')];
    useCodaStore.setState({ tracks: [a, b, makeTrack('datei', { title: 'EINS', artist: 'lena' })] });
    wishTracks([a, b, b]);
    expect(state().wishlist.map((wish) => wish.title)).toEqual(['Zwei']);
    wishTracks([a, b]);
    expect(state().wishlist).toHaveLength(1);
  });

  it('fragt bei vielen Titeln nach und behält die Reihenfolge', () => {
    const many = Array.from({ length: 12 }, (_, i) => stream(`t${i}`));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    wishTracks(many);
    expect(state().wishlist).toEqual([]);
    wishTracks(many);
    expect(state().wishlist.map((wish) => wish.title)).toEqual(many.map((track) => track.title));
    render(<WishlistView />);
    fireEvent.click(screen.getByRole('button', { name: 'Alle entfernen' }));
    expect(state().wishlist).toEqual([]);
    confirm.mockRestore();
  });

  it('die Auswahl lässt sich übernehmen; die Shopsuche sucht nach dem Titel', () => {
    const track = stream('a', 'Eins');
    useCodaStore.setState({ tracks: [track] });
    const { unmount } = render(<BulkActionBar selectedIds={['a']} onClear={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Auf die Wunschliste' }));
    unmount();
    render(<WishlistView />);
    expect(screen.getByRole('link', { name: 'Eins bei Bandcamp suchen' }).getAttribute('href')).toBe('https://bandcamp.com/search?q=Lena%20Eins&item_type=t');
  });
});
