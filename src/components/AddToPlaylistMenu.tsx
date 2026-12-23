import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { ListPlus } from 'lucide-react';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';
import { PlaylistPickerList } from './PlaylistPickerList';
import { Tooltip } from './Tooltip';

const MENU_HEIGHT_PX = 380;
const PLAYER_BAR_PX = 90;
const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

export type AddToPlaylistMenuProps = (
  | { track: CodaTrack }
  /** Sammelaktion: alle Titel der Auswahl; der Auslöser ist ein beschrifteter Button statt des Symbols. */
  | { trackIds: readonly string[] }
) & {
  /** Wird nach dem Hinzufügen mit Playlist-Name und Zahl der neu aufgenommenen Titel aufgerufen. */
  onAdded?: (playlistName: string, addedCount: number) => void;
  /** Klassen des Auslösers der Sammelaktion (Standard: kleiner Rahmenbutton). */
  buttonClassName?: string;
  /** Sammelaktion als reiner Symbolknopf (Tooltip und `aria-label` "Zu Playlist hinzufügen") statt des beschrifteten Buttons. */
  iconOnly?: boolean;
};

/** Kleines Popover: Titel (einer oder die Auswahl) zu bestehender oder neuer Playlist hinzufügen. */
export function AddToPlaylistMenu(props: AddToPlaylistMenuProps) {
  const t = useT();
  const { onAdded, buttonClassName, iconOnly = false } = props;
  const single = 'track' in props ? props.track : null;
  const trackIds = 'track' in props ? [props.track.id] : props.trackIds;
  const addTracksToPlaylist = useCodaStore((s) => s.addTracksToPlaylist);
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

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

  const addTo = (playlistId: string, playlistName: string) => {
    const added = addTracksToPlaylist(playlistId, trackIds);
    onAdded?.(playlistName, added);
    setOpen(false);
  };

  const toggle = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (!open) {
      // Das Menü ist ca. 280 px hoch; unten verdeckt die feste Player-Leiste (ca. 90 px) den Platz.
      const rect = event.currentTarget.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom - PLAYER_BAR_PX;
      setOpenUp(spaceBelow < MENU_HEIGHT_PX && rect.top > spaceBelow);
    }
    setOpen((v) => !v);
  };

  return (
    <div ref={rootRef} className="relative" onClick={(event) => event.stopPropagation()}>
      {single ? (
        <Tooltip label={t('addMenu.add')} align="end" suppress={open}>
          <button
            type="button"
            aria-haspopup="true"
            aria-expanded={open}
            aria-label={t('addMenu.addAria', { title: single.title })}
            onClick={toggle}
            className={`rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
          >
            <ListPlus className="h-4 w-4" aria-hidden="true" />
          </button>
        </Tooltip>
      ) : iconOnly ? (
        <Tooltip label={t('addMenu.add')} suppress={open}>
          <button
            type="button"
            aria-haspopup="true"
            aria-expanded={open}
            aria-label={t('addMenu.add')}
            onClick={toggle}
            className={`${buttonClassName ?? 'rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-text'} ${FOCUS_RING}`}
          >
            <ListPlus className="h-4 w-4" aria-hidden="true" />
          </button>
        </Tooltip>
      ) : (
        <button
          type="button"
          aria-haspopup="true"
          aria-expanded={open}
          onClick={toggle}
          className={`${buttonClassName ?? 'inline-flex items-center gap-1.5 rounded-lg border border-coda-border px-3 py-1.5 text-sm text-coda-text transition-colors hover:bg-coda-base'} ${FOCUS_RING}`}
        >
          <ListPlus className="h-4 w-4" aria-hidden="true" />
          {t('addMenu.add')}
        </button>
      )}

      {open ? (
        <div
          role="group"
          aria-label={t('addMenu.choose')}
          className={`absolute ${single ? 'right-0' : 'left-0'} z-20 w-72 rounded-lg ${openUp ? 'bottom-full mb-1' : 'mt-1'} border border-coda-border bg-coda-surface p-2 shadow-lg`}
        >
          <PlaylistPickerList trackIds={trackIds} onPick={(id, name) => addTo(id, name)} />
        </div>
      ) : null}
    </div>
  );
}
