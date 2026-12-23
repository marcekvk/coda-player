import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useCodaStore } from '../store/useCodaStore';
import { useNavStore } from '../store/useNavStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { albumKey } from '../utils/albums';
import { artistKey } from '../utils/artists';
import { AlbumDetailHost } from './AlbumDetail';
import { ArtistLink } from './ArtistLink';
import { PlayerBar } from './PlayerBar';

const nav = () => useNavStore.getState();
const lena = () => artistKey({ artist: 'Lena Marrow' });

describe('ArtistLink', () => {
  it('öffnet die Künstlerseite des Namens über den globalen Store', () => {
    render(<ArtistLink name="Lena Marrow" />);
    fireEvent.click(screen.getByRole('button', { name: 'Künstler Lena Marrow öffnen' }));
    expect(nav().artistRequest?.key).toBe(lena());
  });

  it('ohne Namen wird nichts angezeigt', () => {
    const { container } = render(<ArtistLink name="  " />);
    expect(container.innerHTML).toBe('');
  });

  it('stopPropagation verhindert, dass der Klick die umgebende Zeile erreicht', () => {
    const rowClick = vi.fn();
    render(
      <div onClick={rowClick}>
        <ArtistLink name="Lena Marrow" stopPropagation />
      </div>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Künstler Lena Marrow öffnen' }));
    expect(rowClick).not.toHaveBeenCalled();
  });

  it('eine offene Albumansicht schließt sich, wenn der Künstler geöffnet wird', () => {
    const song = makeTrack('n1', { title: 'Lied', album: 'Nachtfahrt', artist: 'Lena Marrow' });
    resetStore([song]);
    nav().openAlbum(albumKey(song), null);
    render(
      <>
        <ArtistLink name="Lena Marrow" />
        <AlbumDetailHost />
      </>,
    );
    expect(screen.getByRole('dialog', { name: 'Nachtfahrt' })).toBeTruthy();
    // Der Link steht vor der Albumansicht im DOM (Portal am Ende), die Albumansicht hat ihren eigenen.
    fireEvent.click(screen.getAllByRole('button', { name: 'Künstler Lena Marrow öffnen' })[0]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(nav().artistRequest?.key).toBe(lena());
  });

  it('die Playerleiste führt vom Künstlernamen zur Künstlerseite', () => {
    const song = makeTrack('n2', { title: 'Lied', album: 'Nachtfahrt', artist: 'Lena Marrow' });
    resetStore([song]);
    useCodaStore.getState().play(song, ['n2']);
    render(<PlayerBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Künstler Lena Marrow öffnen' }));
    expect(nav().artistRequest?.key).toBe(lena());
  });
});
