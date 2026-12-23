import { normalizeSearchText } from '../store/useCodaStore';
import type { CodaTrack, CollectionRecord } from '../types/music';
import { NO_ALBUM_KEY, albumKey, compareAlbumGroups, findAlbum, groupTracksByAlbumCached } from './albums';
import type { AlbumGroup } from './albums';
import { normalizeArtistName } from './artists';
import { filterRecords, recordMatchKey } from './records';

/**
 * Verknüpfung der Plattensammlung mit den Titeln der Kollektion. Die Dateien einer Platte werden NICHT am Eintrag
 * gespeichert, sondern über den Album-Schlüssel abgeleitet: Titel desselben Albums (Album-Künstler bzw. Künstler +
 * Album, normalisiert) gehören zur Platte. Ein ausdrücklich gesetztes `linkedAlbumKey` (die Tags der importierten
 * Dateien nennen ein anderes Album als die Platte) hat Vorrang. Es gibt keinen doppelten Speicher von Titel-IDs.
 *
 * Eine Datei ist ein Titel mit lokaler Quelle (`sources` enthält `local`). Alben aus Spotify zählen nicht als Dateien.
 */

/** Album-Schlüssel, unter dem Titel mit demselben Künstler und Album gruppiert würden (Format von `albumKey`). */
export const recordAlbumKey = (record: Pick<CollectionRecord, 'artist' | 'album'>): string =>
  `${normalizeSearchText(record.artist)}\u0000${normalizeSearchText(record.album)}`;

export interface RecordLink {
  /** Das Album der Kollektion (aus Titeln), das zur Platte gehört; `undefined` = Platte ohne Titel. */
  group?: AlbumGroup;
  /** Die lokalen Titel des Albums (Dateien), in Albumreihenfolge. */
  files: CodaTrack[];
}

const linkCache = new WeakMap<readonly CollectionRecord[], WeakMap<readonly CodaTrack[], Map<string, RecordLink>>>();

/** Verknüpfung je Platten-ID. Je `records`- und `tracks`-Array gemerkt (der Store ändert seine Arrays nie an Ort und Stelle). */
export function recordLinks(
  records: readonly CollectionRecord[],
  tracks: readonly CodaTrack[],
): ReadonlyMap<string, RecordLink> {
  let perTracks = linkCache.get(records);
  if (!perTracks) {
    perTracks = new WeakMap();
    linkCache.set(records, perTracks);
  }
  const hit = perTracks.get(tracks);
  if (hit) {
    return hit;
  }
  const byKey = new Map<string, AlbumGroup>();
  const byMatch = new Map<string, AlbumGroup>();
  for (const group of groupTracksByAlbumCached(tracks as CodaTrack[])) {
    if (group.isNoAlbum) {
      continue;
    }
    byKey.set(group.key, group);
    const match = recordMatchKey(group.artist, group.title);
    if (!byMatch.has(match)) {
      byMatch.set(match, group);
    }
  }
  const links = new Map<string, RecordLink>();
  for (const record of records) {
    const group =
      (record.linkedAlbumKey ? byKey.get(record.linkedAlbumKey) : undefined) ??
      byKey.get(recordAlbumKey(record)) ??
      byMatch.get(recordMatchKey(record.artist, record.album));
    links.set(record.id, {
      ...(group ? { group } : {}),
      files: group ? group.tracks.filter((track) => track.sources.includes('local')) : [],
    });
  }
  perTracks.set(tracks, links);
  return links;
}

/** Anzahl verknüpfter Dateien (lokale Titel des zugehörigen Albums). */
export const recordFileCount = (links: ReadonlyMap<string, RecordLink>, recordId: string): number =>
  links.get(recordId)?.files.length ?? 0;

/** Das Album einer Platte, die keine Titel hat: ohne Titel, mit Cover und Jahr der Platte. */
export function recordOnlyGroup(record: CollectionRecord): AlbumGroup {
  return {
    key: recordAlbumKey(record),
    title: record.album,
    artist: record.artist,
    ...(record.year !== undefined ? { year: record.year } : {}),
    coverUrl: record.coverUrl ?? '',
    tracks: [],
    isNoAlbum: false,
    recordOnly: true,
    recordId: record.id,
  };
}

/**
 * Alben aus Platten, zu denen es kein Album aus Titeln gibt ("Nur Platte"). Mehrere Platten mit demselben Künstler und
 * Album ergeben ein Album (die erste Platte gilt). Quelle sind ALLE Titel (nicht gefiltert): ein Album, das es in der
 * Kollektion gibt, wird nie doppelt gezeigt.
 */
export function recordOnlyAlbums(records: readonly CollectionRecord[], tracks: readonly CodaTrack[]): AlbumGroup[] {
  const links = recordLinks(records, tracks);
  const seen = new Set<string>();
  const result: AlbumGroup[] = [];
  for (const record of records) {
    if (links.get(record.id)?.group) {
      continue;
    }
    const group = recordOnlyGroup(record);
    if (!seen.has(group.key)) {
      seen.add(group.key);
      result.push(group);
    }
  }
  return result;
}

/**
 * Alben-Liste der Kollektion: Alben aus Titeln plus Alben aus Platten ohne Titel (nur bei Quellenfilter "Alle": Platten
 * haben keine Quelle). `groups` sind die bereits nach Suche und Quelle gefilterten Alben aus Titeln; die Platten-Alben
 * werden mit derselben Suche (Künstler, Album, Label, LP-Nr, Genre, Stil) gefiltert und in die Sortierung eingereiht.
 */
export function collectionAlbums(input: {
  groups: AlbumGroup[];
  records: readonly CollectionRecord[];
  allTracks: readonly CodaTrack[];
  searchQuery: string;
  allSources: boolean;
}): AlbumGroup[] {
  const { groups, records, allTracks, searchQuery, allSources } = input;
  if (!allSources || records.length === 0) {
    return groups;
  }
  const matching = new Set(filterRecords(records, searchQuery).map((record) => record.id));
  const extra = recordOnlyAlbums(records, allTracks).filter((group) => group.recordId && matching.has(group.recordId));
  return extra.length === 0 ? groups : [...groups, ...extra].sort(compareAlbumGroups);
}

/** Das Album mit diesem Schlüssel: aus Titeln, sonst das Platten-Album ohne Titel; `undefined`, wenn es keins gibt. */
export function findAlbumOrRecord(
  tracks: readonly CodaTrack[],
  records: readonly CollectionRecord[],
  key: string,
): AlbumGroup | undefined {
  const fromTracks = findAlbum(tracks, key);
  if (fromTracks) {
    return fromTracks;
  }
  return recordOnlyAlbums(records, tracks).find((group) => group.key === key);
}

/**
 * Das Album einer Platte für die Platten-Detailansicht: mit verknüpften Dateien unter dem Album-Schlüssel der Dateien
 * (Regal und Lieblingsalben teilen sich so den Eintrag mit dem Album), `tracks` sind nur die Dateien (lokale Titel);
 * ohne Dateien das Platten-Album ohne Titel. Künstler, Album, Jahr und Cover der Platte haben Vorrang.
 */
export function recordDetailGroup(record: CollectionRecord, link: RecordLink | undefined): AlbumGroup {
  const group = link?.group;
  if (!group || !link) {
    return recordOnlyGroup(record);
  }
  const year = record.year ?? group.year;
  return {
    key: group.key,
    title: record.album,
    artist: record.artist,
    ...(year !== undefined ? { year } : {}),
    coverUrl: record.coverUrl || group.coverUrl,
    tracks: link.files,
    isNoAlbum: false,
  };
}

/** Platte samt Album-Gruppe der Detailansicht; `undefined`, wenn es die Platte nicht (mehr) gibt. */
export function findRecordDetail(
  tracks: readonly CodaTrack[],
  records: readonly CollectionRecord[],
  recordId: string,
): { record: CollectionRecord; group: AlbumGroup } | undefined {
  const record = records.find((entry) => entry.id === recordId);
  return record ? { record, group: recordDetailGroup(record, recordLinks(records, tracks).get(record.id)) } : undefined;
}

/** Platten ohne Titel ("Nur Platte") eines Künstlers (Schlüssel wie `artistKey`): sie erscheinen auf der Künstlerseite wie seine Alben. */
export function artistRecordAlbums(
  records: readonly CollectionRecord[],
  tracks: readonly CodaTrack[],
  artistKeyValue: string,
): AlbumGroup[] {
  return recordOnlyAlbums(records, tracks).filter((group) => normalizeArtistName(group.artist) === artistKeyValue);
}

/** Anzeigename des Künstlers aus der ersten Platte, die ihn nennt (für Künstler, die nur in der Plattensammlung vorkommen). */
export function recordArtistName(records: readonly CollectionRecord[], artistKeyValue: string): string | undefined {
  return records.find((record) => normalizeArtistName(record.artist) === artistKeyValue)?.artist.replace(/\s+/g, ' ').trim();
}

/**
 * Nach "Audiodateien hinzufügen": der Album-Schlüssel, unter dem die importierten Titel gelandet sind, wenn er NICHT von
 * selbst zur Platte passt (die Tags nennen ein anderes Album oder einen anderen Künstler als die Platte). Dieser Schlüssel
 * wird als `linkedAlbumKey` an der Platte gemerkt, damit sie verknüpft bleibt. `null`, wenn die Platte die Titel ohnehin
 * über Künstler + Album findet (oder kein Titel ein Album hat). Mehrere Alben: das mit den meisten Titeln.
 */
export function linkKeyForImport(
  record: Pick<CollectionRecord, 'artist' | 'album'>,
  imported: readonly CodaTrack[],
): string | null {
  const counts = new Map<string, { count: number; sample: CodaTrack }>();
  for (const track of imported) {
    const key = albumKey(track);
    if (key === NO_ALBUM_KEY) {
      continue;
    }
    const entry = counts.get(key);
    if (entry) {
      entry.count += 1;
    } else {
      counts.set(key, { count: 1, sample: track });
    }
  }
  let best: { key: string; count: number; sample: CodaTrack } | null = null;
  for (const [key, entry] of counts) {
    if (!best || entry.count > best.count) {
      best = { key, ...entry };
    }
  }
  if (!best) {
    return null;
  }
  const matchesNaturally =
    best.key === recordAlbumKey(record) ||
    recordMatchKey(best.sample.albumArtist || best.sample.artist, best.sample.album) ===
      recordMatchKey(record.artist, record.album);
  return matchesNaturally ? null : best.key;
}
