import type { CodaSource } from '../types/music';
import { findAlbum } from '../utils/albums';
import { groupTracksByArtistCached } from '../utils/artists';
import { resolveFilterForTarget } from '../utils/sourceFilters';
import { useCodaStore } from './useCodaStore';

/**
 * Zentrale Stelle für jede Öffnungsaktion (Playlist, Album, Künstler): der globale Quellenfilter bleibt,
 * wenn das Ziel mindestens einen Titel dieser Quelle hat, sonst springt er auf "Alle" (siehe
 * `resolveFilterForTarget`). Gibt den Filter zurück, der danach gilt.
 */
function applyFilterForTarget(trackSources: ReadonlyArray<readonly CodaSource[]>) {
  const { sourceFilter, setSourceFilter } = useCodaStore.getState();
  const next = resolveFilterForTarget(sourceFilter, trackSources);
  if (next !== sourceFilter) {
    setSourceFilter(next);
  }
  return next;
}

export function applyFilterForPlaylist(playlistId: string) {
  const { playlists, tracks } = useCodaStore.getState();
  const playlist = playlists.find((p) => p.id === playlistId);
  const byId = new Map(tracks.map((track) => [track.id, track] as const));
  const sources = (playlist?.trackIds ?? []).flatMap((id) => {
    const track = byId.get(id);
    return track ? [track.sources] : [];
  });
  return applyFilterForTarget(sources);
}

export function applyFilterForAlbum(albumKey: string) {
  const group = findAlbum(useCodaStore.getState().tracks, albumKey);
  return applyFilterForTarget((group?.tracks ?? []).map((track) => track.sources));
}

export function applyFilterForArtist(artistKey: string) {
  const group = groupTracksByArtistCached(useCodaStore.getState().tracks).find((g) => g.key === artistKey);
  return applyFilterForTarget((group?.tracks ?? []).map((track) => track.sources));
}
