import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCodaStore } from '../store/useCodaStore';
import { resetStore } from '../test/fixtures';
import { CreateFolderDialog, CreatePlaylistDialog } from './CreateDialogs';

const state = () => useCodaStore.getState();

beforeEach(() => resetStore());

describe('Playlist erstellen', () => {
  it('rendert nichts, solange sie geschlossen ist', () => {
    render(<CreatePlaylistDialog open={false} onClose={() => undefined} onCreated={() => undefined} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('hat Name, Beschreibung und – ohne Ordner – keine Ordner-Auswahl; der Name hat den Fokus', () => {
    render(<CreatePlaylistDialog open onClose={() => undefined} onCreated={() => undefined} />);
    const dialog = screen.getByRole('dialog', { name: 'Playlist erstellen' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Name der neuen Playlist'));
    expect(within(dialog).getByLabelText('Beschreibung (optional)')).toBeTruthy();
    expect(within(dialog).queryByLabelText('Ordner')).toBeNull();
    expect((within(dialog).getByRole('button', { name: 'Playlist erstellen' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('legt die Playlist mit Name und Beschreibung an, schließt und meldet die ID zum Öffnen', () => {
    const onClose = vi.fn();
    const onCreated = vi.fn();
    render(<CreatePlaylistDialog open onClose={onClose} onCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText('Name der neuen Playlist'), { target: { value: '  Abendrunde ' } });
    fireEvent.change(screen.getByLabelText('Beschreibung (optional)'), { target: { value: 'Ruhig' } });
    fireEvent.click(screen.getByRole('button', { name: 'Playlist erstellen' }));
    expect(state().playlists).toHaveLength(1);
    expect(state().playlists[0]).toMatchObject({ name: 'Abendrunde', description: 'Ruhig' });
    expect(state().playlists[0].folderId).toBeUndefined(); // Standard: Wurzel
    expect(onClose).toHaveBeenCalled();
    expect(onCreated).toHaveBeenCalledWith(state().playlists[0].id);
  });

  it('legt die Playlist im gewählten Ordner an', () => {
    const folderId = state().createFolder('Sommer');
    state().createFolder('Winter');
    render(<CreatePlaylistDialog open onClose={() => undefined} onCreated={() => undefined} />);
    const select = screen.getByLabelText('Ordner') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['Kein Ordner (oberste Ebene)', 'Sommer', 'Winter']);
    fireEvent.change(select, { target: { value: folderId } });
    fireEvent.change(screen.getByLabelText('Name der neuen Playlist'), { target: { value: 'Strand' } });
    fireEvent.click(screen.getByRole('button', { name: 'Playlist erstellen' }));
    expect(state().playlists[0].folderId).toBe(folderId);
  });

  it('ein leerer oder nur aus Leerzeichen bestehender Name legt nichts an', () => {
    render(<CreatePlaylistDialog open onClose={() => undefined} onCreated={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Name der neuen Playlist'), { target: { value: '   ' } });
    fireEvent.submit(screen.getByRole('dialog').querySelector('form') as HTMLFormElement);
    expect(state().playlists).toEqual([]);
  });

  it('Escape, Abbrechen, Schließen und Klick auf den Hintergrund schließen ohne anzulegen', () => {
    const onClose = vi.fn();
    const { container } = render(<CreatePlaylistDialog open onClose={onClose} onCreated={() => undefined} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dialog schließen' }));
    fireEvent.mouseDown(container.firstElementChild as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(4);
    expect(state().playlists).toEqual([]);
  });

  it('der Fokus bleibt per Tab im Dialog', () => {
    render(<CreatePlaylistDialog open onClose={() => undefined} onCreated={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Name der neuen Playlist'), { target: { value: 'Mix' } }); // Erstellen aktiv
    const buttons = within(screen.getByRole('dialog')).getAllByRole('button');
    const last = buttons[buttons.length - 1];
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(buttons[0], { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });
});

describe('Ordner erstellen', () => {
  it('legt den Ordner mit getrimmtem Namen an und meldet die ID', () => {
    const onClose = vi.fn();
    const onCreated = vi.fn();
    render(<CreateFolderDialog open onClose={onClose} onCreated={onCreated} />);
    const dialog = screen.getByRole('dialog', { name: 'Ordner erstellen' });
    expect((within(dialog).getByRole('button', { name: 'Ordner erstellen' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Name des neuen Ordners'), { target: { value: '  Sommer ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ordner erstellen' }));
    expect(state().folders.map((f) => f.name)).toEqual(['Sommer']);
    expect(onClose).toHaveBeenCalled();
    expect(onCreated).toHaveBeenCalledWith(state().folders[0].id);
  });

  it('Escape schließt ohne Ordner', () => {
    const onClose = vi.fn();
    render(<CreateFolderDialog open onClose={onClose} onCreated={() => undefined} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(state().folders).toEqual([]);
  });
});
