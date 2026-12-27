import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { wishTracks } from '../hooks/useWish';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { AddToPlaylistMenu } from './AddToPlaylistMenu';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const BUTTON_CLASS = `inline-flex items-center gap-1.5 rounded-lg border border-coda-border px-3 py-1.5 text-sm text-coda-text transition-colors hover:bg-coda-base ${FOCUS_RING}`;

type EditableField = 'album' | 'artist';


export interface BulkActionBarProps {
  selectedIds: readonly string[];
  onClear: () => void;
  /** In einer geöffneten Playlist: ermöglicht „Aus Playlist entfernen“. */
  playlistId?: string;
  /** Klassen für Haftung und Abstand beim Scrollen (Standard: unter der Kopfzeile der Seite). */
  stickyClassName?: string;
}

/** Leiste mit Sammelaktionen für die ausgewählten Titel; bleibt beim Scrollen oben sichtbar. */
export function BulkActionBar({
  selectedIds,
  onClear,
  playlistId,
  stickyClassName = 'sticky top-14 z-30 md:top-2',
}: BulkActionBarProps) {
  const t = useT();
  const updateTracksMetadata = useCodaStore((s) => s.updateTracksMetadata);
  const removeTracksFromPlaylist = useCodaStore((s) => s.removeTracksFromPlaylist);
  const [editing, setEditing] = useState<EditableField | null>(null);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const inputId = useId();
  const count = selectedIds.length;

  useEffect(() => {
    setMessage(null);
  }, [count]);

  const startEditing = (field: EditableField) => {
    setEditing((current) => (current === field ? null : field));
    setDraft('');
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = draft.trim();
    if (editing === null || value === '') {
      return; // leere Eingabe lässt das Feld unverändert
    }
    const changed = updateTracksMetadata(selectedIds, { [editing]: value }, { userEdit: true });
    setMessage(
      changed === 0
        ? t(`bulk.unchanged.${editing}`)
        : t(`bulk.changed.${editing}`, { count: changed }),
    );
    setEditing(null);
    setDraft('');
  };

  return (
    <div
      role="region"
      aria-label={t('bulk.region')}
      className={`${stickyClassName} mt-3 rounded-card border border-coda-border bg-coda-surface px-3 py-2 shadow-card`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm font-medium text-coda-text">{t('bulk.selected', { count })}</span>
        {(['album', 'artist'] as const).map((field) => (
          <button
            key={field}
            type="button"
            aria-expanded={editing === field}
            onClick={() => startEditing(field)}
            className={BUTTON_CLASS}
          >
            {t(`bulk.${field}.button`)}
          </button>
        ))}
        <AddToPlaylistMenu
          trackIds={selectedIds}
          onAdded={(name, added) =>
            setMessage(
              added > 0
                ? t('bulk.added', { tracks: t('count.tracks', { count: added }), name })
                : t('bulk.allPresent', { name }),
            )
          }
        />
        <button
          type="button"
          onClick={() => {
            const ids = new Set(selectedIds);
            wishTracks(useCodaStore.getState().tracks.filter((track) => ids.has(track.id)));
          }}
          className={BUTTON_CLASS}
        >
          {t('wishlist.menu.add')}
        </button>
        {playlistId ? (
          <button
            type="button"
            onClick={() => {
              removeTracksFromPlaylist(playlistId, selectedIds);
              onClear();
            }}
            className={BUTTON_CLASS}
          >
            {t('bulk.removeFromPlaylist')}
          </button>
        ) : null}
        <button type="button" onClick={onClear} className={`${BUTTON_CLASS} ml-auto`}>
          {t('bulk.clear')}
        </button>
      </div>

      {editing ? (
        <form onSubmit={handleSubmit} className="mt-2 flex flex-wrap items-center gap-2">
          <label htmlFor={inputId} className="text-sm text-coda-textMuted">
            {t(`bulk.${editing}.label`)}
          </label>
          <input
            id={inputId}
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t('bulk.placeholder')}
            autoComplete="off"
            autoFocus
            className="min-w-0 flex-1 rounded-lg border border-coda-border bg-coda-base px-3 py-1.5 text-sm text-coda-text placeholder:text-coda-textMuted focus:border-coda-accentText focus:outline-none sm:max-w-xs"
          />
          <button
            type="submit"
            disabled={draft.trim() === ''}
            className={`rounded-lg bg-coda-accent px-3 py-1.5 text-sm font-medium text-coda-onAccent disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`}
          >
            {t('bulk.apply')}
          </button>
        </form>
      ) : null}

      <p role="status" className={message ? 'mt-2 text-xs text-coda-textMuted' : 'sr-only'}>
        {message}
      </p>
    </div>
  );
}
