import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { useModalKeys } from '../hooks/useModalKeys';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { playlistDisplayName } from '../utils/playlistFavorites';
import { groupPlaylistsForPicker } from '../utils/playlistPicker';
import type { PickerGroupKey } from '../utils/playlistPicker';
import { sourceLabel } from '../utils/formatters';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

/**
 * Auswahl einer Playlist für Titel: Suche oben, Gruppen "Eigene Playlists" (Lieblingslieder zuerst) und je Quelle,
 * alphabetisch sortiert, und "Neue Playlist". Bereits enthaltene Titel sind markiert und nicht wählbar.
 */
export function PlaylistPickerList({
  trackIds,
  onPick,
}: {
  trackIds: readonly string[];
  onPick: (playlistId: string, playlistName: string) => void;
}) {
  const t = useT();
  const playlists = useCodaStore((s) => s.playlists);
  const favoritesId = useCodaStore((s) => s.favoritesPlaylistId);
  const createPlaylist = useCodaStore((s) => s.createPlaylist);
  const searchId = useId();
  const newNameId = useId();
  const [query, setQuery] = useState('');
  const [newName, setNewName] = useState('');
  const groups = groupPlaylistsForPicker(playlists, favoritesId, query);

  const groupLabel = (key: PickerGroupKey) =>
    key === 'own' ? t('addMenu.group.own') : sourceLabel(key.slice('source:'.length) as Parameters<typeof sourceLabel>[0]);

  const handleCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newName.trim();
    if (!name) {
      return;
    }
    onPick(createPlaylist(name), name);
    setNewName('');
  };

  return (
    <div className="space-y-2">
      <label htmlFor={searchId} className="sr-only">
        {t('addMenu.search')}
      </label>
      <input
        id={searchId}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t('addMenu.search')}
        autoComplete="off"
        className={`w-full rounded border border-coda-border bg-coda-base px-2 py-1 text-sm text-coda-text placeholder:text-coda-textMuted ${FOCUS_RING}`}
      />
      <div className="max-h-64 overflow-y-auto pr-1">
        {playlists.length === 0 ? <p className="px-2 py-1.5 text-xs text-coda-textMuted">{t('addMenu.none')}</p> : null}
        {playlists.length > 0 && groups.length === 0 ? (
          <p className="px-2 py-1.5 text-xs text-coda-textMuted">{t('addMenu.noMatch')}</p>
        ) : null}
        {groups.map((group) => (
          <section key={group.key} aria-label={groupLabel(group.key)} className="pb-1">
            <h4 className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-coda-textMuted">
              {groupLabel(group.key)}
            </h4>
            <ul>
              {group.playlists.map((playlist) => {
                const included = trackIds.every((id) => playlist.trackIds.includes(id));
                const name = playlistDisplayName(playlist, favoritesId);
                return (
                  <li key={playlist.id}>
                    <button
                      type="button"
                      disabled={included}
                      onClick={() => onPick(playlist.id, name)}
                      className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm text-coda-text hover:bg-coda-base disabled:cursor-default disabled:text-coda-textMuted disabled:hover:bg-transparent ${FOCUS_RING}`}
                    >
                      <span className="truncate">{name}</span>
                      {included ? (
                        <Check className="h-4 w-4 shrink-0 text-coda-accentText" aria-label={t('addMenu.included')} />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <form onSubmit={handleCreate} className="flex gap-1.5 border-t border-coda-border pt-2">
        <label htmlFor={newNameId} className="sr-only">
          {t('addMenu.newLabel')}
        </label>
        <input
          id={newNameId}
          type="text"
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
          placeholder={t('addMenu.newPlaceholder')}
          autoComplete="off"
          className="min-w-0 flex-1 rounded border border-coda-border bg-coda-base px-2 py-1 text-sm text-coda-text placeholder:text-coda-textMuted focus:border-coda-accentText focus:outline-none"
        />
        <button
          type="submit"
          disabled={newName.trim() === ''}
          className={`rounded bg-coda-accent px-2 py-1 text-sm font-medium text-coda-onAccent disabled:opacity-40 ${FOCUS_RING}`}
        >
          {t('addMenu.newButton')}
        </button>
      </form>
    </div>
  );
}

/**
 * Dialog "Zu Playlist hinzufügen" (aus dem Menü eines Titels). Wählt man eine Playlist, werden die Titel dort abgelegt
 * und der Dialog schließt sich. Escape und der Hintergrund schließen ohne Änderung.
 */
export function AddToPlaylistDialog({
  trackIds,
  onClose,
}: {
  trackIds: readonly string[];
  onClose: () => void;
}) {
  const t = useT();
  const addTracksToPlaylist = useCodaStore((s) => s.addTracksToPlaylist);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  // Escape gilt nur diesem Dialog; eine Albumansicht dahinter bleibt offen.
  useModalKeys(dialogRef, onClose);
  // Muss nach `useModalKeys` stehen: das merkt sich vorher den Auslöser für die Rückgabe des Fokus.
  useEffect(() => {
    dialogRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
  }, []);

  return createPortal(
    // Der Dialog liegt im React-Baum unter einer klickbaren Tabellenzeile; auch der Klick auf den Hintergrund darf sie
    // nicht erreichen (er würde den Titel abspielen).
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
      onClick={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm space-y-3 rounded-xl border border-coda-border bg-coda-surface p-5 shadow-card"
      >
        <h2 id={titleId} className="text-lg font-semibold tracking-tight text-coda-text">
          {t('addMenu.add')}
        </h2>
        <PlaylistPickerList
          trackIds={trackIds}
          onPick={(playlistId) => {
            addTracksToPlaylist(playlistId, trackIds);
            onClose();
          }}
        />
      </div>
    </div>,
    document.body,
  );
}
