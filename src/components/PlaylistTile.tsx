import { ListMusic, Star } from 'lucide-react';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import type { CodaPlaylist, CodaTrack } from '../types/music';
import { playlistMosaic } from '../utils/albums';
import { isFavoritesPlaylist, playlistDisplayName } from '../utils/playlistFavorites';
import { PlaylistOriginBadge } from './PlaylistOriginBadge';
import { CoverImage, coverGradient } from './CoverImage';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

/**
 * Cover der Playlist: das gesetzte Cover (vom Streamingdienst oder eigenes, `coverUrl`), sonst ein Mosaik aus vier
 * Covern, ein einzelnes Cover oder ein Verlauf als Platzhalter.
 */
export function PlaylistCover({
  playlist,
  tracks,
  className = 'rounded-lg shadow-card',
}: {
  playlist: Pick<CodaPlaylist, 'id' | 'coverUrl'>;
  tracks: CodaTrack[];
  /** Rundung und Schatten; Standard für Kacheln, die Detailansicht setzt ihre eigenen. */
  className?: string;
}) {
  const mosaic = playlistMosaic(tracks);
  const kind = playlist.coverUrl ? 'cover' : mosaic.kind;
  return (
    <div data-cover={kind} className={`aspect-square w-full overflow-hidden bg-coda-surface ${className}`}>
      {playlist.coverUrl ? (
        <CoverImage src={playlist.coverUrl} alt="" className="h-full w-full rounded-none" seed={playlist.id} />
      ) : mosaic.kind === 'mosaic' ? (
        <div className="grid h-full w-full grid-cols-2 grid-rows-2">
          {mosaic.covers.map((cover, index) => (
            <CoverImage
              key={cover}
              src={cover}
              alt=""
              className="h-full w-full rounded-none"
              seed={`${playlist.id}-${index}`}
            />
          ))}
        </div>
      ) : mosaic.kind === 'single' ? (
        <CoverImage src={mosaic.cover} alt="" className="h-full w-full rounded-none" seed={playlist.id} />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center"
          style={{ backgroundImage: coverGradient(playlist.id) }}
        >
          <ListMusic className="h-1/3 w-1/3 text-white/55" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

/** Stern an der Lieblingslieder-Playlist (Icon + Tooltip "Lieblingslieder"); bei allen anderen Playlists nichts. */
export function FavoritesStar({ playlistId, className = '' }: { playlistId: string; className?: string }) {
  const t = useT();
  const isFavorites = useCodaStore((s) => isFavoritesPlaylist({ id: playlistId }, s.favoritesPlaylistId));
  if (!isFavorites) {
    return null;
  }
  return (
    // Der Stern liegt oft in einem Button: reiner Maus-Tooltip, der Name steht am Bild (role="img").
    <Tooltip label={t('likes.playlistName')} decorative className="inline-flex shrink-0">
      <span
        data-testid="favorites-star"
        role="img"
        aria-label={t('likes.playlistName')}
        className={`inline-flex shrink-0 text-coda-accentText ${className}`}
      >
        <Star className="h-4 w-4 fill-current" aria-hidden="true" />
      </span>
    </Tooltip>
  );
}

/** Name einer Playlist für die Anzeige (die Lieblingslieder in der aktiven Sprache). */
export function usePlaylistName(playlist: Pick<CodaPlaylist, 'id' | 'name'>): string {
  const favoritesId = useCodaStore((s) => s.favoritesPlaylistId);
  return playlistDisplayName(playlist, favoritesId);
}

export interface PlaylistTileProps {
  playlist: CodaPlaylist;
  /** Die Titel der Playlist in Playlist-Reihenfolge (für das Cover-Mosaik). */
  tracks: CodaTrack[];
  isDropTarget: boolean;
  /** `trigger` ist die Kachel; die Detailansicht gibt ihr beim Schließen den Fokus zurück. */
  onOpen: (trigger: HTMLElement) => void;
}

/** Playlist-Kachel (Home und Playlists): quadratisches Cover, Name, Anzahl und Herkunft. */
export function PlaylistTile({ playlist, tracks, isDropTarget, onOpen }: PlaylistTileProps) {
  const t = useT();
  const name = usePlaylistName(playlist);
  return (
    <button
      type="button"
      onClick={(event) => onOpen(event.currentTarget)}
      className={`group flex h-full w-full flex-col gap-3 rounded-card p-2.5 text-left transition-colors duration-coda ease-coda hover:bg-coda-surface ${
        isDropTarget ? 'bg-coda-surface ring-2 ring-coda-accentText' : ''
      } ${FOCUS_RING}`}
    >
      <PlaylistCover playlist={playlist} tracks={tracks} />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5">
          <FavoritesStar playlistId={playlist.id} />
          <span className="block min-w-0 truncate text-sm font-semibold text-coda-text">{name}</span>
        </span>
        <span className="mt-0.5 flex items-center gap-2 text-xs text-coda-textMuted">
          {t('count.tracks', { count: playlist.trackIds.length })}
          <PlaylistOriginBadge origin={playlist.origin} />
        </span>
      </span>
    </button>
  );
}
