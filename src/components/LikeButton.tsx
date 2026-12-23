import { Star } from 'lucide-react';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';
import { favoriteAlbumSet, favoriteTrackIds, likedSet } from '../utils/likes';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
/** Kleiner Symbolknopf für Zeilen und den Mini-Player. */
export const ROW_ICON_BUTTON = `rounded p-1.5 transition-colors ${FOCUS_RING}`;

/** Die Lieblingslieder als Menge; ändert sich nur, wenn die Playlist sich ändert (siehe `likedSet`). */
export function useLikedSet(): ReadonlySet<string> {
  const ids = useCodaStore((s) => favoriteTrackIds(s.playlists, s.favoritesPlaylistId));
  return likedSet(ids);
}

export function useIsLiked(trackId: string): boolean {
  return useLikedSet().has(trackId);
}

export interface LikeButtonProps {
  track: Pick<CodaTrack, 'id' | 'title'>;
  /** Eigene Klassen des Knopfs (Standard: kleiner Zeilenknopf). */
  className?: string;
  /** Ausrichtung des Tooltips; am rechten Rand "end". */
  align?: 'start' | 'center' | 'end';
  /** Klassen des Wrappers (z. B. `hidden sm:inline-flex`). */
  wrapperClassName?: string;
}

/** Herz am Titel: gefüllt, wenn er in "Lieblingslieder" liegt; Klick schaltet um. */
export function LikeButton({ track, className, align = 'end', wrapperClassName }: LikeButtonProps) {
  const t = useT();
  const liked = useIsLiked(track.id);
  const toggleLike = useCodaStore((s) => s.toggleLike);
  const label = liked ? t('like.remove') : t('like.add');
  return (
    <Tooltip label={label} align={align} className={wrapperClassName}>
      <button
        type="button"
        aria-pressed={liked}
        aria-label={liked ? t('like.removeAria', { title: track.title }) : t('like.addAria', { title: track.title })}
        onClick={(event) => {
          event.stopPropagation();
          toggleLike(track.id);
        }}
        className={className ?? `${ROW_ICON_BUTTON} ${liked ? 'text-coda-accentText' : 'text-coda-textMuted hover:text-coda-text'}`}
      >
        <Star className={`h-4 w-4 ${liked ? 'fill-current' : ''}`} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

export interface AlbumLikeButtonProps {
  /** Album-Schlüssel (`AlbumGroup.key`). */
  albumKey: string;
  title: string;
  className: string;
  activeClassName: string;
  onToggled?: (liked: boolean) => void;
}

/** Die Lieblingsalben (Album-Schlüssel) als Menge; ändert sich nur, wenn die Liste sich ändert. */
export function useFavoriteAlbumSet(): ReadonlySet<string> {
  return favoriteAlbumSet(useCodaStore((s) => s.favoriteAlbumKeys));
}

/** Herz am Album: gefüllt, wenn das Album in der Liste "Lieblingsalben" steht; Klick schaltet um (Titel-Likes bleiben unberührt). */
export function AlbumLikeButton({ albumKey, title, className, activeClassName, onToggled }: AlbumLikeButtonProps) {
  const t = useT();
  const liked = useFavoriteAlbumSet().has(albumKey);
  const toggleFavoriteAlbum = useCodaStore((s) => s.toggleFavoriteAlbum);
  return (
    <Tooltip label={liked ? t('like.albumRemove') : t('like.albumAdd')}>
      <button
        type="button"
        aria-pressed={liked}
        aria-label={liked ? t('like.albumRemoveAria', { title }) : t('like.albumAddAria', { title })}
        onClick={() => {
          const nowLiked = toggleFavoriteAlbum(albumKey);
          onToggled?.(nowLiked);
        }}
        className={`${className} ${liked ? activeClassName : ''}`}
      >
        <Star className={`h-4 w-4 ${liked ? 'fill-current' : ''}`} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}
