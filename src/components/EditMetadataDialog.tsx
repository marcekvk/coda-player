import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { ImagePlus, Loader2, Search, X } from 'lucide-react';
import { isLocalCoverRef, saveCoverForTrack } from '../adapters/localCovers';
import { fetchCoverImage, searchRecordings } from '../adapters/musicBrainz';
import type { MusicBrainzSuggestion } from '../adapters/musicBrainz';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';
import { formatDuration, sourceLabel } from '../utils/formatters';
import { buildMetadataPatch, formFromTrack, validateMetadataForm } from '../utils/metadataForm';
import type { MetadataFormErrors, MetadataFormValues } from '../utils/metadataForm';
import { CoverImage } from './TrackTable';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const INPUT_CLASS =
  'w-full rounded-lg border border-coda-border bg-coda-base px-3 py-2 text-sm text-coda-text placeholder:text-coda-textMuted focus:border-coda-accentText focus:outline-none focus-visible:ring-1 focus-visible:ring-coda-accentText';
const LABEL_CLASS = 'mb-1 block text-sm text-coda-textMuted';
const ERROR_CLASS = 'mt-1 text-xs text-coda-danger';
const SECONDARY_BUTTON = `inline-flex items-center gap-1.5 rounded-lg border border-coda-border px-3 py-1.5 text-sm text-coda-text transition-colors hover:bg-coda-base disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`;

type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; items: MusicBrainzSuggestion[] }
  | { status: 'error'; message: string };

type CoverOffer =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'found'; blob: Blob };

/** Object-URL für einen Blob; wird beim Wechsel und Entfernen freigegeben. */
function useBlobUrl(blob: Blob | null): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob || typeof URL.createObjectURL !== 'function') {
      setUrl('');
      return;
    }
    const created = URL.createObjectURL(blob);
    setUrl(created);
    return () => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(created);
      }
    };
  }, [blob]);
  return url;
}

/** Ein Online-Cover (http-URL) einer Quelle lässt sich nicht ersetzen; lokale und fehlende Cover schon. */
export function canReplaceCover(track: CodaTrack): boolean {
  const remote = track.coverUrl !== '' && !isLocalCoverRef(track.coverUrl);
  return !remote || track.sources.every((source) => source === 'local');
}

function suggestionDetails(item: MusicBrainzSuggestion): string {
  return [
    item.album || null,
    item.year ? String(item.year) : null,
    item.durationSec ? formatDuration(item.durationSec) : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

export interface EditMetadataDialogProps {
  track: CodaTrack;
  onClose: () => void;
  /** Austauschbar für Tests. */
  search?: typeof searchRecordings;
  loadCover?: typeof fetchCoverImage;
}

/**
 * Bearbeitet die Metadaten eines Titels nur in Coda (die Audiodatei bleibt unverändert) und kann
 * Vorschläge von MusicBrainz samt Cover übernehmen. Gespeichert wird erst per "Speichern".
 */
export function EditMetadataDialog({
  track,
  onClose,
  search = searchRecordings,
  loadCover = fetchCoverImage,
}: EditMetadataDialogProps) {
  const t = useT();
  const updateTrackMetadata = useCodaStore((s) => s.updateTrackMetadata);
  const baseId = useId();
  const id = (name: string) => `${baseId}-${name}`;
  const [values, setValues] = useState<MetadataFormValues>(() => formFromTrack(track));
  const [errors, setErrors] = useState<MetadataFormErrors>({});
  const [includeAlbum, setIncludeAlbum] = useState(true);
  const [searchState, setSearchState] = useState<SearchState>({ status: 'idle' });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [coverOffer, setCoverOffer] = useState<CoverOffer | null>(null);
  const [pendingCover, setPendingCover] = useState<Blob | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);
  const offerUrl = useBlobUrl(coverOffer?.status === 'found' ? coverOffer.blob : null);
  const pendingUrl = useBlobUrl(pendingCover);
  const coverEditable = canReplaceCover(track);
  const externalSources = track.sources.filter((source) => source !== 'local');

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(
    () => () => {
      requestRef.current += 1; // laufende Antworten nach dem Schließen verwerfen
    },
    [],
  );

  const update = (key: keyof MetadataFormValues, value: string) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const handleSearch = async () => {
    const ticket = ++requestRef.current;
    setSearchState({ status: 'loading' });
    setSelectedId(null);
    setCoverOffer(null);
    try {
      const items = await search({
        title: values.title,
        artist: values.artist,
        album: includeAlbum ? values.album : '',
      });
      if (ticket === requestRef.current) {
        setSearchState({ status: 'done', items });
      }
    } catch (error) {
      if (ticket === requestRef.current) {
        setSearchState({
          status: 'error',
          message: error instanceof Error ? error.message : t('meta.err.search'),
        });
      }
    }
  };

  const handleSelectSuggestion = (item: MusicBrainzSuggestion) => {
    setSelectedId(item.id);
    setValues((prev) => ({
      ...prev,
      title: item.title,
      artist: item.artist || prev.artist,
      album: item.album || prev.album,
      albumArtist: item.albumArtist ?? prev.albumArtist,
      trackNumber: item.trackNumber?.toString() ?? prev.trackNumber,
      discNumber: item.discNumber?.toString() ?? prev.discNumber,
      year: item.year?.toString() ?? prev.year,
    }));
    setErrors({});
    const ticket = ++requestRef.current;
    if (!coverEditable || !item.releaseId) {
      setCoverOffer(null);
      return;
    }
    setCoverOffer({ status: 'loading' });
    void loadCover(item.releaseId).then((blob) => {
      if (ticket === requestRef.current) {
        setCoverOffer(blob ? { status: 'found', blob } : { status: 'none' });
      }
    });
  };

  const handleFileChosen = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    if (!file.type.startsWith('image/')) {
      setSaveError(t('meta.err.notImage'));
      return;
    }
    setSaveError(null);
    setPendingCover(file);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = validateMetadataForm(values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    let coverUrl: string | undefined;
    if (pendingCover) {
      try {
        coverUrl = await saveCoverForTrack(track.id, pendingCover);
      } catch {
        setSaveError(t('meta.err.coverSave'));
        setSaving(false);
        return;
      }
    }
    updateTrackMetadata(
      track.id,
      { ...buildMetadataPatch(values), ...(coverUrl ? { coverUrl } : {}) },
      { userEdit: true },
    );
    onClose();
  };

  const field = (
    key: keyof MetadataFormValues,
    label: string,
    options: { inputMode?: 'numeric'; ref?: typeof titleRef } = {},
  ) => (
    <div>
      <label htmlFor={id(key)} className={LABEL_CLASS}>
        {label}
      </label>
      <input
        ref={options.ref}
        id={id(key)}
        type="text"
        inputMode={options.inputMode}
        value={values[key]}
        onChange={(event) => update(key, event.target.value)}
        aria-invalid={errors[key] ? true : undefined}
        aria-describedby={errors[key] ? id(`${key}-error`) : undefined}
        className={INPUT_CLASS}
      />
      {errors[key] ? (
        <p id={id(`${key}-error`)} className={ERROR_CLASS}>
          {errors[key]}
        </p>
      ) : null}
    </div>
  );

  const shownCoverUrl = pendingUrl || track.coverUrl;
  const searchDisabled = values.title.trim() === '' || searchState.status === 'loading';

  return createPortal(
    // Der Dialog liegt im React-Baum unter einer klickbaren Tabellenzeile; Klicks dürfen sie nicht erreichen.
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overflow-x-hidden bg-coda-scrim/60 p-4"
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={id('heading')}
        className="my-auto w-full min-w-0 max-w-2xl rounded-xl border border-coda-border bg-coda-surface p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id={id('heading')} className="text-lg font-semibold tracking-tight text-coda-text">
              {t('meta.heading')}
            </h2>
            <p className="mt-1 text-xs text-coda-textMuted">
              {t('meta.intro')}
              {externalSources.length > 0
                ? t('meta.introExternal', { sources: externalSources.map((s) => sourceLabel(s)).join(', ') })
                : t('meta.introLocal')}
            </p>
          </div>
          <Tooltip label={t('common.closeDialog')} align="end" placement="bottom">
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.closeDialog')}
              className={`rounded p-1 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} noValidate className="mt-4 space-y-5">
          <div className="flex items-start gap-4">
            <div className="shrink-0 space-y-2">
              <CoverImage src={shownCoverUrl} alt={t('meta.coverCurrent')} className="h-24 w-24" seed={track.id} />
              {coverEditable ? (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    aria-label={t('meta.coverFileInput')}
                    onChange={handleFileChosen}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className={SECONDARY_BUTTON}
                  >
                    <ImagePlus className="h-4 w-4" aria-hidden="true" />
                    {t('meta.coverReplace')}
                  </button>
                </>
              ) : null}
            </div>
            <div className="min-w-0 flex-1 text-xs text-coda-textMuted">
              {coverEditable ? (
                pendingCover ? (
                  <p role="status">
                    {t('meta.coverPending')}{' '}
                    <button
                      type="button"
                      onClick={() => setPendingCover(null)}
                      className={`rounded underline hover:text-coda-text ${FOCUS_RING}`}
                    >
                      {t('meta.coverDiscard')}
                    </button>
                  </p>
                ) : (
                  <p>{t('meta.coverLocalNote')}</p>
                )
              ) : (
                <p>{t('meta.coverRemoteNote')}</p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">{field('title', t('meta.field.title'), { ref: titleRef })}</div>
            {field('artist', t('meta.field.artist'))}
            {field('album', t('meta.field.album'))}
            {field('albumArtist', t('meta.field.albumArtist'))}
            {field('year', t('meta.field.year'), { inputMode: 'numeric' })}
            {field('trackNumber', t('meta.field.trackNumber'), { inputMode: 'numeric' })}
            {field('discNumber', t('meta.field.discNumber'), { inputMode: 'numeric' })}
          </div>

          <section aria-labelledby={id('suggest-heading')} className="rounded-lg border border-coda-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id={id('suggest-heading')} className="text-sm font-medium text-coda-text">
                {t('meta.suggestHeading')}
              </h3>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs text-coda-textMuted">
                  <input
                    type="checkbox"
                    checked={includeAlbum}
                    onChange={(event) => setIncludeAlbum(event.target.checked)}
                  />
                  {t('meta.includeAlbum')}
                </label>
                <button
                  type="button"
                  onClick={() => void handleSearch()}
                  disabled={searchDisabled}
                  className={SECONDARY_BUTTON}
                >
                  {searchState.status === 'loading' ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Search className="h-4 w-4" aria-hidden="true" />
                  )}
                  {t('meta.search')}
                </button>
              </div>
            </div>

            <div aria-live="polite" className="mt-2">
              {searchState.status === 'loading' ? (
                <p className="text-xs text-coda-textMuted">{t('meta.searching')}</p>
              ) : null}
              {searchState.status === 'error' ? (
                <p role="alert" className="text-xs text-coda-danger">
                  {searchState.message}
                </p>
              ) : null}
              {searchState.status === 'done' && searchState.items.length === 0 ? (
                <p className="text-xs text-coda-textMuted">
                  {t('meta.noResults')}
                </p>
              ) : null}
            </div>

            {searchState.status === 'done' && searchState.items.length > 0 ? (
              <ul className="mt-2 max-h-56 divide-y divide-coda-border overflow-y-auto rounded border border-coda-border">
                {searchState.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-pressed={selectedId === item.id}
                      onClick={() => handleSelectSuggestion(item)}
                      className={`block w-full px-3 py-2 text-left text-sm transition-colors hover:bg-coda-base ${FOCUS_RING} ${
                        selectedId === item.id ? 'bg-coda-base' : ''
                      }`}
                    >
                      <span className="block truncate font-medium text-coda-text">
                        {item.title}
                        {item.artist ? ` – ${item.artist}` : ''}
                      </span>
                      <span className="block truncate text-xs text-coda-textMuted">
                        {suggestionDetails(item) || t('meta.noRelease')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {coverOffer ? (
              <div className="mt-3 flex items-center gap-3 text-xs text-coda-textMuted">
                {coverOffer.status === 'loading' ? <p>{t('meta.coverLoading')}</p> : null}
                {coverOffer.status === 'none' ? <p>{t('meta.coverNone')}</p> : null}
                {coverOffer.status === 'found' ? (
                  <>
                    <CoverImage src={offerUrl} alt={t('meta.coverOffer')} className="h-16 w-16" />
                    <button
                      type="button"
                      onClick={() => setPendingCover(coverOffer.blob)}
                      disabled={pendingCover === coverOffer.blob}
                      className={SECONDARY_BUTTON}
                    >
                      {pendingCover === coverOffer.blob ? t('meta.coverTaken') : t('meta.coverTake')}
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
          </section>

          {saveError ? (
            <p role="alert" className="text-sm text-coda-danger">
              {saveError}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`rounded-lg bg-coda-accent px-4 py-1.5 text-sm font-medium text-coda-onAccent transition-colors hover:bg-coda-accentHover disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`}
            >
              {t('common.save')}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
