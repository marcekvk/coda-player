import { memo } from 'react';
import type { DragEvent, MouseEvent, ReactNode } from 'react';
import { Pause } from 'lucide-react';
import { useT } from '../i18n/react';
import type { CodaSource, CodaTrack } from '../types/music';
import { albumKey } from '../utils/albums';
import { formatDuration, sourceLabel } from '../utils/formatters';
import { ArtistLink } from './ArtistLink';
import { CoverImage } from './CoverImage';
import { playsInCoda } from '../tidal/playable';
import { PlayGlyph } from './TidalPlayback';
import { TrackRowActions } from './TrackRowActions';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

export type DropPosition = 'before' | 'after';

// Einfügemarke als Schatten an den Zellen der Zielzeile (Schatten auf <tr> zeigt nicht jeder Browser).
const DROP_BEFORE = 'group-data-[drop=before]/row:[box-shadow:inset_0_2px_0_0_theme(colors.coda.accent)]';
const DROP_AFTER = 'group-data-[drop=after]/row:[box-shadow:inset_0_-2px_0_0_theme(colors.coda.accent)]';
const DROP_CLASSES = `${DROP_BEFORE} ${DROP_AFTER}`;

interface SourceBadgeProps {
  track: CodaTrack;
  source: CodaSource;
  onSelect: (source: CodaSource) => void;
}

function SourceBadge({ track, source, onSelect }: SourceBadgeProps) {
  const t = useT();
  const isActive = track.activeSource === source;
  return (
    <button
      type="button"
      aria-pressed={isActive}
      aria-label={t(isActive ? 'tracks.sourceAriaActive' : 'tracks.sourceAria', {
        title: track.title,
        source: sourceLabel(source),
      })}
      onClick={(event: MouseEvent) => {
        event.stopPropagation();
        onSelect(source);
      }}
      className={`rounded-full border px-2 py-0.5 text-xs transition-colors ${FOCUS_RING} ${
        isActive
          ? 'border-coda-accentText text-coda-accentText'
          : 'border-coda-border text-coda-textMuted hover:text-coda-text'
      }`}
    >
      {sourceLabel(source)}
    </button>
  );
}

/**
 * Stabile Ereignisbehandlung der Tabelle. Die Zeilen sind `memo`, deshalb darf sich dieses Objekt
 * zwischen Renders nicht ändern: alle Funktionen lesen den aktuellen Zustand beim Aufruf.
 */
export interface TrackRowHandlers {
  onPlay: (track: CodaTrack) => void;
  onToggleSelect: (id: string, shiftKey: boolean) => void;
  onDragStart: (event: DragEvent<HTMLTableRowElement>, track: CodaTrack) => void;
  onDragOver: (event: DragEvent<HTMLTableRowElement>, track: CodaTrack) => void;
  onDrop: (event: DragEvent<HTMLTableRowElement>, track: CodaTrack) => void;
  onDragEnd: () => void;
  onOpenAlbum: (key: string, trigger: HTMLElement) => void;
  onSelectSource: (trackId: string, source: CodaSource) => void;
}

export interface TrackRowProps {
  track: CodaTrack;
  isCurrent: boolean;
  /** Der Titel läuft gerade: Pause-Symbol statt Play. */
  showPause: boolean;
  isSelected: boolean;
  dropPosition: DropPosition | undefined;
  rowActions?: (track: CodaTrack) => ReactNode;
  handlers: TrackRowHandlers;
  /** Feste Zeilenhöhe in px (nur bei virtualisierter Liste). */
  rowHeight?: number;
  /** 1-basierte Zeilennummer für Hilfstechnik (nur bei virtualisierter Liste). */
  ariaRowIndex?: number;
}

function TrackRowImpl({
  track,
  isCurrent,
  showPause,
  isSelected,
  dropPosition,
  rowActions,
  handlers,
  rowHeight,
  ariaRowIndex,
}: TrackRowProps) {
  const t = useT();
  const external = !playsInCoda(track);
  return (
    <tr
      draggable
      onClick={() => handlers.onPlay(track)}
      onDragStart={(event) => handlers.onDragStart(event, track)}
      onDragOver={(event) => handlers.onDragOver(event, track)}
      onDrop={(event) => handlers.onDrop(event, track)}
      onDragEnd={handlers.onDragEnd}
      data-drop={dropPosition}
      aria-current={isCurrent ? 'true' : undefined}
      aria-selected={isSelected}
      aria-rowindex={ariaRowIndex}
      style={rowHeight ? { height: rowHeight } : undefined}
      className={`group/row cursor-pointer border-b border-coda-border transition-colors hover:bg-coda-surface ${isSelected ? 'bg-coda-accent/10' : isCurrent ? 'bg-coda-surface/60' : ''}`}
    >
      <td
        className={`py-2 pl-2 pr-1 ${DROP_CLASSES}`}
        onClick={(event) => {
          event.stopPropagation();
          handlers.onToggleSelect(track.id, event.shiftKey);
        }}
      >
        <input
          type="checkbox"
          aria-label={t('tracks.select', { title: track.title })}
          checked={isSelected}
          onChange={() => undefined}
          className="h-4 w-4 cursor-pointer accent-coda-accentText"
        />
      </td>
      <td className={`py-2 pl-2 pr-3 ${DROP_CLASSES}`}>
        <div className="relative h-10 w-10">
          <CoverImage src={track.coverUrl} alt="" className="h-10 w-10" seed={track.id} />
          <Tooltip
            label={external ? t('tidal.openInApp') : showPause ? t('tracks.pausing') : t('tracks.playing')}
            placement="bottom"
            align="start"
            className="absolute inset-0"
          >
            <button
              type="button"
              aria-label={t('tracks.playAria', {
                action: external ? t('tidal.openInApp') : showPause ? t('tracks.pausing') : t('tracks.playing'),
                title: track.title,
                artist: track.artist,
              })}
              onClick={(event) => {
                event.stopPropagation();
                handlers.onPlay(track);
              }}
              className={`absolute inset-0 flex items-center justify-center rounded bg-coda-base/70 text-coda-accentText transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 ${FOCUS_RING} ${
                isCurrent ? 'opacity-100' : 'opacity-0'
              }`}
            >
              {showPause ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PlayGlyph track={track} className="h-4 w-4" />
              )}
            </button>
          </Tooltip>
        </div>
      </td>
      <td className={`px-2 py-2 ${DROP_CLASSES}`}>
        <div className={`flex items-center gap-2 font-medium ${isCurrent ? 'text-coda-accentText' : 'text-coda-text'}`}>
          <span className="min-w-0 truncate">{track.title}</span>
          {track.missing ? (
            <span className="shrink-0 rounded-full border border-coda-danger px-2 py-0.5 text-xs font-normal text-coda-danger">
              {t('tracks.fileMissing')}
            </span>
          ) : null}
        </div>
        <div className="truncate text-xs text-coda-textMuted @[640px]:hidden">
          <ArtistLink name={track.artist} stopPropagation />
          <span className="hidden @[640px]:inline @[900px]:hidden"> · {sourceLabel(track.activeSource)}</span>
        </div>
      </td>
      <td className={`hidden truncate px-2 py-2 text-coda-textMuted @[640px]:table-cell ${DROP_CLASSES}`}>
        <ArtistLink name={track.artist} stopPropagation />
      </td>
      <td className={`hidden truncate px-2 py-2 text-coda-textMuted @[900px]:table-cell ${DROP_CLASSES}`}>
        {track.album.trim() ? (
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={(event) => {
              event.stopPropagation();
              handlers.onOpenAlbum(albumKey(track), event.currentTarget);
            }}
            className={`max-w-full truncate rounded text-left transition-colors duration-150 hover:text-coda-text hover:underline ${FOCUS_RING}`}
          >
            {track.album}
          </button>
        ) : (
          '–'
        )}
      </td>
      <td
        className={`hidden px-2 py-2 text-right tabular-nums text-coda-textMuted @[520px]:table-cell ${DROP_CLASSES}`}
      >
        {formatDuration(track.durationSec)}
      </td>
      <td className={`hidden px-2 py-2 @[900px]:table-cell ${DROP_CLASSES}`}>
        <div className="flex flex-wrap gap-1">
          {track.sources.map((source) => (
            <SourceBadge
              key={source}
              track={track}
              source={source}
              onSelect={(next) => handlers.onSelectSource(track.id, next)}
            />
          ))}
        </div>
      </td>
      <td className={`px-1 py-2 ${DROP_CLASSES}`}>
        <div className="flex items-center justify-end gap-0.5">
          {rowActions ? rowActions(track) : <TrackRowActions track={track} />}
        </div>
      </td>
    </tr>
  );
}

/**
 * Eine Tabellenzeile. `memo`: gerendert wird nur bei geänderten Props (Titel, aktuell/läuft,
 * ausgewählt, Drop-Marke), nicht bei Fortschritts-Ticks oder Änderungen an anderen Zeilen.
 */
export const TrackRow = memo(TrackRowImpl);
