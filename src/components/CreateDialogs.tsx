import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { X } from 'lucide-react';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { topLevelFolders } from '../utils/playlistFolders';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
export const INPUT_CLASS =
  'w-full rounded-lg border border-coda-border bg-coda-base px-3 py-2 text-sm text-coda-text placeholder:text-coda-textMuted focus:border-coda-accentText focus:outline-none focus-visible:ring-1 focus-visible:ring-coda-accentText';
export const LABEL_CLASS = 'mb-1 block text-sm text-coda-textMuted';
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface FormDialogProps {
  heading: string;
  onClose: () => void;
  children: ReactNode;
  /** Breitere Maske für Formulare mit vielen Feldern (Plattensammlung). */
  wide?: boolean;
}

/** Kleine modale Maske: Escape und Klick auf den Hintergrund schließen, Tab bleibt im Dialog, der Fokus kehrt zurück. */
export function FormDialog({ heading, onClose, children, wide = false }: FormDialogProps) {
  const t = useT();
  const headingId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<Element | null>(typeof document === 'undefined' ? null : document.activeElement);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Ein Dialog darüber (z. B. "Audiodateien hinzufügen") schließt sich selbst, nicht diese Maske.
        if (dialogRef.current?.querySelector('[role="dialog"]')) {
          return;
        }
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) {
        return;
      }
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) {
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    const target = previouslyFocused.current;
    return () => {
      if (target instanceof HTMLElement && target.isConnected) {
        target.focus();
      }
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overflow-x-hidden bg-coda-scrim/60 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className={`my-auto w-full min-w-0 rounded-xl border border-coda-border bg-coda-surface p-6 ${wide ? 'max-w-2xl' : 'max-w-md'}`}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id={headingId} className="text-lg font-semibold tracking-tight text-coda-text">
            {heading}
          </h2>
          <Tooltip label={t('common.closeDialog')} align="end" placement="bottom">
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.closeDialog')}
              className={`rounded p-1 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
        {children}
      </div>
    </div>
  );
}

export function FormActions({ submitLabel, disabled, onCancel }: { submitLabel: string; disabled: boolean; onCancel: () => void }) {
  const t = useT();
  return (
    <div className="flex justify-end gap-2 pt-2">
      <button
        type="button"
        onClick={onCancel}
        className={`rounded-lg border border-coda-border px-4 py-2 text-sm text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
      >
        {t('common.cancel')}
      </button>
      <button
        type="submit"
        disabled={disabled}
        className={`rounded-lg bg-coda-accent px-4 py-2 text-sm font-medium text-coda-onAccent transition-colors hover:bg-coda-accentHover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-coda-accent ${FOCUS_RING}`}
      >
        {submitLabel}
      </button>
    </div>
  );
}

export interface CreatePlaylistDialogProps {
  open: boolean;
  onClose: () => void;
  /** Nach dem Anlegen: die App öffnet die neue Playlist. */
  onCreated: (playlistId: string) => void;
}

function CreatePlaylistForm({ onClose, onCreated }: Omit<CreatePlaylistDialogProps, 'open'>) {
  const t = useT();
  const baseId = useId();
  const folders = useCodaStore((s) => s.folders);
  const createPlaylist = useCodaStore((s) => s.createPlaylist);
  const movePlaylistToFolder = useCodaStore((s) => s.movePlaylistToFolder);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [folderId, setFolderId] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const rootFolders = topLevelFolders(folders);

  useEffect(() => nameRef.current?.focus(), []);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim() === '') {
      return;
    }
    const id = createPlaylist(name, description);
    if (folderId) {
      movePlaylistToFolder(id, folderId);
    }
    onClose();
    onCreated(id);
  };

  return (
    <FormDialog heading={t('createPlaylist.heading')} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
        <div>
          <label htmlFor={`${baseId}-name`} className={LABEL_CLASS}>
            {t('playlists.newName')}
          </label>
          <input
            ref={nameRef}
            id={`${baseId}-name`}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label htmlFor={`${baseId}-description`} className={LABEL_CLASS}>
            {t('createPlaylist.description')}
          </label>
          <input
            id={`${baseId}-description`}
            type="text"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            autoComplete="off"
            className={INPUT_CLASS}
          />
        </div>
        {rootFolders.length > 0 ? (
          <div>
            <label htmlFor={`${baseId}-folder`} className={LABEL_CLASS}>
              {t('createPlaylist.folder')}
            </label>
            <select
              id={`${baseId}-folder`}
              value={folderId}
              onChange={(event) => setFolderId(event.target.value)}
              className={INPUT_CLASS}
            >
              <option value="">{t('createPlaylist.folderRoot')}</option>
              {rootFolders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <FormActions submitLabel={t('playlists.create')} disabled={name.trim() === ''} onCancel={onClose} />
      </form>
    </FormDialog>
  );
}

/** Maske "Playlist erstellen": Name, optionale Beschreibung, Ordner (Standard: oberste Ebene). */
export function CreatePlaylistDialog({ open, onClose, onCreated }: CreatePlaylistDialogProps) {
  return open ? <CreatePlaylistForm onClose={onClose} onCreated={onCreated} /> : null;
}

export interface CreateFolderDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: (folderId: string) => void;
}

function CreateFolderForm({ onClose, onCreated }: Omit<CreateFolderDialogProps, 'open'>) {
  const t = useT();
  const baseId = useId();
  const createFolder = useCodaStore((s) => s.createFolder);
  const [name, setName] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => nameRef.current?.focus(), []);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const id = createFolder(name);
    if (id) {
      onClose();
      onCreated(id);
    }
  };

  return (
    <FormDialog heading={t('createFolder.heading')} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
        <div>
          <label htmlFor={`${baseId}-name`} className={LABEL_CLASS}>
            {t('folders.nameLabel')}
          </label>
          <input
            ref={nameRef}
            id={`${baseId}-name`}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
            className={INPUT_CLASS}
          />
        </div>
        <FormActions submitLabel={t('folders.create')} disabled={name.trim() === ''} onCancel={onClose} />
      </form>
    </FormDialog>
  );
}

/** Maske "Ordner erstellen": nur der Name. */
export function CreateFolderDialog({ open, onClose, onCreated }: CreateFolderDialogProps) {
  return open ? <CreateFolderForm onClose={onClose} onCreated={onCreated} /> : null;
}
