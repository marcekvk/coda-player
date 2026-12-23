import { useEffect, useState } from 'react';
import { t } from '../i18n';
import type { DragEvent } from 'react';
import { useCodaStore } from '../store/useCodaStore';
import type { CodaPlaylist } from '../types/music';
import { getTrackDragData, hasTrackDragData } from '../utils/trackDrag';

const MESSAGE_MS = 4000;

/** Playlist-Zeilen als Ablageziel für gezogene Titel (HTML5-Drag, nur Maus). */
export function usePlaylistDrop() {
  const addTracksToPlaylist = useCodaStore((s) => s.addTracksToPlaylist);
  const [overId, setOverId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!message) {
      return;
    }
    const timer = setTimeout(() => setMessage(null), MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [message]);

  /** Ereignis-Handler für das Element, das `playlist` darstellt. */
  const bind = (playlist: CodaPlaylist) => ({
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!hasTrackDragData(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setOverId(playlist.id);
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
        setOverId((prev) => (prev === playlist.id ? null : prev));
      }
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      if (!hasTrackDragData(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      setOverId(null);
      const ids = getTrackDragData(event.dataTransfer);
      if (ids.length === 0) {
        return;
      }
      const added = addTracksToPlaylist(playlist.id, ids);
      setMessage(
        added > 0
          ? t('playlists.dropAdded', { tracks: t('count.tracks', { count: added }), name: playlist.name })
          : t('playlists.dropPresent', { name: playlist.name }),
      );
    },
  });

  return { overId, message, bind };
}
