import { useEffect, useRef, useState } from 'react';
import { Check, FolderInput } from 'lucide-react';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import type { CodaPlaylist } from '../types/music';
import { topLevelFolders, visibleFolderId } from '../utils/playlistFolders';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

export interface MovePlaylistMenuProps {
  playlist: CodaPlaylist;
  /** Mit Beschriftung (Detailansicht) statt nur als Symbol (Listenzeile). */
  labeled?: boolean;
}

/** Popover „In Ordner verschieben“: Wurzel oder einer der vorhandenen Ordner. Ohne Ordner nicht sichtbar. */
export function MovePlaylistMenu({ playlist, labeled = false }: MovePlaylistMenuProps) {
  const t = useT();
  const folders = useCodaStore((s) => s.folders);
  const movePlaylistToFolder = useCodaStore((s) => s.movePlaylistToFolder);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const options = topLevelFolders(folders);
  const currentId = visibleFolderId(playlist, folders);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  if (options.length === 0) {
    return null;
  }

  const moveTo = (folderId: string | null) => {
    movePlaylistToFolder(playlist.id, folderId);
    setOpen(false);
  };

  const choices: { id: string | null; label: string }[] = [
    { id: null, label: t('folders.rootOption') },
    ...options.map((folder) => ({ id: folder.id, label: folder.name })),
  ];

  const trigger = (
    <button
      type="button"
      aria-haspopup="true"
      aria-expanded={open}
      aria-label={t('folders.moveAria', { name: playlist.name })}
      onClick={() => setOpen((value) => !value)}
      className={
        labeled
          ? `inline-flex items-center gap-1.5 rounded-lg border border-coda-border px-3 py-1.5 text-sm text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`
          : `rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`
      }
    >
      <FolderInput className="h-4 w-4" aria-hidden="true" />
      {labeled ? t('folders.move') : null}
    </button>
  );

  return (
    <div ref={rootRef} className="relative shrink-0">
      {labeled ? (
        trigger
      ) : (
        <Tooltip label={t('folders.move')} align="end" suppress={open}>
          {trigger}
        </Tooltip>
      )}
      {open ? (
        <div
          role="group"
          aria-label={t('folders.moveTo')}
          className="absolute right-0 z-20 mt-1 w-56 rounded-lg border border-coda-border bg-coda-surface p-2 shadow-lg"
        >
          <ul className="max-h-48 overflow-y-auto">
            {choices.map(({ id, label }) => {
              const isCurrent = id === currentId;
              return (
                <li key={id ?? 'root'}>
                  <button
                    type="button"
                    disabled={isCurrent}
                    onClick={() => moveTo(id)}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm text-coda-text hover:bg-coda-base disabled:cursor-default disabled:text-coda-textMuted disabled:hover:bg-transparent ${FOCUS_RING}`}
                  >
                    <span className="truncate">{label}</span>
                    {isCurrent ? (
                      <Check className="h-4 w-4 shrink-0 text-coda-accentText" aria-label={t('folders.current')} />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
