import { useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, ListEnd, Pencil } from 'lucide-react';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { openInTidalWithNotice, tidalTrackTarget } from '../tidal/openInTidal';
import { playsInCoda } from '../tidal/playable';
import type { CodaTrack } from '../types/music';
import { AddToPlaylistMenu } from './AddToPlaylistMenu';
import { EditMetadataDialog } from './EditMetadataDialog';
import { LikeButton } from './LikeButton';
import { TrackWishButton } from './WishButton';
import { Tooltip } from './Tooltip';
import { TrackMenu } from './TrackMenu';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const CONFIRM_MS = 1200;
/** Der Warteschlangen-Knopf entfällt unter `sm`; dort steht "Zur Warteschlange" im Titelmenü. */
export const NARROW_HIDDEN = 'hidden sm:inline-flex';

/** Hängt den Titel an die Warteschlange an und bestätigt kurz mit einem Haken. Läuft er nur in Tidal, steht hier der Weg dorthin. */
export function QueueButton({ track, className }: { track: CodaTrack; className?: string }) {
  const t = useT();
  const addToQueue = useCodaStore((s) => s.addToQueue);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    if (!added) {
      return;
    }
    const timer = setTimeout(() => setAdded(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [added]);

  if (!playsInCoda(track)) {
    const target = tidalTrackTarget(track);
    return target ? (
      <Tooltip label={t('tidal.openInApp')} align="end" className={className}>
        <button
          type="button"
          aria-label={t('tidal.openAria', { title: track.title })}
          onClick={(event) => {
            event.stopPropagation();
            openInTidalWithNotice(target);
          }}
          className={`rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
        >
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
        </button>
      </Tooltip>
    ) : null;
  }

  return (
    <Tooltip label={t('row.queue')} align="end" className={className}>
      <button
        type="button"
        aria-label={t('row.queueAria', { title: track.title })}
        onClick={(event) => {
          event.stopPropagation();
          addToQueue(track.id);
          setAdded(true);
        }}
        className={`rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
      >
        {added ? (
          <Check className="h-4 w-4 text-coda-accentText" aria-hidden="true" />
        ) : (
          <ListEnd className="h-4 w-4" aria-hidden="true" />
        )}
        <span role="status" className="sr-only">
          {added ? t('row.queueAdded') : ''}
        </span>
      </button>
    </Tooltip>
  );
}

/** Öffnet den Dialog „Metadaten bearbeiten“ für den Titel. */
export function EditMetadataButton({ track }: { track: CodaTrack }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Tooltip label={t('row.editMeta')} align="end" suppress={open}>
        <button
          ref={buttonRef}
          type="button"
          aria-haspopup="dialog"
          aria-label={t('row.editMetaAria', { title: track.title })}
          onClick={(event) => {
            event.stopPropagation();
            setOpen(true);
          }}
          className={`rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </button>
      </Tooltip>
      {open ? (
        <EditMetadataDialog
          track={track}
          onClose={() => {
            setOpen(false);
            buttonRef.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}

/** Standardaktionen einer Tabellenzeile. */
export function TrackRowActions({ track }: { track: CodaTrack }) {
  return (
    <>
      <LikeButton track={track} />
      <QueueButton track={track} className={NARROW_HIDDEN} />
      <EditMetadataButton track={track} />
      <AddToPlaylistMenu track={track} />
      <TrackWishButton track={track} />
      <TrackMenu track={track} queueFallback />
    </>
  );
}
