import { getLocale, t } from '../i18n';
import type { Locale } from '../i18n';
import { normalizeSearchText } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';

/** Schlüssel der Sammelgruppe für Titel ohne Album. */
export const NO_ALBUM_KEY = 'no-album';

/** Titel der Sammelgruppe für Titel ohne Album, in der aktiven Sprache. */
export const noAlbumTitle = (): string => t('albums.noAlbum');

export interface AlbumGroup {
  /** Stabil über Neuladen: normalisierter Album-Künstler + Album. */
  key: string;
  title: string;
  /** Album-Künstler (bzw. Künstler des ersten Titels); leer bei "Ohne Album". */
  artist: string;
  year?: number;
  /** Erstes vorhandenes Cover der Titel; '' wenn keines. */
  coverUrl: string;
  /** In Albumreihenfolge: Disc, Titelnummer, dann Titel. */
  tracks: CodaTrack[];
  isNoAlbum: boolean;
  /**
   * Nur bei Alben, die allein aus einem Eintrag der Plattensammlung stammen (keine Titel; siehe `recordAlbums.ts`):
   * `tracks` ist leer, `recordId` die ID des Eintrags.
   */
  recordOnly?: boolean;
  recordId?: string;
}

const collators = new Map<Locale, Intl.Collator>();

/** Sortierung nach den Regeln der aktiven Sprache (ohne Groß-/Kleinschreibung und Akzente). */
function collator(): Intl.Collator {
  const locale = getLocale();
  let instance = collators.get(locale);
  if (!instance) {
    instance = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
    collators.set(locale, instance);
  }
  return instance;
}

/** Disc, dann Titelnummer (Titel ohne Nummer ans Ende), dann Titel, dann ID für Stabilität. */
export function compareAlbumTracks(a: CodaTrack, b: CodaTrack): number {
  const disc = (a.discNumber ?? 1) - (b.discNumber ?? 1);
  if (disc !== 0) {
    return disc;
  }
  const numberA = a.trackNumber ?? Number.POSITIVE_INFINITY;
  const numberB = b.trackNumber ?? Number.POSITIVE_INFINITY;
  if (numberA !== numberB) {
    return numberA < numberB ? -1 : 1;
  }
  return collator().compare(a.title, b.title) || a.id.localeCompare(b.id);
}

export function albumKey(track: Pick<CodaTrack, 'album' | 'albumArtist' | 'artist'>): string {
  if (track.album.trim() === '') {
    return NO_ALBUM_KEY;
  }
  const artist = normalizeSearchText(track.albumArtist || track.artist);
  return `${artist}\u0000${normalizeSearchText(track.album)}`;
}

/**
 * Gruppiert Titel nach Album-Künstler (sonst Künstler) und Album. Titel ohne Album bilden die
 * Gruppe "Ohne Album", die am Ende steht; die übrigen Alben sind nach Künstler und Name sortiert.
 */
export function groupTracksByAlbum(tracks: CodaTrack[]): AlbumGroup[] {
  const groups = new Map<string, CodaTrack[]>();
  for (const track of tracks) {
    const key = albumKey(track);
    const list = groups.get(key);
    if (list) {
      list.push(track);
    } else {
      groups.set(key, [track]);
    }
  }

  const result: AlbumGroup[] = [];
  for (const [key, list] of groups) {
    const sorted = [...list].sort(compareAlbumTracks);
    const first = sorted[0];
    const isNoAlbum = key === NO_ALBUM_KEY;
    const years = sorted.flatMap((t) => (t.year ? [t.year] : []));
    result.push({
      key,
      title: isNoAlbum ? noAlbumTitle() : first.album.trim(),
      artist: isNoAlbum ? '' : (first.albumArtist || first.artist).trim(),
      ...(years.length > 0 ? { year: Math.min(...years) } : {}),
      coverUrl: sorted.find((t) => t.coverUrl !== '')?.coverUrl ?? '',
      tracks: sorted,
      isNoAlbum,
    });
  }

  return result.sort(compareAlbumGroups);
}

/** Reihenfolge der Alben: "Ohne Album" zuletzt, sonst nach Künstler und Titel (aktive Sprache). */
export function compareAlbumGroups(a: AlbumGroup, b: AlbumGroup): number {
  if (a.isNoAlbum !== b.isNoAlbum) {
    return a.isNoAlbum ? 1 : -1;
  }
  return collator().compare(a.artist, b.artist) || collator().compare(a.title, b.title);
}

const groupCache = new WeakMap<readonly CodaTrack[], { locale: Locale; groups: AlbumGroup[] }>();

/**
 * Wie `groupTracksByAlbum`, merkt sich das Ergebnis je Titel-Array und Sprache. Der Store ändert seine
 * Arrays nie an Ort und Stelle; ein erneutes Öffnen der Alben-Ansicht gruppiert so nicht neu.
 */
export function groupTracksByAlbumCached(tracks: CodaTrack[]): AlbumGroup[] {
  const locale = getLocale();
  const hit = groupCache.get(tracks);
  if (hit && hit.locale === locale) {
    return hit.groups;
  }
  const groups = groupTracksByAlbum(tracks);
  groupCache.set(tracks, { locale, groups });
  return groups;
}

// ---------------------------------------------------------------------------
// Album-Detailansicht: Reihenfolge, Dauer, Wiedergabekontext
// ---------------------------------------------------------------------------

/** Titel in Albumreihenfolge (Disc, Titelnummer, Titel); das Original bleibt unverändert. */
export function sortAlbumTracks(tracks: readonly CodaTrack[]): CodaTrack[] {
  return [...tracks].sort(compareAlbumTracks);
}

/** IDs der Albumtitel in Albumreihenfolge: der Wiedergabekontext für `play(track, context)`. */
export function albumContextIds(tracks: readonly CodaTrack[]): string[] {
  return sortAlbumTracks(tracks).map((track) => track.id);
}

/** Gesamtdauer in Sekunden; ungültige oder negative Dauern zählen als 0. */
export function albumDuration(tracks: readonly CodaTrack[]): number {
  return tracks.reduce(
    (sum, track) => sum + (Number.isFinite(track.durationSec) && track.durationSec > 0 ? track.durationSec : 0),
    0,
  );
}

/**
 * Gesamtdauer für die Albumzeile ("47 Min." bzw. "1 Std. 12 Min."), auf Minuten gerundet.
 * Leer, wenn keine Dauer bekannt ist.
 */
export function formatAlbumDuration(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) {
    return '';
  }
  const totalMinutes = Math.max(1, Math.round(totalSec / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0
    ? t('albums.duration.hours', { hours, minutes })
    : t('albums.duration.minutes', { minutes });
}

export interface AlbumDisc {
  disc: number;
  tracks: CodaTrack[];
}

/** Titel nach Disc gruppiert (fehlende Disc-Nummer = 1), jeweils in Albumreihenfolge. */
export function albumDiscs(tracks: readonly CodaTrack[]): AlbumDisc[] {
  const discs: AlbumDisc[] = [];
  for (const track of sortAlbumTracks(tracks)) {
    const disc = track.discNumber ?? 1;
    const last = discs[discs.length - 1];
    if (last && last.disc === disc) {
      last.tracks.push(track);
    } else {
      discs.push({ disc, tracks: [track] });
    }
  }
  return discs;
}

/** Angezeigte Titelnummer: die Nummer aus den Tags, sonst die Position in der Disc (1-basiert). */
export function trackNumberLabel(track: CodaTrack, indexInDisc: number): string {
  return String(track.trackNumber ?? indexInDisc + 1);
}

/** Ob der Titelkünstler vom Albumkünstler abweicht (ohne Groß-/Kleinschreibung und Akzente). */
export function artistDiffers(track: CodaTrack, albumArtist: string): boolean {
  return normalizeSearchText(track.artist) !== normalizeSearchText(albumArtist);
}

export interface AlbumPlayRequest {
  track: CodaTrack;
  /** Argument `context` für `play(track, context)`. */
  contextIds: string[];
}

/** Wiedergabe ab einem Titel: der Kontext ist das ganze Album in Albumreihenfolge. */
export function albumPlayRequest(
  tracks: readonly CodaTrack[],
  startId?: string,
): AlbumPlayRequest | null {
  const sorted = sortAlbumTracks(tracks);
  const track = startId === undefined ? sorted[0] : sorted.find((candidate) => candidate.id === startId);
  return track ? { track, contextIds: sorted.map((candidate) => candidate.id) } : null;
}

/**
 * Zufällige Wiedergabe: das Album in gemischter Reihenfolge (Fisher-Yates). Der Kontext ist die
 * gemischte Folge, damit "Weiter" und "Zurück" ihr folgen, ohne den globalen Shuffle-Schalter zu ändern.
 */
export function shuffledAlbumRequest(
  tracks: readonly CodaTrack[],
  random: () => number = Math.random,
): AlbumPlayRequest | null {
  const order = [...tracks];
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order.length > 0 ? { track: order[0], contextIds: order.map((track) => track.id) } : null;
}

/** Das Album mit diesem Schlüssel aus allen Titeln (ungefiltert), oder `undefined`. */
export function findAlbum(tracks: readonly CodaTrack[], key: string): AlbumGroup | undefined {
  return groupTracksByAlbum(tracks.filter((track) => albumKey(track) === key))[0];
}

/** Darstellung des Playlist-Covers: Mosaik aus vier Covern, ein einzelnes Cover oder Platzhalter. */
export type PlaylistMosaic =
  | { kind: 'mosaic'; covers: string[] }
  | { kind: 'single'; cover: string }
  | { kind: 'none' };

const MOSAIC_CELLS = 4;

/** Wählt aus den Titeln einer Playlist (in Playlist-Reihenfolge) bis zu vier verschiedene Cover. */
export function playlistMosaic(tracks: readonly CodaTrack[]): PlaylistMosaic {
  const covers: string[] = [];
  for (const track of tracks) {
    if (track.coverUrl !== '' && !covers.includes(track.coverUrl)) {
      covers.push(track.coverUrl);
      if (covers.length === MOSAIC_CELLS) {
        break;
      }
    }
  }
  if (covers.length === MOSAIC_CELLS) {
    return { kind: 'mosaic', covers };
  }
  return covers.length > 0 ? { kind: 'single', cover: covers[0] } : { kind: 'none' };
}
