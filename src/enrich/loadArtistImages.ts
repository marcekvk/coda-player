/**
 * "Bilder laden" in der Künstlerübersicht: ruft die Künstlerinfos nacheinander ab (je Künstler eine Anreicherung,
 * deren Drosselung gilt: MusicBrainz höchstens 1 Anfrage/s, Wikidata/Wikipedia mit Abstand). Nichts läuft parallel;
 * ein Abbruch (`signal`) wirkt vor dem nächsten Künstler und in der laufenden Anfrage. Bei Überlastung (`busy`)
 * oder dreimal Fehlschlag hintereinander (offline) hört der Lauf auf, statt jeden weiteren Künstler zu versuchen.
 */
import type { ArtistEnrichment } from './artistEnrichment';

export interface ArtistImageJob {
  name: string;
}

export interface LoadArtistImagesResult {
  /** Künstler mit gefundenen Infos (Bild je nach Quelle). */
  found: number;
  /** Künstler ohne Treffer (auch aus dem Cache). */
  missing: number;
  failed: number;
  /** `done` = alle bearbeitet; `aborted` = vom Nutzer gestoppt; `busy`/`offline` = vorzeitig beendet. */
  stopped: 'done' | 'aborted' | 'busy' | 'offline';
}

export interface LoadArtistImagesOptions {
  enrich: (job: ArtistImageJob) => Promise<ArtistEnrichment>;
  signal?: AbortSignal;
  /** Wird nach jedem bearbeiteten Künstler gerufen (Ergebnis `found` mit Infos, sonst ohne). */
  onResult?: (job: ArtistImageJob, result: ArtistEnrichment) => void;
  onProgress?: (done: number, total: number) => void;
}

const MAX_CONSECUTIVE_FAILURES = 3;

export async function loadArtistImages(
  jobs: readonly ArtistImageJob[],
  { enrich, signal, onResult, onProgress }: LoadArtistImagesOptions,
): Promise<LoadArtistImagesResult> {
  const result: LoadArtistImagesResult = { found: 0, missing: 0, failed: 0, stopped: 'done' };
  let streak = 0;
  for (const [index, job] of jobs.entries()) {
    if (signal?.aborted) {
      result.stopped = 'aborted';
      return result;
    }
    let outcome: ArtistEnrichment;
    try {
      outcome = await enrich(job);
    } catch (error) {
      if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
        result.stopped = 'aborted';
        return result;
      }
      outcome = { status: 'error', reason: 'response' };
    }
    onResult?.(job, outcome);
    onProgress?.(index + 1, jobs.length);
    if (outcome.status === 'found') {
      result.found += 1;
      streak = 0;
    } else if (outcome.status === 'missing') {
      result.missing += 1;
      streak = 0;
    } else {
      result.failed += 1;
      if (outcome.reason === 'busy') {
        result.stopped = 'busy';
        return result;
      }
      streak += 1;
      if (streak >= MAX_CONSECUTIVE_FAILURES) {
        result.stopped = 'offline';
        return result;
      }
    }
  }
  return result;
}
