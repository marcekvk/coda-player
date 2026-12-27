import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Check, FileDown, FolderInput, ImagePlus, Pencil, RotateCcw, Trash2, ExternalLink, ShoppingBag } from 'lucide-react';
import { checkCoverFile, deletePlaylistCover, resizeCoverImage, savePlaylistCover } from '../adapters/recordCovers';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import type { CodaPlaylist } from '../types/music';
import { isLocalCoverRef } from '../adapters/localCovers';
import { topLevelFolders, visibleFolderId } from '../utils/playlistFolders';
import { FormActions, FormDialog, INPUT_CLASS, LABEL_CLASS } from './CreateDialogs';
import { CoverImage } from './CoverImage';
import { PopupMenu } from './PopupMenu';
import type { PopupMenuItem } from './PopupMenu';
import { openInTidalWithNotice } from '../tidal/openInTidal';
import type { TidalTarget } from '../tidal/openInTidal';
import { originLabel } from './PlaylistOriginBadge';
import { useBlobUrl } from './RecordCoverField';

/** Bausteine der Playlist-Detailansicht (Modus des Album-Dialogs, siehe `AlbumDetail`). */

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const SMALL_BUTTON = `inline-flex items-center gap-1.5 rounded-lg border border-coda-border px-3 py-1.5 text-sm text-coda-text transition-colors hover:bg-coda-base disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`;

/** Löschen mit Rückfrage; entfernt auch ein eigenes Cover. Gibt zurück, ob gelöscht wurde. Die Titel bleiben in der Kollektion. */
export function useDeletePlaylist(): (playlist: Pick<CodaPlaylist, 'id' | 'name'>) => boolean {
  const t = useT();
  const removePlaylist = useCodaStore((s) => s.removePlaylist);
  return (playlist) => {
    if (!window.confirm(t('playlists.confirmDelete', { name: playlist.name }))) {
      return false;
    }
    removePlaylist(playlist.id);
    void deletePlaylistCover(playlist.id);
    return true;
  };
}

export interface PlaylistMenuProps {
  /** Name für die Anzeige (die Lieblingslieder in der aktiven Sprache). */
  name: string;
  onEdit: (options: { cover: boolean }) => void;
  onMove: () => void;
  onDelete: () => void;
  onExport: () => void;
  onWish: () => void;
  /** Gesetzt bei aus Tidal gespiegelten Playlists: "In Tidal öffnen". */
  tidalTarget?: TidalTarget | null;
  buttonClassName: string;
  className?: string;
}

/** Drei-Punkte-Menü der Playlist: Bearbeiten, Cover ändern, In Ordner verschieben (nur mit Ordnern) und Löschen (mit Rückfrage durch den Aufrufer). */
export function PlaylistMenu({ name, onEdit, onMove, onDelete, onExport, onWish, tidalTarget, buttonClassName, className }: PlaylistMenuProps) {
  const t = useT();
  const hasFolders = useCodaStore((s) => topLevelFolders(s.folders).length > 0);
  const items: PopupMenuItem[] = [
    {
      id: 'edit',
      label: t('playlists.menu.edit'),
      icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => onEdit({ cover: false }),
    },
    {
      id: 'cover',
      label: t('playlists.menu.cover'),
      icon: <ImagePlus className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => onEdit({ cover: true }),
    },
    ...(hasFolders
      ? [
          {
            id: 'move',
            label: t('folders.move'),
            icon: <FolderInput className="h-4 w-4" aria-hidden="true" />,
            onSelect: onMove,
          },
        ]
      : []),
    ...(tidalTarget
      ? [
          {
            id: 'tidal',
            label: t('tidal.openInApp'),
            icon: <ExternalLink className="h-4 w-4" aria-hidden="true" />,
            onSelect: () => openInTidalWithNotice(tidalTarget),
          },
        ]
      : []),
    {
      id: 'wish',
      label: t('wishlist.playlistAdd'),
      icon: <ShoppingBag className="h-4 w-4" aria-hidden="true" />,
      onSelect: onWish,
    },
    {
      id: 'export',
      label: t('playlistsCsv.export'),
      icon: <FileDown className="h-4 w-4" aria-hidden="true" />,
      onSelect: onExport,
    },
    {
      id: 'delete',
      label: t('common.delete'),
      icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
      onSelect: onDelete,
    },
  ];
  return (
    <PopupMenu
      buttonLabel={t('playlists.menu', { name })}
      tooltip={t('trackMenu.tooltip')}
      items={items}
      buttonClassName={buttonClassName}
      {...(className !== undefined ? { className } : {})}
    />
  );
}

/** Kleine Maske "In Ordner verschieben" (Menüpunkt der Detailansicht): Wurzel oder einer der Ordner; der aktuelle ist gesperrt. */
export function MovePlaylistDialog({ playlist, onClose }: { playlist: CodaPlaylist; onClose: () => void }) {
  const t = useT();
  const folders = useCodaStore((s) => s.folders);
  const movePlaylistToFolder = useCodaStore((s) => s.movePlaylistToFolder);
  const currentId = visibleFolderId(playlist, folders);
  const choices: { id: string | null; label: string }[] = [
    { id: null, label: t('folders.rootOption') },
    ...topLevelFolders(folders).map((folder) => ({ id: folder.id, label: folder.name })),
  ];
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
  }, []);
  return (
    <FormDialog heading={t('folders.move')} onClose={onClose}>
      <ul ref={listRef} aria-label={t('folders.moveTo')} className="mt-4 max-h-64 overflow-y-auto">
        {choices.map(({ id, label }) => {
          const isCurrent = id === currentId;
          return (
            <li key={id ?? 'root'}>
              <button
                type="button"
                disabled={isCurrent}
                onClick={() => {
                  movePlaylistToFolder(playlist.id, id);
                  onClose();
                }}
                className={`flex w-full items-center justify-between gap-2 rounded px-2 py-2 text-left text-sm text-coda-text hover:bg-coda-base disabled:cursor-default disabled:text-coda-textMuted disabled:hover:bg-transparent ${FOCUS_RING}`}
              >
                <span className="truncate">{label}</span>
                {isCurrent ? <Check className="h-4 w-4 shrink-0 text-coda-accentText" aria-label={t('folders.current')} /> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </FormDialog>
  );
}

export interface PlaylistEditDialogProps {
  playlist: CodaPlaylist;
  /** `cover`: der Fokus startet beim Cover-Knopf (Menü "Cover ändern"), sonst beim Namen. */
  initialFocus?: 'cover';
  onClose: () => void;
}

/**
 * Maske "Playlist bearbeiten": Name (Pflicht), Beschreibung und Cover. Das Cover wird hochgeladen (JPG/PNG, höchstens 5 MB,
 * auf 600 px verkleinert; Blob in IndexedDB, im Store nur der Verweis `coda-cover:<Playlist-ID>#<Version>`) und gilt dann als
 * eigenes: der Sync überschreibt es nicht. "Sync-Cover wiederherstellen" (bzw. "Eigenes Cover entfernen") nimmt es zurück.
 * Neues Cover und Zurücksetzen wirken erst mit "Speichern".
 */
export function PlaylistEditDialog({ playlist, initialFocus, onClose }: PlaylistEditDialogProps) {
  const t = useT();
  const baseId = useId();
  const renamePlaylist = useCodaStore((s) => s.renamePlaylist);
  const setPlaylistCover = useCodaStore((s) => s.setPlaylistCover);
  const clearPlaylistCover = useCodaStore((s) => s.clearPlaylistCover);
  const [name, setName] = useState(playlist.name);
  const [description, setDescription] = useState(playlist.description ?? '');
  const [staged, setStaged] = useState<Blob | null>(null);
  const [reset, setReset] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const coverButtonRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stagedUrl = useBlobUrl(staged);

  useEffect(() => {
    if (initialFocus === 'cover') {
      coverButtonRef.current?.focus();
    } else {
      nameRef.current?.focus();
    }
    // Nur beim Öffnen.
  }, []);

  const source = originLabel(playlist.origin);
  const hasOwn = playlist.customCover === true;
  const canRestoreSync = hasOwn && Boolean(playlist.syncCoverUrl);
  // Was nach dem Speichern gelten würde: neues Bild, sonst (bei Zurücksetzen) das Cover des Dienstes, sonst das jetzige.
  const shownSrc = staged ? stagedUrl : reset ? (playlist.syncCoverUrl ?? '') : (playlist.coverUrl ?? '');
  const showsOwn = staged !== null || (hasOwn && !reset);

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setError(null);
    const problem = checkCoverFile(file);
    if (problem) {
      setError(t(problem === 'type' ? 'records.cover.err.type' : 'records.cover.err.size'));
      return;
    }
    try {
      setStaged(await resizeCoverImage(file));
      setReset(false);
    } catch {
      setError(t('records.cover.err.read'));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || name.trim() === '') {
      return;
    }
    renamePlaylist(playlist.id, name, description);
    setSaving(true);
    try {
      if (staged) {
        // Das Bild liegt in IndexedDB (Schlüssel = Playlist-ID); im Store steht nur der Verweis.
        setPlaylistCover(playlist.id, await savePlaylistCover(playlist.id, staged));
      } else if (reset) {
        clearPlaylistCover(playlist.id);
        if (playlist.coverUrl && isLocalCoverRef(playlist.coverUrl)) {
          await deletePlaylistCover(playlist.id);
        }
      }
    } catch {
      // Name und Beschreibung sind gespeichert; nur das Cover ließ sich nicht ablegen.
      setSaving(false);
      setError(t('playlists.cover.err.save'));
      return;
    }
    onClose();
  };

  return (
    <FormDialog heading={t('playlists.editForm')} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate aria-label={t('playlists.editForm')} className="mt-4 space-y-4">
        <div>
          <label htmlFor={`${baseId}-name`} className={LABEL_CLASS}>
            {t('playlists.editName')}
          </label>
          <input
            id={`${baseId}-name`}
            ref={nameRef}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label htmlFor={`${baseId}-description`} className={LABEL_CLASS}>
            {t('playlists.editDescription')}
          </label>
          <input
            id={`${baseId}-description`}
            type="text"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={t('playlists.editDescriptionPlaceholder')}
            autoComplete="off"
            className={INPUT_CLASS}
          />
        </div>

        <fieldset className="rounded-lg border border-coda-border p-3">
          <legend className="px-1 text-sm text-coda-textMuted">{t('playlists.cover.heading')}</legend>
          <div className="flex items-start gap-4">
            <CoverImage src={shownSrc} alt="" className="h-24 w-24 rounded-lg" seed={playlist.id} />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap gap-2">
                <button ref={coverButtonRef} type="button" onClick={() => fileRef.current?.click()} className={SMALL_BUTTON}>
                  <ImagePlus className="h-4 w-4" aria-hidden="true" />
                  {t('playlists.cover.change')}
                </button>
                {(hasOwn || staged) && !reset ? (
                  <button
                    type="button"
                    onClick={() => {
                      setStaged(null);
                      // Ein Cover, das noch nicht gespeichert war, wird nur verworfen.
                      setReset(hasOwn);
                    }}
                    className={SMALL_BUTTON}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    {canRestoreSync ? t('playlists.cover.restoreSync') : t('playlists.cover.remove')}
                  </button>
                ) : null}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png"
                  className="hidden"
                  aria-label={t('records.cover.fileLabel')}
                  data-testid="playlist-cover-input"
                  onChange={handleFile}
                />
              </div>
              <p className="text-xs text-coda-textMuted">
                {staged
                  ? t('playlists.cover.pending')
                  : reset
                    ? t('playlists.cover.pendingReset')
                    : showsOwn
                      ? t('playlists.cover.custom')
                      : playlist.coverUrl && source
                        ? t('playlists.cover.fromSource', { source })
                        : playlist.coverUrl
                          ? ''
                          : t('playlists.cover.mosaic')}
              </p>
              {error ? (
                <p role="alert" className="text-xs text-coda-textMuted">
                  {error}
                </p>
              ) : null}
            </div>
          </div>
        </fieldset>

        <FormActions submitLabel={t('common.save')} disabled={name.trim() === '' || saving} onCancel={onClose} />
      </form>
    </FormDialog>
  );
}
