import { t } from '../i18n';
import { ProviderAuthError } from '../providers/types';
import type { ExternalPlaylist, MusicProvider } from '../providers/types';
import type { CodaSource } from '../types/music';
import { reviewPlaylists } from './syncReview';
import type { LoadedPlaylist } from './syncReview';
import { confirmSync } from './useSyncReviewStore';
import { useCodaStore } from '../store/useCodaStore';
import type { AddTrackInput, AddTrackResult, MirrorPlaylistInput, MirrorPlaylistResult } from '../store/useCodaStore';

export interface PlaylistSyncFailure {
  externalId: string;
  name: string;
  message: string;
}

export interface PlaylistSyncSummary {
  /** Anzahl der Playlists, die die Quelle gemeldet hat. */
  total: number;
  created: number;
  updated: number;
  failed: number;
  failures: PlaylistSyncFailure[];
  /** Einträge ohne Coda-Titel (lokale Dateien, Episoden, nicht mehr verfügbare Titel). */
  skippedTracks: number;
  /** Titel, die seit diesem Sync nicht mehr in ihrer Playlist beim Dienst stehen; sie bleiben in Coda. */
  keptTracks: number;
  /** Playlists, die der Dienst seit diesem Sync nicht mehr auflistet; sie bleiben in Coda. */
  missingPlaylists: number;
}

export interface PlaylistSyncProgress {
  done: number;
  total: number;
  /** Name der Playlist, die gerade geladen wird. */
  current: string | null;
}

/** Schreibzugriff auf die Coda-Bibliothek; Standard ist der echte Store. */
export interface PlaylistSyncTarget {
  addTrackToCoda: (input: AddTrackInput) => AddTrackResult;
  upsertMirroredPlaylist: (input: MirrorPlaylistInput) => MirrorPlaylistResult;
  markMissingPlaylists: (source: CodaSource, presentExternalIds: readonly string[], at: string) => number;
}

export interface PlaylistSyncOptions {
  target?: PlaylistSyncTarget;
  onProgress?: (progress: PlaylistSyncProgress) => void;
  now?: () => Date;
  /** Läuft nach dem Laden und vor dem Übernehmen; wirft es, wird nichts geändert. */
  review?: (listedIds: readonly string[], loaded: readonly LoadedPlaylist[]) => Promise<void>;
}

const storeTarget = (): PlaylistSyncTarget => {
  const { addTrackToCoda, upsertMirroredPlaylist, markMissingPlaylists } = useCodaStore.getState();
  return { addTrackToCoda, upsertMirroredPlaylist, markMissingPlaylists };
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : t('sync.unknownError');
}

/** Lässt die Oberfläche zwischen zwei Playlists weiterlaufen. */
const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Spiegelt alle Playlists einer Quelle nach Coda (Einweg: Quelle -> Coda). Zuerst wird alles geladen, dann mit `review`
 * verglichen (wirft es, bleibt Coda unverändert) und erst danach übernommen. Fehler einzelner Playlists werden gesammelt und
 * lassen deren bisherige Spiegelung unverändert; nur eine ungültige Sitzung (`ProviderAuthError`) oder ein fehlgeschlagenes
 * Laden der Playlist-Liste bricht den ganzen Lauf ab, ohne etwas zu ändern. Der Sync entfernt nichts: Was beim Dienst
 * verschwindet, bleibt in Coda und wird gekennzeichnet.
 */
export async function syncPlaylists(
  provider: MusicProvider,
  { target = storeTarget(), onProgress, review, now = () => new Date() }: PlaylistSyncOptions = {},
): Promise<PlaylistSyncSummary> {
  const playlists: ExternalPlaylist[] = await provider.listPlaylists();
  const listedIds = playlists.map((playlist) => playlist.externalId);
  const summary: PlaylistSyncSummary = {
    total: playlists.length,
    created: 0,
    updated: 0,
    failed: 0,
    failures: [],
    skippedTracks: 0,
    keptTracks: 0,
    missingPlaylists: 0,
  };

  const loaded: LoadedPlaylist[] = [];
  for (const [index, playlist] of playlists.entries()) {
    onProgress?.({ done: index, total: playlists.length, current: playlist.name });
    try {
      loaded.push({ playlist, ...(await provider.getPlaylistTracks(playlist.externalId)) });
    } catch (error) {
      if (error instanceof ProviderAuthError) {
        throw error;
      }
      summary.failed += 1;
      summary.failures.push({
        externalId: playlist.externalId,
        name: playlist.name,
        message: errorMessage(error),
      });
    }
  }
  onProgress?.({ done: playlists.length, total: playlists.length, current: null });

  await review?.(listedIds, loaded);

  const syncedAt = now().toISOString();
  summary.missingPlaylists = target.markMissingPlaylists(provider.source, listedIds, syncedAt);
  for (const { playlist, tracks, skipped } of loaded) {
    const trackIds = tracks.map((input) => target.addTrackToCoda(input).trackId);
    const result = target.upsertMirroredPlaylist({
      source: provider.source,
      externalId: playlist.externalId,
      name: playlist.name,
      description: playlist.description,
      coverUrl: playlist.coverUrl,
      trackIds,
      syncedAt,
    });
    summary.skippedTracks += skipped;
    summary.keptTracks += result.newlyGone;
    summary[result.status] += 1;
    await nextTask();
  }
  return summary;
}

/** Vergleich und Rückfrage für `syncPlaylists` mit dem Stand des echten Stores. */
export const reviewWithUser =
  (source: CodaSource): NonNullable<PlaylistSyncOptions['review']> =>
  (listedIds, loaded) =>
    confirmSync(reviewPlaylists(source, listedIds, loaded, useCodaStore.getState()));

/** Ergebnis-Meldung, z. B. „3 Playlists synchronisiert: 2 neu, 1 aktualisiert, 0 fehlgeschlagen“. */
export function formatSyncSummary(summary: PlaylistSyncSummary): string {
  const skipped =
    summary.skippedTracks > 0 ? t('sync.summary.skipped', { count: summary.skippedTracks }) : '';
  const kept = [
    summary.keptTracks > 0 ? t('sync.summary.keptTracks', { count: summary.keptTracks }) : '',
    summary.missingPlaylists > 0 ? t('sync.summary.missingPlaylists', { count: summary.missingPlaylists }) : '',
  ];
  const main = t('sync.summary', {
    count: summary.created + summary.updated,
    created: summary.created,
    updated: summary.updated,
    failed: summary.failed,
    skipped,
  });
  return [main, ...kept].filter(Boolean).join(' ');
}
