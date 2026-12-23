import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { ImagePlus, Loader2, Search, Trash2 } from 'lucide-react';
import { checkCoverFile, resizeCoverImage, searchRecordCover } from '../adapters/recordCovers';
import type { CoverSearchResult } from '../adapters/recordCovers';
import { useT } from '../i18n/react';
import { CoverImage } from './CoverImage';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const SMALL_BUTTON = `inline-flex items-center gap-1.5 rounded-lg border border-coda-border px-3 py-1.5 text-sm text-coda-text transition-colors hover:bg-coda-base disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`;

export interface RecordCoverFieldProps {
  /** Platten-ID; fehlt beim Anlegen (das Cover wird dann beim Speichern abgelegt). */
  recordId?: string;
  artist: string;
  album: string;
  /** Gespeicherter Verweis bzw. http-Adresse der Platte. */
  coverUrl: string;
  /** Neues, noch nicht gespeichertes Bild (hochgeladen oder gefunden und übernommen). */
  staged: Blob | null;
  /** Das gespeicherte Cover soll beim Speichern entfernt werden. */
  removed: boolean;
  onStage: (blob: Blob, releaseId?: string) => void;
  onRemove: () => void;
  /** Eine Zuordnung zu MusicBrainz wurde gefunden (auch ohne Cover). */
  onRelease: (releaseId: string) => void;
}

type SearchState =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'message'; text: string }
  | { kind: 'found'; result: Extract<CoverSearchResult, { status: 'found' }> };

/** Object-URL eines Blobs für die Vorschau (nur im Browser; wird beim Wechsel freigegeben). */
export function useBlobUrl(blob: Blob | null): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob || typeof URL.createObjectURL !== 'function') {
      setUrl('');
      return;
    }
    const created = URL.createObjectURL(blob);
    setUrl(created);
    return () => URL.revokeObjectURL?.(created);
  }, [blob]);
  return url;
}

/**
 * Cover im Formular der Platte: Vorschau, Hochladen (JPG/PNG, höchstens 5 MB, wird auf 600 px verkleinert), "Cover
 * suchen" (MusicBrainz-Release zu Künstler + Album, Titelbild aus dem Cover Art Archive; Vorschau mit Bestätigung)
 * und Entfernen. Fehler der Suche bleiben leise: ein Hinweistext, kein Alarm; 404 heißt "kein Cover".
 */
export function RecordCoverField({
  recordId,
  artist,
  album,
  coverUrl,
  staged,
  removed,
  onStage,
  onRemove,
  onRelease,
}: RecordCoverFieldProps) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState<SearchState>({ kind: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const stagedUrl = useBlobUrl(staged);
  const foundUrl = useBlobUrl(search.kind === 'found' ? search.result.blob : null);
  const shownSrc = staged ? stagedUrl : removed ? '' : coverUrl;
  const hasCover = shownSrc !== '' || staged !== null;
  const busy = search.kind === 'busy';

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setError(null);
    const problem = checkCoverFile(file);
    if (problem) {
      setError(t(problem === 'type' ? 'records.cover.err.type' : 'records.cover.err.size'));
      return;
    }
    try {
      onStage(await resizeCoverImage(file));
      setSearch({ kind: 'idle' });
    } catch {
      setError(t('records.cover.err.read'));
    }
  };

  const handleSearch = async () => {
    setError(null);
    setSearch({ kind: 'busy' });
    try {
      const result = await searchRecordCover({ artist, album });
      if (result.status === 'found') {
        setSearch({ kind: 'found', result });
      } else {
        if (result.status === 'no-cover') {
          onRelease(result.releaseId);
        }
        setSearch({ kind: 'message', text: t('records.cover.none') });
      }
    } catch (searchError) {
      // Still: ein neutraler Hinweis (z. B. keine Verbindung), kein Alarm.
      setSearch({
        kind: 'message',
        text: searchError instanceof Error && searchError.message ? searchError.message : t('records.cover.none'),
      });
    }
  };

  const handleAccept = async () => {
    if (search.kind !== 'found') {
      return;
    }
    const { blob, releaseId } = search.result;
    try {
      onStage(await resizeCoverImage(blob), releaseId);
      setSearch({ kind: 'idle' });
    } catch {
      setSearch({ kind: 'message', text: t('records.cover.err.read') });
    }
  };

  return (
    <fieldset className="rounded-lg border border-coda-border p-3" data-record-id={recordId}>
      <legend className="px-1 text-sm text-coda-textMuted">{t('records.cover.heading')}</legend>
      <div className="flex items-start gap-4">
        <CoverImage src={shownSrc} alt="" className="h-24 w-24 rounded-lg" seed={recordId ?? `${artist}${album}`} />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => inputRef.current?.click()} className={SMALL_BUTTON}>
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              {t('records.cover.upload')}
            </button>
            <button
              type="button"
              onClick={() => void handleSearch()}
              disabled={busy || artist.trim() === '' || album.trim() === ''}
              className={SMALL_BUTTON}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-4 w-4" aria-hidden="true" />
              )}
              {busy ? t('records.cover.searching') : t('records.cover.search')}
            </button>
            {hasCover ? (
              <button type="button" onClick={onRemove} className={SMALL_BUTTON}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {t('records.cover.remove')}
              </button>
            ) : null}
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png"
              className="hidden"
              aria-label={t('records.cover.fileLabel')}
              data-testid="record-cover-input"
              onChange={handleFile}
            />
          </div>
          {staged ? <p className="text-xs text-coda-textMuted">{t('records.cover.pending')}</p> : null}
          {error ? (
            <p role="alert" className="text-xs text-coda-textMuted">
              {error}
            </p>
          ) : null}
          {search.kind === 'message' ? (
            <p role="status" className="text-xs text-coda-textMuted">
              {search.text}
            </p>
          ) : null}
        </div>
      </div>
      {search.kind === 'found' ? (
        <div role="group" aria-label={t('records.cover.found.group')} className="mt-3 flex items-center gap-3 rounded-lg bg-coda-base p-2">
          <img src={foundUrl} alt={t('records.cover.found.alt')} className="h-16 w-16 rounded object-cover" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-coda-text">
              {t('records.cover.found', { title: search.result.title, artist: search.result.artist })}
            </p>
            <div className="mt-1.5 flex gap-2">
              <button type="button" onClick={() => void handleAccept()} className={SMALL_BUTTON}>
                {t('records.cover.accept')}
              </button>
              <button type="button" onClick={() => setSearch({ kind: 'idle' })} className={SMALL_BUTTON}>
                {t('records.cover.discard')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}
