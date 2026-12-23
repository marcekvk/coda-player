import type { CodaSource, SourceFilter } from '../types/music';

const SOURCE_ORDER: CodaSource[] = ['local', 'spotify', 'apple'];

/** Welche Quellen verbunden sind (Lokal braucht keine Verbindung, nur Titel). Fehlend = nicht verbunden. */
export type ConnectedSources = Partial<Record<CodaSource, boolean>>;

/**
 * Quellen-Filter, die ein Chip bekommt: "Alle" immer; "Lokal" nur mit mindestens einem lokalen Titel;
 * "Spotify" und "Apple Music" mit mindestens einem Titel dieser Quelle oder wenn die Quelle verbunden ist.
 * Die Reihenfolge ist fest: Alle, Lokal, Spotify, Apple Music.
 */
export function availableSourceFilters(
  tracks: ReadonlyArray<{ sources: readonly CodaSource[] }>,
  connected: ConnectedSources = {},
): SourceFilter[] {
  const present = new Set<CodaSource>();
  for (const track of tracks) {
    for (const source of track.sources) {
      present.add(source);
    }
    if (present.size === SOURCE_ORDER.length) {
      break;
    }
  }
  return [
    'all',
    ...SOURCE_ORDER.filter((source) => present.has(source) || (source !== 'local' && connected[source] === true)),
  ];
}

/** Der gewählte Filter, sofern er angeboten wird, sonst "Alle". */
export function resolveSourceFilter(selected: SourceFilter, available: readonly SourceFilter[]): SourceFilter {
  return available.includes(selected) ? selected : 'all';
}

/**
 * Die Titel dieser Quelle (mindestens eine Quelle des Titels stimmt); bei "Alle" dasselbe Array, damit
 * zwischengespeicherte Ableitungen (Album- und Künstlergruppen) erhalten bleiben. Albums und Künstler
 * bilden sich aus diesen Titeln: ein Album bzw. Künstler zählt, wenn mindestens ein Titel passt.
 */
export function filterTracksBySource<T extends { sources: readonly CodaSource[] }>(
  tracks: T[],
  filter: SourceFilter,
): T[] {
  return filter === 'all' ? tracks : tracks.filter((track) => track.sources.includes(filter));
}

/**
 * Der Filter beim Öffnen eines Ziels (Playlist, Album, Künstler) aus einer anderen Ansicht: hat das Ziel
 * mindestens einen Titel dieser Quelle, bleibt die Entscheidung des Nutzers erhalten, sonst gilt "Alle",
 * damit die Liste nicht scheinbar leer ist. `trackSources` sind die Quellen je Titel des Ziels.
 */
export function resolveFilterForTarget(
  filter: SourceFilter,
  trackSources: ReadonlyArray<readonly CodaSource[]>,
): SourceFilter {
  if (filter === 'all') {
    return 'all';
  }
  return trackSources.some((sources) => sources.includes(filter)) ? filter : 'all';
}
