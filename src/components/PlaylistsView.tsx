import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, Folder, ListMusic, Pencil, Trash2 } from 'lucide-react';
import { useT } from '../i18n/react';
import { usePlaylistDrop } from '../hooks/usePlaylistDrop';
import { selectPlaylistLayout, useProfileStore } from '../profile/useProfileStore';
import type { PlaylistLayout } from '../profile/profile';
import { useCodaStore } from '../store/useCodaStore';
import type { CodaPlaylist } from '../types/music';
import {
  PLAYLIST_FILTER_STORAGE_KEY,
  filterPlaylists,
  localTrackIdSet,
  parsePlaylistFilter,
  playlistFilterOptions,
  searchPlaylists,
} from '../utils/playlistFilter';
import type { PlaylistFilter } from '../utils/playlistFilter';
import { favoritesFirst } from '../utils/playlistFavorites';
import { playlistCountByFolder, playlistsInFolder, topLevelFolders, visibleFolderId } from '../utils/playlistFolders';
import { DropMessage } from './DropMessage';
import { HorizontalRow, HorizontalRowItem } from './HorizontalRow';
import { MovePlaylistMenu } from './MovePlaylistMenu';
import { PAGE_TITLE_CLASS, PageHeader, PageToolbar, SegmentedToggle } from './PageHeader';
import { PlaylistOriginBadge } from './PlaylistOriginBadge';
import { FavoritesStar, PlaylistTile, usePlaylistName } from './PlaylistTile';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const SECONDARY_BUTTON = `inline-flex items-center gap-1.5 rounded-lg border border-coda-border px-3 py-1.5 text-sm text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`;
const TEXT_INPUT =
  'w-full rounded-lg border border-coda-border bg-coda-surface px-3 py-2 text-sm text-coda-text placeholder:text-coda-textMuted focus:border-coda-accentText focus:outline-none focus-visible:ring-1 focus-visible:ring-coda-accentText sm:max-w-xs';

const LAYOUTS: readonly PlaylistLayout[] = ['grid', 'list'];

/** Name einer Playlist in der Listenansicht (die Lieblingslieder in der aktiven Sprache). */
function PlaylistRowName({ playlist }: { playlist: CodaPlaylist }) {
  const name = usePlaylistName(playlist);
  return <span className="truncate font-medium text-coda-text">{name}</span>;
}

export interface PlaylistsViewProps {
  /** Öffnet die Detailansicht der Playlist (Dialog wie beim Album); `trigger` bekommt beim Schließen den Fokus zurück. */
  onOpenPlaylist: (id: string, trigger?: HTMLElement | null) => void;
  /** Geöffneter Ordner der Übersicht; `null` = Wurzel. Liegt in der App, damit die Navigation ihn zurücksetzen kann. */
  openFolderId: string | null;
  onOpenFolder: (id: string | null) => void;
}

/**
 * Playlists-Übersicht mit lokalen Ordnern (eine Ebene). Die Detailansicht einer Playlist ist der Album-Dialog
 * (`AlbumDetail` im Playlist-Modus), geöffnet über `onOpenPlaylist`. Suche (global,
 * Kopfzeile) und Filter wirken im Ordner auf dessen Playlists; auf der obersten Ebene durchsuchen sie alle
 * Playlists (auch die in Ordnern) und zeigen das Ergebnis als flache Liste. Playlists und Ordner entstehen
 * nur noch über das +-Menü der Kopfzeile.
 */
export function PlaylistsView({ onOpenPlaylist, openFolderId, onOpenFolder }: PlaylistsViewProps) {
  const t = useT();
  const playlists = useCodaStore((s) => s.playlists);
  const folders = useCodaStore((s) => s.folders);
  const tracks = useCodaStore((s) => s.tracks);
  const renameFolder = useCodaStore((s) => s.renameFolder);
  const deleteFolder = useCodaStore((s) => s.deleteFolder);
  const drop = usePlaylistDrop();
  const layout = useProfileStore(selectPlaylistLayout);
  const setLayout = useProfileStore((s) => s.setPlaylistLayout);
  const [selectedFilter, setPlaylistFilter] = useState<PlaylistFilter>(() =>
    parsePlaylistFilter(localStorage.getItem(PLAYLIST_FILTER_STORAGE_KEY)),
  );
  // Die Suche steht global in der Kopfzeile (GlobalSearch, Vorfilter "Playlists") und kommt über den Store.
  const playlistSearch = useCodaStore((s) => s.searchQuery);
  const [isRenamingFolder, setIsRenamingFolder] = useState(false);
  const [folderDraft, setFolderDraft] = useState('');
  const allHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setIsRenamingFolder(false);
  }, [openFolderId]);

  const openFolder = useMemo(
    () => topLevelFolders(folders).find((f) => f.id === openFolderId) ?? null,
    [folders, openFolderId],
  );
  const localTrackIds = useMemo(() => localTrackIdSet(tracks), [tracks]);
  // Chips gibt es nur für vorhandene Playlist-Arten; im Ordner gilt die Ordnerliste, sonst alle Playlists.
  const folderPlaylists = useMemo(
    () => (openFolder ? playlistsInFolder(playlists, folders, openFolder.id) : null),
    [playlists, folders, openFolder],
  );
  const chipBase = folderPlaylists ?? playlists;
  const filterOptions = useMemo(
    () => playlistFilterOptions(chipBase, localTrackIds),
    // `t` ändert sich mit der Sprache; die Beschriftungen kommen aus der aktiven Sprache.
    [chipBase, localTrackIds, t],
  );
  // Wird der gewählte Filter nicht (mehr) angeboten, gilt "Alle".
  const playlistFilter: PlaylistFilter = filterOptions.some((option) => option.filter === selectedFilter)
    ? selectedFilter
    : 'all';
  useEffect(() => {
    localStorage.setItem(PLAYLIST_FILTER_STORAGE_KEY, playlistFilter);
  }, [playlistFilter]);
  const isSearching = playlistSearch.trim() !== '' || playlistFilter !== 'all';
  // Im Ordner gilt die Ordnerliste, auf der obersten Ebene (ohne Suche/Filter) die Wurzelliste;
  // mit aktiver Suche oder aktivem Filter durchsuchen die Chips und die Suche alle Playlists.
  const scope = useMemo<CodaPlaylist[]>(
    () => folderPlaylists ?? (!isSearching ? playlistsInFolder(playlists, folders, null) : playlists),
    [playlists, folders, folderPlaylists, isSearching],
  );
  const favoritesId = useCodaStore((s) => s.favoritesPlaylistId);
  // Die Lieblingslieder-Playlist steht immer oben (auch mit Filter); bei einer Suche bleiben nur Treffer, mit Stern.
  const visiblePlaylists = useMemo(
    () => favoritesFirst(searchPlaylists(filterPlaylists(scope, playlistFilter, localTrackIds), playlistSearch), favoritesId),
    [scope, playlistFilter, localTrackIds, playlistSearch, favoritesId],
  );
  const folderCounts = useMemo(() => playlistCountByFolder(playlists, folders), [playlists, folders]);
  const rootFolders = useMemo(() => topLevelFolders(folders), [folders]);

  const tracksById = useMemo(() => new Map(tracks.map((track) => [track.id, track] as const)), [tracks]);

  const showFolderCards = !openFolder && !isSearching && rootFolders.length > 0;
  const hasAnyPlaylist = playlists.length > 0;
  // Die Reihe zeigt die Playlists der aktuellen Ebene (Wurzel oder Ordner); bei Suche oder Filter gibt es nur die Liste.
  const showPlaylistRow = !isSearching && visiblePlaylists.length > 0;

  const handleRenameFolder = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (openFolder && folderDraft.trim() !== '') {
      renameFolder(openFolder.id, folderDraft);
      setIsRenamingFolder(false);
    }
  };

  const handleDeleteFolder = () => {
    if (openFolder && window.confirm(t('folders.confirmDelete', { name: openFolder.name }))) {
      deleteFolder(openFolder.id);
      onOpenFolder(null);
    }
  };

  const emptyText = openFolder ? t('folders.empty') : t('playlists.none');
  const showControls = hasAnyPlaylist && !(openFolder && scope.length === 0);
  const filterChips = (
    <div role="group" aria-label={t('playlists.filterGroup')} className="flex flex-wrap gap-2">
      {filterOptions.map(({ filter, label, count }) => {
        const active = filter === playlistFilter;
        return (
          <button
            key={filter}
            type="button"
            aria-pressed={active}
            onClick={() => setPlaylistFilter(filter)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors ${
              active
                ? 'border-coda-accentText bg-coda-accent text-coda-onAccent'
                : 'border-coda-border text-coda-textMuted hover:text-coda-text'
            } ${FOCUS_RING}`}
          >
            {label}
            <span className="text-xs tabular-nums opacity-70">{count}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <section aria-labelledby="playlists-heading">
      {openFolder ? (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => onOpenFolder(null)}
            className={`inline-flex items-center gap-1.5 rounded text-sm text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t('common.back')}
          </button>
          <nav aria-label={t('folders.breadcrumb')}>
            <ol className="flex flex-wrap items-center gap-1.5 text-sm text-coda-textMuted">
              <li>
                <button
                  type="button"
                  onClick={() => onOpenFolder(null)}
                  className={`rounded hover:text-coda-text ${FOCUS_RING}`}
                >
                  {t('folders.root')}
                </button>
              </li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="text-coda-text">
                {openFolder.name}
              </li>
            </ol>
          </nav>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="playlists-heading" className={PAGE_TITLE_CLASS}>
              {openFolder.name}
            </h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setFolderDraft(openFolder.name);
                  setIsRenamingFolder(true);
                }}
                className={SECONDARY_BUTTON}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                {t('folders.rename')}
              </button>
              <button type="button" onClick={handleDeleteFolder} className={SECONDARY_BUTTON}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {t('folders.delete')}
              </button>
            </div>
          </div>
          {isRenamingFolder ? (
            <form onSubmit={handleRenameFolder} className="flex flex-col gap-2 sm:flex-row">
              <label htmlFor="rename-folder-name" className="sr-only">
                {t('folders.renameLabel')}
              </label>
              <input
                id="rename-folder-name"
                type="text"
                value={folderDraft}
                onChange={(event) => setFolderDraft(event.target.value)}
                autoComplete="off"
                autoFocus
                className={TEXT_INPUT}
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={folderDraft.trim() === ''}
                  className={`rounded-lg bg-coda-accent px-4 py-2 text-sm font-medium text-coda-onAccent disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`}
                >
                  {t('common.save')}
                </button>
                <button type="button" onClick={() => setIsRenamingFolder(false)} className={SECONDARY_BUTTON}>
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          ) : null}
        </div>
      ) : (
        <PageHeader headingId="playlists-heading" title={t('playlists.heading')} subtitle={t('playlists.intro')} />
      )}
      {/* Dieselbe Zeile wie in Kollektion und Künstler: links die Filter (Quellen-Tags), rechtsbündig Kacheln | Liste. */}
      <PageToolbar
        filters={showControls ? filterChips : null}
        actions={
          showControls ? (
            <SegmentedToggle
              label={t('playlists.layout.group')}
              value={layout}
              options={LAYOUTS.map((id) => ({
                id,
                label: t(id === 'grid' ? 'playlists.layout.grid' : 'playlists.layout.list'),
              }))}
              onChange={setLayout}
            />
          ) : null
        }
      />
      <DropMessage message={drop.message} />

      {showFolderCards ? (
        <HorizontalRow className="mt-6" title={t('folders.group')} listLabel={t('folders.group')}>
          {rootFolders.map((folder) => (
            <HorizontalRowItem key={folder.id} size="compact">
              <button
                type="button"
                aria-label={t('folders.open', { name: folder.name })}
                onClick={() => onOpenFolder(folder.id)}
                className={`flex h-full w-full flex-col items-start gap-3 rounded-card border border-coda-border bg-coda-surface p-4 text-left transition-colors hover:border-coda-accentText ${FOCUS_RING}`}
              >
                <Folder className="h-6 w-6 shrink-0 text-coda-textMuted" aria-hidden="true" />
                <span className="min-w-0 max-w-full">
                  <span className="block truncate font-medium text-coda-text">{folder.name}</span>
                  <span className="mt-0.5 block text-xs text-coda-textMuted">
                    {t('folders.playlists', { count: folderCounts.get(folder.id) ?? 0 })}
                  </span>
                </span>
              </button>
            </HorizontalRowItem>
          ))}
        </HorizontalRow>
      ) : null}

      {showPlaylistRow ? (
        <HorizontalRow
          className="mt-6"
          title={t('playlists.row.title')}
          listLabel={t('playlists.row.list')}
          showAll={{
            label: t('home.showAll.playlists'),
            onClick: () => {
              const heading = allHeadingRef.current;
              heading?.scrollIntoView?.({ block: 'start' });
              heading?.focus({ preventScroll: true });
            },
          }}
        >
          {visiblePlaylists.map((playlist) => (
            <HorizontalRowItem key={playlist.id} {...drop.bind(playlist)}>
              <PlaylistTile
                playlist={playlist}
                tracks={playlist.trackIds.flatMap((id) => {
                  const track = tracksById.get(id);
                  return track ? [track] : [];
                })}
                isDropTarget={drop.overId === playlist.id}
                onOpen={(trigger) => onOpenPlaylist(playlist.id, trigger)}
              />
            </HorizontalRowItem>
          ))}
        </HorizontalRow>
      ) : null}

      {!hasAnyPlaylist || (openFolder && scope.length === 0) ? (
        <p className="mt-10 text-center text-sm text-coda-textMuted">{emptyText}</p>
      ) : (
        <>
          {visiblePlaylists.length === 0 && (isSearching || openFolder) ? (
            <p className="mt-10 text-center text-sm text-coda-textMuted">{t('playlists.noMatch')}</p>
          ) : null}
          {showPlaylistRow ? (
            <h3
              ref={allHeadingRef}
              tabIndex={-1}
              className="mt-8 text-xl font-semibold tracking-tight text-coda-text outline-none"
            >
              {t('playlists.all')}
            </h3>
          ) : null}
          {layout === 'grid' ? (
            <ul
              aria-label={t('playlists.all')}
              className="mt-4 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
            >
              {visiblePlaylists.map((playlist) => (
                <li key={playlist.id} {...drop.bind(playlist)}>
                  <PlaylistTile
                    playlist={playlist}
                    tracks={playlist.trackIds.flatMap((id) => {
                      const track = tracksById.get(id);
                      return track ? [track] : [];
                    })}
                    isDropTarget={drop.overId === playlist.id}
                    onOpen={(trigger) => onOpenPlaylist(playlist.id, trigger)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <ul className="mt-4 divide-y divide-coda-border border-y border-coda-border">
              {visiblePlaylists.map((playlist) => {
                const folderId = visibleFolderId(playlist, folders);
                const folderName = folderId ? rootFolders.find((f) => f.id === folderId)?.name : undefined;
                return (
                  <li
                    key={playlist.id}
                    {...drop.bind(playlist)}
                    className={`flex items-center gap-1 ${
                      drop.overId === playlist.id ? 'bg-coda-surface ring-2 ring-inset ring-coda-accentText' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(event) => onOpenPlaylist(playlist.id, event.currentTarget)}
                      className={`flex min-w-0 flex-1 items-start gap-4 px-2 py-4 text-left transition-colors hover:bg-coda-surface ${FOCUS_RING}`}
                    >
                      <ListMusic className="mt-0.5 h-5 w-5 shrink-0 text-coda-textMuted" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <FavoritesStar playlistId={playlist.id} />
                          <PlaylistRowName playlist={playlist} />
                          <PlaylistOriginBadge origin={playlist.origin} />
                          {folderName && !openFolder ? (
                            <span className="inline-flex shrink-0 items-center gap-1 text-xs text-coda-textMuted">
                              <Folder className="h-3 w-3" aria-hidden="true" />
                              {folderName}
                            </span>
                          ) : null}
                        </span>
                        {playlist.description ? (
                          <span className="mt-0.5 block text-sm text-coda-textMuted">{playlist.description}</span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-sm tabular-nums text-coda-textMuted">
                        {t('count.tracks', { count: playlist.trackIds.length })}
                      </span>
                    </button>
                    <MovePlaylistMenu playlist={playlist} />
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
