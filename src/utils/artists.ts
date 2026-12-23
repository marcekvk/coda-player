import { getLocale, t } from '../i18n';
import type { Locale } from '../i18n';
import { normalizeSearchText } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';
import { NO_ALBUM_KEY, albumKey, groupTracksByAlbumCached } from './albums';
import type { AlbumGroup } from './albums';

/**
 * Künstler der Kollektion.
 *
 * Entscheidung: Quelle ist das `artist`-Feld der Titel als GANZES. Es wird nicht an ", ", "&" oder
 * "feat." zerlegt: Namen wie "Earth, Wind & Fire" oder "Tyler, The Creator" lassen sich nicht
 * zuverlässig von Aufzählungen trennen, und eine falsche Zerlegung würde Titel unsichtbar
 * umsortieren. Wer "A feat. B" im Feld hat, bekommt dafür einen eigenen Eintrag.
 * Titel ohne Künstler bilden die Gruppe "Unbekannter Künstler" (am Ende der Liste).
 */

/** Schlüssel der Sammelgruppe für Titel ohne Künstler. */
export const UNKNOWN_ARTIST_KEY = 'unknown-artist';

export interface ArtistGroup {
  /** Normalisierter Name (`artistKey`) bzw. `UNKNOWN_ARTIST_KEY`; stabil über Neuladen. */
  key: string;
  /** Anzeigename (erste vorkommende Schreibweise); in der aktiven Sprache bei "Unbekannter Künstler". */
  name: string;
  tracks: CodaTrack[];
  trackCount: number;
  /** Anzahl verschiedener Alben (Titel ohne Album zählen nicht). */
  albumCount: number;
  isUnknown: boolean;
}

/** Normalisierter Vergleichsschlüssel: Kleinschreibung, ohne Akzente, Leerraum zusammengezogen. */
export function normalizeArtistName(name: string): string {
  return normalizeSearchText(name).replace(/\s+/g, ' ');
}

/** Schlüssel eines Titels: `UNKNOWN_ARTIST_KEY`, wenn der Künstler leer ist. */
export function artistKey(track: Pick<CodaTrack, 'artist'>): string {
  return normalizeArtistName(track.artist) || UNKNOWN_ARTIST_KEY;
}

export const unknownArtistName = (): string => t('artists.unknown');

const collators = new Map<Locale, Intl.Collator>();

function collator(): Intl.Collator {
  const locale = getLocale();
  let instance = collators.get(locale);
  if (!instance) {
    instance = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
    collators.set(locale, instance);
  }
  return instance;
}

/** Gruppiert Titel nach Künstler; alphabetisch nach den Regeln der aktiven Sprache, "Unbekannt" zuletzt. */
export function groupTracksByArtist(tracks: readonly CodaTrack[]): ArtistGroup[] {
  const buckets = new Map<string, { name: string; tracks: CodaTrack[] }>();
  for (const track of tracks) {
    const key = artistKey(track);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.tracks.push(track);
    } else {
      buckets.set(key, { name: track.artist.replace(/\s+/g, ' ').trim(), tracks: [track] });
    }
  }
  const groups: ArtistGroup[] = [];
  for (const [key, { name, tracks: list }] of buckets) {
    const isUnknown = key === UNKNOWN_ARTIST_KEY;
    const albums = new Set<string>();
    for (const track of list) {
      const album = albumKey(track);
      if (album !== NO_ALBUM_KEY) {
        albums.add(album);
      }
    }
    groups.push({
      key,
      name: isUnknown ? unknownArtistName() : name,
      tracks: list,
      trackCount: list.length,
      albumCount: albums.size,
      isUnknown,
    });
  }
  return groups.sort((a, b) => {
    if (a.isUnknown !== b.isUnknown) {
      return a.isUnknown ? 1 : -1;
    }
    return collator().compare(a.name, b.name) || a.key.localeCompare(b.key);
  });
}

const artistCache = new WeakMap<readonly CodaTrack[], { locale: Locale; groups: ArtistGroup[] }>();

/** Wie `groupTracksByArtist`, gemerkt je Titel-Array und Sprache (der Store ändert seine Arrays nie an Ort und Stelle). */
export function groupTracksByArtistCached(tracks: readonly CodaTrack[]): ArtistGroup[] {
  const locale = getLocale();
  const hit = artistCache.get(tracks);
  if (hit && hit.locale === locale) {
    return hit.groups;
  }
  const groups = groupTracksByArtist(tracks);
  artistCache.set(tracks, { locale, groups });
  return groups;
}

/** Künstler, deren Name die Suche enthält (ohne Groß-/Kleinschreibung und Akzente). */
export function filterArtists(groups: readonly ArtistGroup[], query: string): ArtistGroup[] {
  const needle = normalizeSearchText(query);
  if (!needle) {
    return [...groups];
  }
  return groups.filter((group) => normalizeSearchText(group.name).includes(needle));
}

/** Alben eines Künstlers (nur dessen Titel); "Ohne Album" ist keine Karte und fehlt hier. */
export function artistAlbums(group: Pick<ArtistGroup, 'tracks'>): AlbumGroup[] {
  return groupTracksByAlbumCached(group.tracks as CodaTrack[]).filter((album) => !album.isNoAlbum);
}

/**
 * Die Künstler mit den meisten Titeln (Gleichstand: alphabetisch), ohne "Unbekannter Künstler".
 * Entscheidung für Home: "meiste Titel" zeigt, wessen Musik man tatsächlich hört bzw. sammelt, und
 * ist stabil; "zuletzt hinzugefügt" gibt es bereits als Album-Reihe darüber und würde die Reihe bei
 * jedem Import umsortieren.
 */
export function topArtists(groups: readonly ArtistGroup[], limit: number): ArtistGroup[] {
  return groups
    .filter((group) => !group.isUnknown)
    .map((group, index) => ({ group, index }))
    // `groups` ist bereits alphabetisch; der Index macht die Sortierung stabil bei gleicher Zahl.
    .sort((a, b) => b.group.trackCount - a.group.trackCount || a.index - b.index)
    .slice(0, Math.max(0, limit))
    .map(({ group }) => group);
}
