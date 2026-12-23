import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useCodaStore } from '../store/useCodaStore';
import { makeTrack, resetStore } from '../test/fixtures';
import { TrackMenu } from './TrackMenu';

describe('Titelmenü: Zu Playlist hinzufügen', () => {
  it('öffnet den Dialog, findet die Playlist per Suche und legt den Titel dort ab', () => {
    const track = makeTrack('t1', { title: 'Lied' });
    resetStore([track, makeTrack('t2', { title: 'Anderes' })]);
    useCodaStore.getState().createPlaylist('Lokale Liste');
    useCodaStore.getState().createPlaylist('Mix');
    render(<TrackMenu track={track} />);

    fireEvent.click(screen.getByRole('button', { name: 'Weitere Aktionen für Lied' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Zu Playlist hinzufügen' }));

    const dialog = within(screen.getByRole('dialog', { name: 'Zu Playlist hinzufügen' }));
    fireEvent.change(dialog.getByRole('searchbox'), { target: { value: 'lokale' } });
    expect(dialog.queryByRole('button', { name: 'Mix' })).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Lokale Liste' }));

    expect(screen.queryByRole('dialog', { name: 'Zu Playlist hinzufügen' })).toBeNull();
    const list = useCodaStore.getState().playlists.find((p) => p.name === 'Lokale Liste');
    expect(list?.trackIds).toEqual(['t1']);
  });

  const openDialog = (onRowClick = vi.fn()) => {
    const track = makeTrack('t1', { title: 'Lied' });
    resetStore([track]);
    render(
      <div onClick={onRowClick}>
        <TrackMenu track={track} />
      </div>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Weitere Aktionen für Lied' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Zu Playlist hinzufügen' }));
    return { onRowClick, dialog: screen.getByRole('dialog', { name: 'Zu Playlist hinzufügen' }) };
  };

  it('ein Klick auf den Hintergrund schließt nur den Dialog und erreicht die Zeile (Abspielen) nicht', () => {
    const { onRowClick, dialog } = openDialog();
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('fokussiert die Suche; Escape schließt nur diesen Dialog und gibt den Fokus an das Menü zurück', () => {
    const behind = vi.fn();
    document.addEventListener('keydown', behind);
    const { dialog } = openDialog();
    const search = within(dialog).getByRole('searchbox');
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: 'Escape' });
    document.removeEventListener('keydown', behind);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(behind).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Weitere Aktionen für Lied' }));
  });
});
