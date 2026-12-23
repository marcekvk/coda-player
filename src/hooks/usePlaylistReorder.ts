import { useLayoutEffect, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent, RefObject } from 'react';
import { useCodaStore } from '../store/useCodaStore';
import type { DropPosition } from '../utils/homeSelection';
import { getTrackDragData, hasTrackDragData, setTrackDragData } from '../utils/trackDrag';

export interface PlaylistReorderRow {
  draggable: true;
  'data-drop': DropPosition | undefined;
  'data-track-id': string;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

export interface UsePlaylistReorderOptions {
  /** Playlist, deren Reihenfolge sich ändert; ohne sie (Alben) gibt es kein Umsortieren. */
  playlistId: string | undefined;
  /** Zeilen, in denen der Fokus nach dem Verschieben wieder auf den Abspielknopf der bewegten Zeile geht. */
  containerRef: RefObject<HTMLElement | null>;
  /** Die angezeigten Titel in Playlist-Reihenfolge; Titel, die es im Store nicht mehr gibt, zählen für "oben/unten" nicht mit. */
  visibleIds: readonly string[];
  /** Titel, die mit einer gezogenen Zeile mitwandern (die Auswahl, falls die Zeile dazugehört). */
  draggedIds: (trackId: string) => string[];
  /** Wird nach einer Tastatur-Verschiebung gerufen (für die Ansage "an Position x von y"). */
  onMoved?: (trackId: string, position: number, count: number) => void;
}

/**
 * Umsortieren einer Playlist in der Titelliste: Ziehen mit der Maus (Einfügemarke vor/nach der Zeile, wie in der
 * Tabelle der Playlist bisher) und Alt + Pfeil hoch/runter auf einer fokussierten Zeile. Beides läuft über die
 * Store-Aktionen `moveTracksInPlaylist` bzw. `moveTrackInPlaylist` (Logik in `playlistOrder`). Alt + Pfeil
 * links/rechts gehört dem Verlauf und bleibt unberührt.
 */
export function usePlaylistReorder({ playlistId, containerRef, visibleIds, draggedIds, onMoved }: UsePlaylistReorderOptions) {
  const [marker, setMarker] = useState<{ id: string; position: DropPosition } | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const order = useCodaStore((s) => (playlistId ? s.playlists.find((p) => p.id === playlistId)?.trackIds : undefined));

  // Der Fokus bleibt auf der bewegten Zeile: React setzt die Zeile um, der Browser verliert dabei oft den Fokus.
  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (!id) {
      return;
    }
    pendingFocus.current = null;
    const row = Array.from(containerRef.current?.querySelectorAll<HTMLElement>('[data-track-id]') ?? []).find(
      (element) => element.dataset.trackId === id,
    );
    row?.querySelector<HTMLElement>('button')?.focus();
  }, [order, containerRef]);

  if (!playlistId) {
    return { rowProps: null, clearMarker: () => undefined };
  }

  const rowProps = (trackId: string): PlaylistReorderRow => ({
    draggable: true,
    'data-drop': marker?.id === trackId ? marker.position : undefined,
    'data-track-id': trackId,
    onDragStart: (event) => {
      setTrackDragData(event.dataTransfer, draggedIds(trackId));
      event.dataTransfer.effectAllowed = 'move';
    },
    onDragOver: (event) => {
      if (!hasTrackDragData(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const rect = event.currentTarget.getBoundingClientRect();
      const position: DropPosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      setMarker((previous) => (previous?.id === trackId && previous.position === position ? previous : { id: trackId, position }));
    },
    onDrop: (event) => {
      const current = marker;
      setMarker(null);
      if (!hasTrackDragData(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      const store = useCodaStore.getState();
      const ids = store.playlists.find((p) => p.id === playlistId)?.trackIds ?? [];
      const index = ids.indexOf(trackId);
      if (index !== -1) {
        const position = current?.id === trackId ? current.position : 'after';
        store.moveTracksInPlaylist(playlistId, getTrackDragData(event.dataTransfer), position === 'before' ? index : index + 1);
      }
    },
    onDragEnd: () => setMarker(null),
    onKeyDown: (event) => {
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
      const store = useCodaStore.getState();
      const ids = store.playlists.find((p) => p.id === playlistId)?.trackIds ?? [];
      const shownIndex = visibleIds.indexOf(trackId);
      const neighbour = visibleIds[shownIndex + (event.key === 'ArrowUp' ? -1 : 1)];
      const to = neighbour === undefined ? -1 : ids.indexOf(neighbour);
      if (shownIndex === -1 || to === -1) {
        return;
      }
      pendingFocus.current = trackId;
      store.moveTrackInPlaylist(playlistId, trackId, to);
      onMoved?.(trackId, shownIndex + (event.key === 'ArrowUp' ? 0 : 2), visibleIds.length);
    },
  });

  return { rowProps, clearMarker: () => setMarker(null) };
}
