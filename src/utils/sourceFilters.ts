import type { CodaSource, SourceFilter } from '../types/music';

const SOURCE_ORDER: CodaSource[] = ['local', 'spotify', 'tidal', 'apple'];

/** Welche Quellen verbunden sind (Lokal braucht keine Verbindung, nur Titel). Fehlend = nicht verbunden. */
export type ConnectedSources = Partial<Record<CodaSource, boolean>>;

/** Die Quelle eines Filters (`only:tidal` → `tidal`); `null` bei "Alle". */
export function filterSource(filter: SourceFilter): CodaSource | null {
  return filter === 'all' ? null : ((filter.startsWith('only:') ? filter.slice(5) : filter) as CodaSource);
}

/** Der Filter "nur bei dieser Quelle". */
export const onlyFilter = (source: CodaSource): SourceFilter => `only:${source}`;

/** Ob ein Titel mit diesen Quellen zum Filter passt. */
export function matchesSourceFilter(sources: readonly CodaSource[], filter: SourceFilter): boolean {
  const source = filterSource(filter);
  return source === null || (sources.includes(source) && (source === filter || sources.length === 1));
}

/**
 * Angebotene Quellen-Filter: "Alle" immer; "Lokal" nur mit mindestens einem lokalen Titel; die Dienste mit mindestens
 * einem Titel oder wenn sie verbunden sind. Die Reihenfolge ist fest. `only:x` kommt dazu, wenn sich das Ergebnis von `x`
 * unterscheidet, also mindestens ein Titel dieser Quelle auch bei einer anderen liegt.
 */
export function availableSourceFilters(
  tracks: ReadonlyArray<{ sources: readonly CodaSource[] }>,
  connected: ConnectedSources = {},
): SourceFilter[] {
  const present = new Set<CodaSource>();
  const shared = new Set<CodaSource>();
  for (const { sources } of tracks) {
    for (const source of sources) {
      present.add(source);
      if (sources.length > 1) {
        shared.add(source);
      }
    }
    if (shared.size === SOURCE_ORDER.length) {
      break;
    }
  }
  return [
    'all',
    ...SOURCE_ORDER.filter((source) => present.has(source) || (source !== 'local' && connected[source] === true)),
    ...SOURCE_ORDER.filter((source) => shared.has(source)).map(onlyFilter),
  ];
}

/** Der gewählte Filter, sofern er angeboten wird; statt `only:x` sonst `x`, zuletzt "Alle". */
export function resolveSourceFilter(selected: SourceFilter, available: readonly SourceFilter[]): SourceFilter {
  const source = filterSource(selected);
  return [selected, ...(source ? [source] : [])].find((filter) => available.includes(filter)) ?? 'all';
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
  return filter === 'all' ? tracks : tracks.filter((track) => matchesSourceFilter(track.sources, filter));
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
  return trackSources.some((sources) => matchesSourceFilter(sources, filter)) ? filter : 'all';
}
