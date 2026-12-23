import { useMemo, useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { useTrackSelection } from '../hooks/useTrackSelection';
import { VIRTUALIZE_MIN_ROWS, useWindowedRows } from '../hooks/useWindowedRows';
import { useSourceFilter } from '../hooks/useSourceFilter';
import { useT } from '../i18n/react';
import { filterTracks, useCodaStore } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';
import { filterTracksBySource } from '../utils/sourceFilters';
import { getTrackDragData, hasTrackDragData, setTrackDragData } from '../utils/trackDrag';
import { useAlbumDetail } from './AlbumDetail';
import { BulkActionBar } from './BulkActionBar';
import { PAGE_SUBTITLE_CLASS, PageHeader, PageToolbar } from './PageHeader';
import { SourceFilterChips } from './SourceFilterChips';
import { SourceFilterEmpty, SourceFilterNotice } from './SourceFilterNotice';
import { TrackRow } from './TrackRow';
import type { DropPosition, TrackRowHandlers } from './TrackRow';

// Wie bisher von hier erreichbar.
export { CoverImage, coverGradient } from './CoverImage';

export interface TrackToolbarProps {
  title: string;
  subtitle?: string;
  /** Rechtsbündig in der Zeile der Quellen-Tags, z. B. der Umschalter Alben | Titel der Kollektion. */
  actions?: ReactNode;
  /** Überschrift als Abschnitt (h3, kleiner) statt als Seitentitel (h2). */
  section?: boolean;
  /** Ohne Quellen-Chips (die Ansicht zeigt sie selbst, z. B. die Künstlerseite für Alben und Titel). */
  hideFilter?: boolean;
  /** Weitere Filter-Chips direkt hinter den Quellen-Chips (z. B. "Lieblingsalben" im Albenmodus der Kollektion). */
  extraFilters?: ReactNode;
}

/**
 * Überschrift, Quellenfilter und (rechtsbündig in derselben Zeile) die Aktionen der Ansicht. Die Suche steht
 * nicht mehr hier, sondern global in der Kopfzeile (GlobalSearch); sie wirkt über `searchQuery` im Store. Der
 * Quellenfilter liegt ebenfalls im Store und gilt für alle Listen; Chips gibt es nur für hinzugefügte Quellen
 * (siehe useSourceFilter). Die Zeile (`PageToolbar`) steht in Alben- und Titelmodus an derselben Stelle.
 */
export function TrackToolbar({ title, subtitle, actions, section = false, hideFilter = false, extraFilters }: TrackToolbarProps) {
  return (
    <>
      {section ? (
        <div className="min-w-0">
          <h3 className="truncate text-xl font-semibold tracking-tight text-coda-text">{title}</h3>
          {subtitle ? <p className={PAGE_SUBTITLE_CLASS}>{subtitle}</p> : null}
        </div>
      ) : (
        <PageHeader title={title} subtitle={subtitle} />
      )}
      {hideFilter && !actions ? null : (
        <PageToolbar
          filters={
            hideFilter ? null : extraFilters ? (
              <div className="flex flex-wrap items-center gap-2">
                <SourceFilterChips className="" />
                {extraFilters}
              </div>
            ) : undefined
          }
          actions={actions}
        />
      )}
    </>
  );
}

export interface TrackTableProps {
  tracks: CodaTrack[];
  title: string;
  subtitle?: string;
  emptyText?: string;
  /** Aktionen am Zeilenende; Standard ist „Zu Playlist hinzufügen“. */
  rowActions?: (track: CodaTrack) => ReactNode;
  /** Zusätzliche Bedienelemente unter der Überschrift. */
  headerActions?: ReactNode;
  /**
   * Gesetzt, wenn die Tabelle den Inhalt einer geöffneten Playlist zeigt: dann sind „Aus Playlist
   * entfernen“ in der Sammelleiste und das Umsortieren per Drag verfügbar.
   */
  playlistId?: string;
  /** Überschrift als Abschnitt (h3, kleiner) statt als Seitentitel. */
  section?: boolean;
  /** Ohne Überschrift und Quellenfilter (die Ansicht zeigt sie selbst, z. B. die Kollektion "Alle"). */
  hideToolbar?: boolean;
  /** Mit Überschrift, aber ohne Quellen-Chips (der Filter gilt trotzdem; die Ansicht zeigt die Chips selbst). */
  hideFilter?: boolean;
  /** Breitere Aktionsspalte für Zeilen mit einem zusätzlichen Knopf (Playlist: "Aus Playlist entfernen"). */
  wideActions?: boolean;
}

/** Feste Zeilenhöhe (py-2 + 40-px-Cover + 1 px Rahmen) für das Windowing der Titelliste. */
export const TRACK_ROW_HEIGHT = 57;
const COLUMN_COUNT = 8;

export function TrackTable({
  tracks,
  title,
  subtitle,
  emptyText,
  rowActions,
  headerActions,
  playlistId,
  section = false,
  hideToolbar = false,
  hideFilter = false,
  wideActions = false,
}: TrackTableProps) {
  const t = useT();
  const searchQuery = useCodaStore((s) => s.searchQuery);
  const { effective: sourceFilter } = useSourceFilter();
  const currentTrackId = useCodaStore((s) => s.currentTrack?.id ?? null);
  const isPlaying = useCodaStore((s) => s.isPlaying);
  // Bewusst kein `progressSec`-Abo: der Fortschritt tickt alle 250 ms und würde die ganze Liste
  // neu rendern. Die wenigen Stellen, die ihn brauchen, lesen ihn beim Klick per getState().
  const albumDetail = useAlbumDetail();

  const visibleTracks = useMemo(
    () => filterTracks(tracks, searchQuery, sourceFilter),
    [tracks, searchQuery, sourceFilter],
  );
  const visibleIds = useMemo(() => visibleTracks.map((track) => track.id), [visibleTracks]);
  const selection = useTrackSelection(visibleIds);
  const [dropMarker, setDropMarker] = useState<{ id: string; position: DropPosition } | null>(null);

  const virtualized = visibleTracks.length >= VIRTUALIZE_MIN_ROWS;
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const { start, end } = useWindowedRows({
    count: visibleTracks.length,
    rowHeight: TRACK_ROW_HEIGHT,
    enabled: virtualized,
    anchorRef: bodyRef,
  });

  // Die Handler der Zeilen sind über Renders hinweg identisch (Zeilen sind `memo`); sie lesen
  // den jeweils aktuellen Stand aus dieser Referenz bzw. aus dem Store.
  const latest = useRef({ visibleIds, selection, albumDetail, playlistId, dropMarker });
  latest.current = { visibleIds, selection, albumDetail, playlistId, dropMarker };

  const handlers = useMemo<TrackRowHandlers>(
    () => ({
      onPlay: (track) => {
        const store = useCodaStore.getState();
        const isCurrent = store.currentTrack?.id === track.id;
        if (isCurrent && store.isPlaying) {
          store.togglePlay(); // pausieren
          return;
        }
        if (isCurrent && store.currentTrack && store.currentTrack.durationSec > 0 && store.progressSec >= store.currentTrack.durationSec) {
          store.seek(0); // am Ende startet ein Klick von vorn
        }
        // Die sichtbare Liste (Suche/Filter angewandt) ist der Kontext für "Weiter" und "Zurück".
        // Derselbe Titel behält seinen Fortschritt, bekommt aber den aktuellen Kontext.
        store.play(track, latest.current.visibleIds);
      },
      onToggleSelect: (id, shiftKey) => latest.current.selection.toggle(id, shiftKey),
      onDragStart: (event, track) => {
        // Ein Titel aus der Auswahl zieht die ganze Auswahl mit, jeder andere nur sich selbst.
        const { selection: sel } = latest.current;
        const ids = sel.isSelected(track.id) ? sel.selectedIds : [track.id];
        setTrackDragData(event.dataTransfer, ids);
        event.dataTransfer.effectAllowed = 'copyMove';
      },
      onDragOver: (event: DragEvent<HTMLTableRowElement>, track) => {
        if (!latest.current.playlistId || !hasTrackDragData(event.dataTransfer)) {
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const rect = event.currentTarget.getBoundingClientRect();
        const position: DropPosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
        setDropMarker((prev) =>
          prev?.id === track.id && prev.position === position ? prev : { id: track.id, position },
        );
      },
      onDrop: (event, track) => {
        const { dropMarker: marker, playlistId: listId } = latest.current;
        setDropMarker(null);
        if (!listId || !hasTrackDragData(event.dataTransfer)) {
          return;
        }
        event.preventDefault();
        const store = useCodaStore.getState();
        const order = store.playlists.find((p) => p.id === listId)?.trackIds ?? [];
        const index = order.indexOf(track.id);
        const position = marker?.id === track.id ? marker.position : 'after';
        if (index !== -1) {
          store.moveTracksInPlaylist(
            listId,
            getTrackDragData(event.dataTransfer),
            position === 'before' ? index : index + 1,
          );
        }
      },
      onDragEnd: () => setDropMarker(null),
      onOpenAlbum: (key, trigger) => latest.current.albumDetail.open(key, trigger),
      onSelectSource: (trackId, source) => useCodaStore.getState().setActiveSource(trackId, source),
    }),
    [],
  );

  const emptyMessage =
    tracks.length === 0 ? (emptyText ?? t('tracks.none')) : t('tracks.none');
  // Der Quellenfilter allein leert die Liste: statt einer scheinbar leeren Liste ein Hinweis mit Rücksetzen.
  const sourceHits = useMemo(
    () => (sourceFilter === 'all' ? tracks.length : filterTracksBySource(tracks, sourceFilter).length),
    [tracks, sourceFilter],
  );
  const emptiedByFilter = sourceFilter !== 'all' && tracks.length > 0 && sourceHits === 0;
  // In einer geöffneten Playlist kürzt der Filter die Liste, ohne dass es auffällt: kleiner Hinweis mit "Alle anzeigen".
  const showNotice = Boolean(playlistId) && sourceFilter !== 'all' && sourceHits > 0 && sourceHits < tracks.length;

  return (
    <section aria-label={title}>
      {hideToolbar ? null : <TrackToolbar title={title} subtitle={subtitle} actions={headerActions} section={section} hideFilter={hideFilter} />}

      {showNotice ? <SourceFilterNotice filter={sourceFilter} /> : null}

      {selection.selectedIds.length > 0 ? (
        <BulkActionBar
          selectedIds={selection.selectedIds}
          onClear={selection.clear}
          playlistId={playlistId}
        />
      ) : null}

      {visibleTracks.length === 0 ? (
        emptiedByFilter ? (
          <SourceFilterEmpty filter={sourceFilter} />
        ) : (
          <p className="mt-10 text-center text-sm text-coda-textMuted">{emptyMessage}</p>
        )
      ) : (
        <div className="mt-4 @container">
          <table
            className="w-full table-fixed border-collapse text-left text-sm"
            aria-rowcount={virtualized ? visibleTracks.length + 1 : undefined}
            style={virtualized ? { overflowAnchor: 'none' } : undefined}
          >
            <thead>
              <tr className="border-b border-coda-border text-xs uppercase tracking-wider text-coda-textMuted">
                <th scope="col" className="w-10 py-2 pl-2 pr-1 font-medium">
                  <input
                    type="checkbox"
                    aria-label={t('tracks.selectAll')}
                    checked={selection.allSelected}
                    ref={(el) => {
                      if (el) {
                        el.indeterminate = selection.selectedIds.length > 0 && !selection.allSelected;
                      }
                    }}
                    onChange={() => (selection.allSelected ? selection.clear() : selection.selectAll())}
                    className="h-4 w-4 cursor-pointer accent-coda-accentText"
                  />
                </th>
                <th scope="col" className="w-14 py-2 pl-2 pr-3 font-medium">
                  <span className="sr-only">{t('tracks.col.cover')}</span>
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  {t('tracks.col.title')}
                </th>
                <th scope="col" className="hidden w-1/6 px-2 py-2 font-medium @[640px]:table-cell">
                  {t('tracks.col.artist')}
                </th>
                <th scope="col" className="hidden w-1/6 px-2 py-2 font-medium @[900px]:table-cell">
                  {t('tracks.col.album')}
                </th>
                <th
                  scope="col"
                  className="hidden w-16 px-2 py-2 text-right font-medium @[520px]:table-cell"
                >
                  {t('tracks.col.duration')}
                </th>
                <th scope="col" className="hidden w-36 px-2 py-2 font-medium @[900px]:table-cell @[1100px]:w-48">
                  {t('tracks.col.sources')}
                </th>
                <th scope="col" className={`px-1 py-2 ${wideActions ? 'w-40 sm:w-48' : 'w-32 sm:w-40'}`}>
                  <span className="sr-only">{t('tracks.col.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody
              ref={bodyRef}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setDropMarker(null);
                }
              }}
            >
              {virtualized && start > 0 ? (
                <tr aria-hidden="true" style={{ height: start * TRACK_ROW_HEIGHT }}>
                  <td colSpan={COLUMN_COUNT} className="p-0" />
                </tr>
              ) : null}
              {visibleTracks.slice(start, end).map((track, offset) => {
                const isCurrent = currentTrackId === track.id;
                return (
                  <TrackRow
                    key={track.id}
                    track={track}
                    isCurrent={isCurrent}
                    showPause={isCurrent && isPlaying}
                    isSelected={selection.isSelected(track.id)}
                    dropPosition={dropMarker?.id === track.id ? dropMarker.position : undefined}
                    rowActions={rowActions}
                    handlers={handlers}
                    rowHeight={virtualized ? TRACK_ROW_HEIGHT : undefined}
                    ariaRowIndex={virtualized ? start + offset + 2 : undefined}
                  />
                );
              })}
              {virtualized && end < visibleTracks.length ? (
                <tr aria-hidden="true" style={{ height: (visibleTracks.length - end) * TRACK_ROW_HEIGHT }}>
                  <td colSpan={COLUMN_COUNT} className="p-0" />
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
