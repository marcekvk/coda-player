import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { groupTracksByAlbumCached } from '../utils/albums';
import { CoverImage } from './CoverImage';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

export interface ShelfPickerProps {
  open: boolean;
  onClose: () => void;
}

/** Dialog, um Alben ins Regal zu legen oder wieder herauszunehmen. Escape und Klick daneben schließen. */
export function ShelfPicker({ open, onClose }: ShelfPickerProps) {
  if (!open) {
    return null;
  }
  return <ShelfPickerDialog onClose={onClose} />;
}

function ShelfPickerDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const tracks = useCodaStore((s) => s.tracks);
  const shelfKeys = useCodaStore((s) => s.shelfAlbumKeys);
  const addToShelf = useCodaStore((s) => s.addToShelf);
  const removeFromShelf = useCodaStore((s) => s.removeFromShelf);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const onShelf = useMemo(() => new Set(shelfKeys), [shelfKeys]);

  const groups = useMemo(() => groupTracksByAlbumCached(tracks).filter((group) => !group.isNoAlbum), [tracks]);
  const needle = query.trim().toLocaleLowerCase();
  const visible = needle
    ? groups.filter((group) => `${group.title} ${group.artist}`.toLocaleLowerCase().includes(needle))
    : groups;

  useEffect(() => {
    inputRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-coda-base/70 p-4 pt-24" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseDown={(event) => event.stopPropagation()}
        className="flex max-h-[70vh] w-full max-w-lg flex-col rounded-xl border border-coda-border bg-coda-surface p-5 shadow-pop"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-lg font-semibold tracking-tight text-coda-text">
            {t('discover.picker.title')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('discover.picker.close')}
            className={`rounded p-1 text-coda-textMuted hover:text-coda-text ${FOCUS_RING}`}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('discover.picker.search')}
          aria-label={t('discover.picker.search')}
          autoComplete="off"
          className={`mt-4 w-full rounded-lg border border-coda-border bg-coda-base px-3 py-2 text-sm text-coda-text placeholder:text-coda-textMuted ${FOCUS_RING}`}
        />
        {visible.length === 0 ? (
          <p className="mt-4 text-sm text-coda-textMuted">{t('discover.picker.none')}</p>
        ) : (
          <ul className="mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
            {visible.map((group) => {
              const active = onShelf.has(group.key);
              return (
                <li key={group.key}>
                  <button
                    type="button"
                    aria-pressed={active}
                    aria-label={t('discover.picker.toggle', { title: group.title })}
                    onClick={() => (active ? removeFromShelf(group.key) : addToShelf(group.key))}
                    className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-coda-raised ${FOCUS_RING} ${
                      active ? 'bg-coda-raised' : ''
                    }`}
                  >
                    <CoverImage src={group.coverUrl} alt="" className="h-10 w-10 shrink-0 rounded" seed={group.key} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-coda-text">{group.title}</span>
                      <span className="block truncate text-xs text-coda-textMuted">{group.artist}</span>
                    </span>
                    <span className={`shrink-0 text-xs ${active ? 'text-coda-accentText' : 'text-coda-textMuted'}`}>
                      {active ? '✓' : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
