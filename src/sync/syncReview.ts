import { normalizeIsrc } from '../store/useCodaStore';
import type { AddTrackInput } from '../store/useCodaStore';
import type { ExternalPlaylist } from '../providers/types';
import type { CodaPlaylist, CodaSource, CodaTrack } from '../types/music';
import { groupTracksByAlbum } from '../utils/albums';
import { goneTrackIdSet } from '../utils/playlistGone';

/**
 * Was beim Dienst seit dem letzten Abgleich fehlt. Reine Berechnung vor dem Übernehmen: Schon gekennzeichnete Titel und
 * Playlists zählen nicht noch einmal.
 */
export interface SyncReview {
  source: CodaSource;
  /** Playlists, die der Dienst nicht mehr auflistet. */
  playlists: string[];
  /** Alben, von denen kein gespeicherter Titel mehr da ist (nur Import der Mediathek). */
  albums: { title: string; artist: string }[];
  /** Einzelne Titel; `playlist` nennt die Playlist, in der sie fehlen. */
  tracks: { title: string; artist: string; playlist?: string }[];
}

export const isEmptyReview = (review: SyncReview): boolean =>
  review.playlists.length + review.albums.length + review.tracks.length === 0;

export interface LoadedPlaylist {
  playlist: ExternalPlaylist;
  tracks: AddTrackInput[];
  skipped: number;
}

/** Ordnet Titel eines Dienstes den Coda-Titeln zu, nach derselben Regel wie `addTrackToCoda`: ISRC, sonst ID des Dienstes. */
export function createTrackResolver(tracks: readonly CodaTrack[], source: CodaSource): (input: AddTrackInput) => string | undefined {
  const byIsrc = new Map<string, string>();
  const bySourceId = new Map<string, string>();
  for (const track of tracks) {
    if (track.isrc && !byIsrc.has(track.isrc)) {
      byIsrc.set(track.isrc, track.id);
    }
    const sourceId = track.sourceIds?.[source];
    if (sourceId && !bySourceId.has(sourceId)) {
      bySourceId.set(sourceId, track.id);
    }
  }
  return (input) => {
    const isrc = normalizeIsrc(input.isrc);
    const sourceId = input.sourceId?.trim();
    return (isrc ? byIsrc.get(isrc) : undefined) ?? (sourceId ? bySourceId.get(sourceId) : undefined);
  };
}

/** Coda-IDs der Titel eines Dienstes; Titel, die Coda nicht kennt, fallen weg. */
export function resolveTrackIds(inputs: readonly AddTrackInput[], tracks: readonly CodaTrack[], source: CodaSource): string[] {
  const resolve = createTrackResolver(tracks, source);
  return [...new Set(inputs.flatMap((input) => resolve(input) ?? []))];
}

/**
 * Vergleicht die geladenen Playlists mit den gespiegelten. `listedIds` sind alle Playlists, die der Dienst auflistet; solche,
 * deren Titel sich nicht laden ließen, fehlen in `loaded` und gelten nicht als leer.
 */
export function reviewPlaylists(
  source: CodaSource,
  listedIds: readonly string[],
  loaded: readonly LoadedPlaylist[],
  state: { tracks: readonly CodaTrack[]; playlists: readonly CodaPlaylist[] },
): SyncReview {
  const review: SyncReview = { source, playlists: [], albums: [], tracks: [] };
  const listed = new Set(listedIds);
  const loadedById = new Map(loaded.map((entry) => [entry.playlist.externalId, entry] as const));
  const byId = new Map(state.tracks.map((track) => [track.id, track] as const));
  const resolve = createTrackResolver(state.tracks, source);
  for (const playlist of state.playlists) {
    if (playlist.origin?.source !== source) {
      continue;
    }
    if (!listed.has(playlist.origin.externalId)) {
      if (!playlist.origin.missingSince) {
        review.playlists.push(playlist.name);
      }
      continue;
    }
    const entry = loadedById.get(playlist.origin.externalId);
    if (!entry) {
      continue;
    }
    const present = new Set(entry.tracks.map(resolve));
    const known = goneTrackIdSet(playlist);
    for (const id of playlist.trackIds) {
      const track = byId.get(id);
      if (track?.sources.includes(source) && !present.has(id) && !known.has(id)) {
        review.tracks.push({ title: track.title, artist: track.artist, playlist: playlist.name });
      }
    }
  }
  return review;
}

/**
 * Vergleicht die gespeicherten Titel und Alben mit dem letzten Import (`previousIds`). Ohne früheren Import gibt es nichts zu
 * vergleichen. Ein Album zählt als Ganzes, wenn mehrere seiner Titel fehlen und keiner mehr da ist.
 */
export function reviewLibrary(
  source: CodaSource,
  inputs: readonly AddTrackInput[],
  previousIds: readonly string[] | undefined,
  tracks: readonly CodaTrack[],
): SyncReview {
  const review: SyncReview = { source, playlists: [], albums: [], tracks: [] };
  const previous = new Set(previousIds ?? []);
  if (previous.size === 0) {
    return review;
  }
  const present = new Set(resolveTrackIds(inputs, tracks, source));
  // Vom Nutzer gelöschte Titel stehen nicht mehr in `tracks` und fehlen ihm auch nicht.
  const before = tracks.filter((track) => previous.has(track.id) && track.sources.includes(source));
  for (const group of groupTracksByAlbum(before)) {
    const gone = group.tracks.filter((track) => !present.has(track.id));
    if (!group.isNoAlbum && gone.length > 1 && gone.length === group.tracks.length) {
      review.albums.push({ title: group.title, artist: group.artist });
    } else {
      review.tracks.push(...gone.map(({ title, artist }) => ({ title, artist })));
    }
  }
  return review;
}
