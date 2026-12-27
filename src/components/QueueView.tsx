import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent, ReactNode } from 'react';
import { ArrowDown, ArrowUp, GripVertical, ListPlus, ListX, Shuffle, X } from 'lucide-react';
import { useSourceFilter } from '../hooks/useSourceFilter';
import { useTrackSelection } from '../hooks/useTrackSelection';
import { useFormat, useT } from '../i18n/react';
import { filterTracks, useCodaStore } from '../store/useCodaStore';
import { announce } from '../store/useNoticeStore';
import { useNavStore } from '../store/useNavStore';
import type { CodaTrack } from '../types/music';
import { albumKey } from '../utils/albums';
import { formatDuration, sourceFilterLabel } from '../utils/formatters';
import { dropTargetIndex } from '../utils/homeSelection';
import type { DropPosition } from '../utils/homeSelection';
import { PLAY_HISTORY_LIMIT, uniqueHistoryTrackIds } from '../utils/playHistory';
import { DEFAULT_QUEUE_FILL_SIZE, QUEUE_FILL_SIZES, pickFillTrackIds } from '../utils/queueFill';
import type { QueueFillSize } from '../utils/queueFill';
import { newSeed } from '../utils/sample';
import { hasTrackDragData, setTrackDragData } from '../utils/trackDrag';
import { ArtistLink } from './ArtistLink';
import { LikeButton } from './LikeButton';
import { PageHeader, PageToolbar, SegmentedToggle } from './PageHeader';
import { AddToPlaylistMenu } from './AddToPlaylistMenu';
import { QueueButton } from './TrackRowActions';
import { CoverImage } from './TrackTable';
import { playsInCoda } from '../tidal/playable';
import { PlayGlyph } from './TidalPlayback';
import { Tooltip } from './Tooltip';
import { TrackMenu } from './TrackMenu';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const PILL_BUTTON = `inline-flex items-center gap-2 rounded-full border border-coda-border bg-coda-surface px-3.5 py-1.5 text-sm text-coda-text transition-colors duration-coda hover:bg-coda-raised ${FOCUS_RING}`;

type QueueTab = 'queue' | 'history';
const TABS = ['queue', 'history'] as const satisfies readonly QueueTab[];

function TrackLine({
  track,
  children,
  leading,
  meta,
}: {
  track: CodaTrack;
  children?: ReactNode;
  /** Vor dem Cover (z. B. Auswahlfeld). */
  leading?: ReactNode;
  /** Statt der Dauer, z. B. der Zeitpunkt des Abspielens im Verlauf. */
  meta?: string;
}) {
  const t = useT();
  const openAlbum = useNavStore((s) => s.openAlbum);
  return (
    <div className="flex items-center gap-3 py-2">
      {leading}
      {/* Cover öffnet das Album, der Künstlername die Künstlerseite – von der Warteschlange aus. */}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={t('albums.open', { title: track.album.trim() || track.title })}
        onClick={(event) => openAlbum(albumKey(track), event.currentTarget)}
        className={`shrink-0 rounded-lg ${FOCUS_RING}`}
      >
        <CoverImage src={track.coverUrl} alt="" className="h-10 w-10" seed={track.id} />
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-coda-text">{track.title}</p>
        <p className="truncate text-xs text-coda-textMuted">
          <ArtistLink name={track.artist} stopPropagation />
        </p>
      </div>
      <span className="hidden whitespace-nowrap text-sm tabular-nums text-coda-textMuted sm:inline">
        {meta ?? formatDuration(track.durationSec)}
      </span>
      {children}
    </div>
  );
}

/** "Zufällig füllen": N zufällige Titel aus der Kollektion hinten an die Warteschlange (Quellenfilter wahlweise beachtet). */
function FillControls() {
  const t = useT();
  const { effective: sourceFilter } = useSourceFilter();
  const [count, setCount] = useState<QueueFillSize>(DEFAULT_QUEUE_FILL_SIZE);
  const [respectFilter, setRespectFilter] = useState(true);
  const [message, setMessage] = useState('');
  const checkboxId = useId();

  const fill = () => {
    const state = useCodaStore.getState();
    // Doppelte vermeiden (immer): nichts, was schon in der Warteschlange steht oder gerade läuft.
    const exclude = new Set(state.queue);
    if (state.currentTrack) {
      exclude.add(state.currentTrack.id);
    }
    const ids = pickFillTrackIds({
      tracks: state.tracks,
      count,
      exclude,
      sourceFilter: respectFilter ? sourceFilter : 'all',
      seed: newSeed(),
    });
    const added = state.appendToQueue(ids);
    setMessage(added > 0 ? t('queue.fill.done', { count: added }) : t('queue.fill.none'));
  };

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <button type="button" onClick={fill} className={PILL_BUTTON}>
        <Shuffle className="h-4 w-4" aria-hidden="true" />
        {t('queue.fill.button')}
      </button>
      <SegmentedToggle
        label={t('queue.fill.countGroup')}
        value={String(count)}
        options={QUEUE_FILL_SIZES.map((size) => ({ id: String(size), label: String(size) }))}
        onChange={(value) => setCount(Number(value) as QueueFillSize)}
      />
      <label htmlFor={checkboxId} className="inline-flex cursor-pointer items-center gap-2 text-sm text-coda-textMuted">
        <input
          id={checkboxId}
          type="checkbox"
          checked={respectFilter}
          onChange={(event) => setRespectFilter(event.target.checked)}
          className="h-4 w-4 cursor-pointer accent-coda-accentText"
        />
        <span>
          {t('queue.fill.useFilter')}
          <span className="ml-1 text-xs">
            ({sourceFilter === 'all' ? t('queue.fill.filterAll') : t('queue.fill.filterCurrent', { source: sourceFilterLabel(sourceFilter) })})
          </span>
        </span>
      </label>
      <p role="status" className={message ? 'basis-full text-xs text-coda-textMuted' : 'sr-only'}>
        {message}
      </p>
    </div>
  );
}

/** Einfügemarke wie bei den Playlist-Zeilen (Titeltabelle): Linie über bzw. unter der Zeile. */
const DROP_MARK = 'data-[drop=before]:[box-shadow:inset_0_2px_0_0_theme(colors.coda.accent)] data-[drop=after]:[box-shadow:inset_0_-2px_0_0_theme(colors.coda.accent)]';
const MOVE_BUTTON = `rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-text disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-coda-textMuted ${FOCUS_RING}`;

interface QueueEntry {
  track: CodaTrack;
  /** Position in der echten Warteschlange (nicht in der durch die Suche gekürzten Anzeige). */
  index: number;
}

/** Womit der Fokus nach dem Verschieben auf die bewegte Zeile zurückgesetzt wird. */
type FocusTarget = 'row' | 'up' | 'down';

/**
 * Titel der Warteschlange mit Umsortieren: Ziehen mit der Maus (Griff links, Einfügemarke), die Knöpfe "Nach oben" und
 * "Nach unten" (Tastatur, Touch) und Alt + Pfeil hoch/runter auf einer fokussierten Zeile. Alt + Pfeil links/rechts
 * gehört der Verlaufs-Navigation (`useNavigationHistory`) und bleibt unberührt. Nicht virtualisiert: die Zeilen sind
 * leicht und die Liste wächst nur durch manuelles Einreihen bzw. "Zufällig füllen" (höchstens einige Hundert).
 * Wirkt die Suche, bezieht sich "oben/unten" auf die sichtbaren Nachbarn.
 */
function QueueList({ shown, count }: { shown: QueueEntry[]; count: number }) {
  const t = useT();
  const play = useCodaStore((s) => s.play);
  const removeFromQueue = useCodaStore((s) => s.removeFromQueue);
  const moveInQueue = useCodaStore((s) => s.moveInQueue);
  const queue = useCodaStore((s) => s.queue);
  const hintId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  /** Quellposition des laufenden Ziehens; nur dann nimmt die Liste Ablagen an (nicht für Titel aus der Tabelle). */
  const dragFrom = useRef<number | null>(null);
  const pendingFocus = useRef<{ index: number; target: FocusTarget } | null>(null);
  const [marker, setMarker] = useState<{ index: number; position: DropPosition } | null>(null);
  const [status, setStatus] = useState('');

  // Fokus bleibt auf der bewegten Zeile: nach dem Rendern mit der neuen Reihenfolge dorthin zurück (Knopf, sonst Zeile).
  useLayoutEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) {
      return;
    }
    pendingFocus.current = null;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-queue-index="${pending.index}"]`);
    if (!row) {
      return;
    }
    const button = pending.target === 'row' ? null : row.querySelector<HTMLButtonElement>(`[data-move="${pending.target}"]`);
    (button && !button.disabled ? button : row).focus();
  }, [queue]);

  const move = (entry: QueueEntry, toIndex: number, focus: FocusTarget) => {
    if (toIndex === entry.index) {
      return;
    }
    pendingFocus.current = { index: toIndex, target: focus };
    moveInQueue(entry.index, toIndex);
    setStatus(t('queue.moved', { title: entry.track.title, position: toIndex + 1, count }));
  };

  const positionAt = (event: DragEvent<HTMLElement>): DropPosition => {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>, position: number) => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) {
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
      return;
    }
    // Ereignisse aus Menüs (Portal) gehören nicht zur Zeile.
    if (!event.currentTarget.contains(event.target as Node)) {
      return;
    }
    event.preventDefault();
    const neighbour = shown[position + (event.key === 'ArrowUp' ? -1 : 1)];
    if (neighbour) {
      move(shown[position], neighbour.index, 'row');
    }
  };

  // Ohne Wirkung (auf sich selbst oder an die eigene Stelle) zeigt die Zeile keine Einfügemarke.
  const markerFor = (index: number) => (marker?.index === index ? marker.position : undefined);

  return (
    <>
      <p id={hintId} className="sr-only">{t('queue.reorder.hint')}</p>
      <p role="status" className="sr-only">{status}</p>
      <ul
        ref={listRef}
        aria-label={t('queue.reorder.list')}
        aria-describedby={hintId}
        className="mt-1 divide-y divide-coda-border border-y border-coda-border"
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setMarker(null);
          }
        }}
      >
        {shown.map((entry, position) => {
          const { track, index } = entry;
          const previous = shown[position - 1];
          const next = shown[position + 1];
          // Stabiler Schlüssel auch bei mehrfach eingereihten Titeln: n-tes Vorkommen derselben ID.
          const occurrence = shown.slice(0, position).filter((other) => other.track.id === track.id).length;
          return (
            <li
              key={`${track.id}#${occurrence}`}
              tabIndex={0}
              draggable
              data-queue-index={index}
              data-drop={markerFor(index)}
              aria-label={t('queue.row.aria', { title: track.title, position: position + 1, count: shown.length })}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              onKeyDown={(event) => onKeyDown(event, position)}
              onDragStart={(event) => {
                dragFrom.current = index;
                setTrackDragData(event.dataTransfer, [track.id]);
                event.dataTransfer.effectAllowed = 'copyMove';
              }}
              onDragOver={(event) => {
                const from = dragFrom.current;
                if (from === null || !hasTrackDragData(event.dataTransfer)) {
                  return;
                }
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                const side = positionAt(event);
                const effective = dropTargetIndex(from, index, side) !== from;
                setMarker((prev) => {
                  if (!effective) {
                    return null;
                  }
                  return prev?.index === index && prev.position === side ? prev : { index, position: side };
                });
              }}
              onDrop={(event) => {
                const from = dragFrom.current;
                dragFrom.current = null;
                setMarker(null);
                if (from === null || !hasTrackDragData(event.dataTransfer)) {
                  return;
                }
                event.preventDefault();
                const source = shown.find((other) => other.index === from);
                if (source) {
                  move(source, dropTargetIndex(from, index, positionAt(event)), 'row');
                }
              }}
              onDragEnd={() => {
                dragFrom.current = null;
                setMarker(null);
              }}
              className={`rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-coda-accentText ${DROP_MARK}`}
            >
              <TrackLine
                track={track}
                leading={
                  <Tooltip label={t('queue.dragHandle')} decorative align="start">
                    <span className="inline-flex shrink-0 cursor-grab touch-none text-coda-textMuted active:cursor-grabbing">
                      <GripVertical className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </Tooltip>
                }
              >
                <Tooltip label={t('queue.moveUp')} align="end">
                  <button
                    type="button"
                    data-move="up"
                    aria-label={t('queue.moveUpAria', { title: track.title })}
                    disabled={!previous}
                    onClick={() => previous && move(entry, previous.index, 'up')}
                    className={MOVE_BUTTON}
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>
                </Tooltip>
                <Tooltip label={t('queue.moveDown')} align="end">
                  <button
                    type="button"
                    data-move="down"
                    aria-label={t('queue.moveDownAria', { title: track.title })}
                    disabled={!next}
                    onClick={() => next && move(entry, next.index, 'down')}
                    className={MOVE_BUTTON}
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                </Tooltip>
                <Tooltip label={t(playsInCoda(track) ? 'queue.playNow' : 'tidal.openInApp')} align="end">
                  <button
                    type="button"
                    aria-label={t(playsInCoda(track) ? 'queue.playNowAria' : 'tidal.openAria', { title: track.title })}
                    onClick={() => {
                      removeFromQueue(index);
                      play(track);
                    }}
                    className={`rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-accentText ${FOCUS_RING}`}
                  >
                    <PlayGlyph track={track} className="h-4 w-4" />
                  </button>
                </Tooltip>
                <Tooltip label={t('queue.remove')} align="end">
                  <button
                    type="button"
                    aria-label={t('queue.removeAria', { title: track.title })}
                    onClick={() => removeFromQueue(index)}
                    className={`rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </Tooltip>
                <LikeButton track={track} />
                <TrackMenu track={track} />
              </TrackLine>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function QueuePanel() {
  const t = useT();
  const tracks = useCodaStore((s) => s.tracks);
  const queue = useCodaStore((s) => s.queue);
  const currentTrack = useCodaStore((s) => s.currentTrack);
  const clearQueue = useCodaStore((s) => s.clearQueue);
  // Die globale Suche (Vorfilter "Warteschlange") filtert nur die Titel der Warteschlange.
  const searchQuery = useCodaStore((s) => s.searchQuery);

  const byId = new Map(tracks.map((t) => [t.id, t] as const));
  // Index in der echten Warteschlange mitführen, damit "Entfernen" auch bei unbekannten IDs stimmt.
  const entries = queue.flatMap((id, index) => {
    const track = byId.get(id);
    return track ? [{ track, index }] : [];
  });

  const matching = new Set(filterTracks(entries.map((entry) => entry.track), searchQuery, 'all').map((track) => track.id));
  const shown = entries.filter((entry) => matching.has(entry.track.id));

  return (
    <>
      <div>
        <h3 className="text-xs font-medium uppercase tracking-wider text-coda-textMuted">
          {t('queue.nowPlaying')}
        </h3>
        {currentTrack ? (
          <div className="mt-1 border-b border-coda-border">
            <TrackLine track={currentTrack}>
              <LikeButton track={currentTrack} />
              <TrackMenu track={currentTrack} />
            </TrackLine>
          </div>
        ) : (
          <p className="mt-2 text-sm text-coda-textMuted">{t('queue.noneSelected')}</p>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-medium uppercase tracking-wider text-coda-textMuted">
            {t('queue.next', { count: entries.length })}
          </h3>
          {entries.length > 0 ? (
            <button type="button" onClick={clearQueue} className={PILL_BUTTON}>
              <ListX className="h-4 w-4" aria-hidden="true" />
              {t('queue.clearAll')}
            </button>
          ) : null}
        </div>
        <FillControls />
        {entries.length === 0 ? (
          <p className="mt-3 text-sm text-coda-textMuted">
            {t('queue.empty')}
          </p>
        ) : shown.length === 0 ? (
          <p className="mt-3 text-sm text-coda-textMuted">{t('queue.noMatch')}</p>
        ) : (
          <QueueList shown={shown} count={entries.length} />
        )}
      </div>
    </>
  );
}

/**
 * Verlauf: die zuletzt gespielten Titel (Store-Feld `playHistory`, neueste zuerst) mit Datum und Uhrzeit. Die globale
 * Suche (Vorfilter "Warteschlange") filtert ihn. Je Eintrag: Abspielen, Like, Zur Warteschlange, Zur Playlist und das
 * Titelmenü (Zum Album, Zum Künstler, Teilen). Auswahlfelder + "Playlist aus Verlauf erstellen" legen eine Playlist
 * "Verlauf <Datum>" mit den gewählten (sonst allen sichtbaren) Titeln an, jeden Titel nur einmal.
 */
function HistoryPanel({ onOpenPlaylist }: { onOpenPlaylist?: (playlistId: string) => void }) {
  const t = useT();
  const format = useFormat();
  const tracks = useCodaStore((s) => s.tracks);
  const playHistory = useCodaStore((s) => s.playHistory);
  const searchQuery = useCodaStore((s) => s.searchQuery);
  const play = useCodaStore((s) => s.play);
  const createPlaylistWithTracks = useCodaStore((s) => s.createPlaylistWithTracks);

  const byId = useMemo(() => new Map(tracks.map((track) => [track.id, track] as const)), [tracks]);
  const entries = useMemo(
    () => playHistory.flatMap((entry, index) => {
      const track = byId.get(entry.trackId);
      return track ? [{ entry, track, index }] : [];
    }),
    [playHistory, byId],
  );
  const shown = useMemo(() => {
    const unique = uniqueHistoryTrackIds(entries.map((item) => item.entry)).flatMap((id) => {
      const track = byId.get(id);
      return track ? [track] : [];
    });
    const matching = new Set(filterTracks(unique, searchQuery, 'all').map((track) => track.id));
    return entries.filter((item) => matching.has(item.track.id));
  }, [entries, byId, searchQuery]);
  const visibleIds = useMemo(() => uniqueHistoryTrackIds(shown.map((item) => item.entry)), [shown]);
  const selection = useTrackSelection(visibleIds);

  const createPlaylist = () => {
    const ids = selection.selectedIds.length > 0 ? selection.selectedIds : visibleIds;
    if (ids.length === 0) {
      return;
    }
    const name = t('queue.history.playlistName', { date: format.date(new Date(), { dateStyle: 'medium' }) });
    const id = createPlaylistWithTracks(name, ids);
    announce(t('queue.history.created', { name, tracks: t('count.tracks', { count: ids.length }) }));
    selection.clear();
    onOpenPlaylist?.(id);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-xs font-medium uppercase tracking-wider text-coda-textMuted">{t('queue.history.heading')}</h3>
          <p className="mt-1 text-sm text-coda-textMuted">{t('queue.history.intro', { limit: PLAY_HISTORY_LIMIT })}</p>
        </div>
        {visibleIds.length > 0 ? (
          <button type="button" onClick={createPlaylist} className={PILL_BUTTON}>
            <ListPlus className="h-4 w-4" aria-hidden="true" />
            {selection.selectedIds.length > 0
              ? t('queue.history.createSelection', { count: selection.selectedIds.length })
              : t('queue.history.createAll')}
          </button>
        ) : null}
      </div>

      {entries.length === 0 ? (
        <p className="mt-3 text-sm text-coda-textMuted">{t('queue.history.empty')}</p>
      ) : shown.length === 0 ? (
        <p className="mt-3 text-sm text-coda-textMuted">{t('queue.history.noMatch')}</p>
      ) : (
        <>
          <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-sm text-coda-textMuted">
            <input
              type="checkbox"
              aria-label={t('queue.history.selectAll')}
              checked={selection.allSelected}
              ref={(el) => {
                if (el) {
                  el.indeterminate = selection.selectedIds.length > 0 && !selection.allSelected;
                }
              }}
              onChange={() => (selection.allSelected ? selection.clear() : selection.selectAll())}
              className="h-4 w-4 cursor-pointer accent-coda-accentText"
            />
          </label>
          <ul aria-label={t('queue.history.list')} className="mt-1 divide-y divide-coda-border border-y border-coda-border">
            {shown.map(({ entry, track, index }) => (
              <li key={`${entry.playedAt}-${index}`} data-testid="history-row">
                <TrackLine
                  track={track}
                  meta={format.date(entry.playedAt, { dateStyle: 'medium', timeStyle: 'short' })}
                  leading={
                    <input
                      type="checkbox"
                      aria-label={t('queue.history.select', { title: track.title })}
                      checked={selection.isSelected(track.id)}
                      onChange={(event) => selection.toggle(track.id, (event.nativeEvent as MouseEvent).shiftKey === true)}
                      className="h-4 w-4 shrink-0 cursor-pointer accent-coda-accentText"
                    />
                  }
                >
                  <Tooltip label={t(playsInCoda(track) ? 'queue.playNow' : 'tidal.openInApp')} align="end">
                    <button
                      type="button"
                      aria-label={t(playsInCoda(track) ? 'queue.playNowAria' : 'tidal.openAria', { title: track.title })}
                      onClick={() => play(track, visibleIds)}
                      className={`rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-accentText ${FOCUS_RING}`}
                    >
                      <PlayGlyph track={track} className="h-4 w-4" />
                    </button>
                  </Tooltip>
                  <LikeButton track={track} />
                  <QueueButton track={track} className="hidden sm:inline-flex" />
                  <AddToPlaylistMenu track={track} />
                  <TrackMenu track={track} queueFallback />
                </TrackLine>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export interface QueueViewProps {
  /** Öffnet eine Playlist (nach "Playlist aus Verlauf erstellen"). */
  onOpenPlaylist?: (playlistId: string) => void;
}

/**
 * Warteschlange mit zwei Bereichen: "Warteschlange" (Läuft gerade, Als Nächstes, Zufällig füllen) und "Verlauf". Der
 * Umschalter ist derselbe Kapsel-Umschalter wie Alben | Titel und Kacheln | Liste und steht rechtsbündig in der
 * Zeile unter dem Seitenkopf (`PageToolbar`), an derselben Stelle wie in Kollektion, Künstler und Playlists.
 */
export function QueueView({ onOpenPlaylist }: QueueViewProps) {
  const t = useT();
  const shuffle = useCodaStore((s) => s.shuffle);
  const [tab, setTab] = useState<QueueTab>('queue');

  return (
    <section aria-labelledby="queue-heading">
      <PageHeader
        headingId="queue-heading"
        title={t('queue.heading')}
        subtitle={`${t('queue.intro')}${shuffle ? t('queue.shuffleActive') : ''}`}
      />
      <PageToolbar
        filters={null}
        actions={
          <SegmentedToggle
            label={t('queue.tab.group')}
            value={tab}
            options={TABS.map((id) => ({ id, label: t(id === 'queue' ? 'queue.tab.queue' : 'queue.tab.history') }))}
            onChange={setTab}
          />
        }
      />

      <div data-testid="queue-panel" data-panel={tab} className="mt-8 space-y-8">
        {tab === 'queue' ? <QueuePanel /> : <HistoryPanel onOpenPlaylist={onOpenPlaylist} />}
      </div>
    </section>
  );
}
