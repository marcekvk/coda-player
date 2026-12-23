import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { fetchReleaseTags } from '../adapters/musicBrainzReleases';
import { deleteRecordCover, saveRecordCover } from '../adapters/recordCovers';
import { fetchSpotifyArtist } from '../enrich/spotifyArtist';
import { useT } from '../i18n/react';
import type { TFunction } from '../i18n/react';
import type { MessageKey } from '../i18n';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useCodaStore } from '../store/useCodaStore';
import type { CollectionRecord, RecordFormat } from '../types/music';
import {
  DEFAULT_RECORD_SIZE,
  MAX_RECORD_DISCS,
  MAX_RECORD_FIELD_LENGTH,
  MAX_RECORD_LP_LENGTH,
  MAX_RECORD_SIZE_LENGTH,
  RECORD_FORMATS,
  RECORD_RPMS,
  RECORD_SIZES,
  collectTagSuggestions,
} from '../utils/records';
import type { RecordInput, RecordInputError, RecordTextField } from '../utils/records';
import { recordLinks } from '../utils/recordAlbums';
import { RECORD_FORMAT_LABEL_KEYS } from '../utils/recordsCsv';
import { ChipInput } from './ChipInput';
import { FormActions, FormDialog, INPUT_CLASS, LABEL_CLASS } from './CreateDialogs';
import { RecordCoverField } from './RecordCoverField';
import { useRecordFilesImport } from './RecordFilesImport';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const SMALL_BUTTON = `inline-flex items-center gap-1.5 rounded-lg border border-coda-border px-3 py-1.5 text-sm text-coda-text transition-colors hover:bg-coda-base disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`;
const OTHER_SIZE = '__other';

const FIELD_LABEL_KEYS = {
  artist: 'records.form.artist',
  album: 'records.form.album',
  label: 'records.form.label',
  notes: 'records.form.notes',
  coverUrl: 'records.col.cover',
  lpNumber: 'records.form.lpNumber',
  formatSize: 'records.form.size',
} as const satisfies Record<RecordTextField, MessageKey>;

/** Name eines Textfeldes (für "zu lang"-Meldungen). */
export function recordFieldLabel(t: TFunction, field: RecordTextField): string {
  return t(FIELD_LABEL_KEYS[field]);
}

const TOO_LONG_LIMITS: Record<RecordTextField, number> = {
  artist: MAX_RECORD_FIELD_LENGTH,
  album: MAX_RECORD_FIELD_LENGTH,
  label: MAX_RECORD_FIELD_LENGTH,
  notes: MAX_RECORD_FIELD_LENGTH,
  coverUrl: MAX_RECORD_FIELD_LENGTH,
  lpNumber: MAX_RECORD_LP_LENGTH,
  formatSize: MAX_RECORD_SIZE_LENGTH,
};

/** Höchstlänge eines Textfeldes (für "zu lang"-Meldungen). */
export const recordFieldLimit = (field: RecordTextField): number => TOO_LONG_LIMITS[field];

/** Meldung zu einem Eingabefehler (Formular). */
export function recordErrorText(t: TFunction, error: RecordInputError): string {
  switch (error.code) {
    case 'artist-required':
      return t('records.error.artist');
    case 'album-required':
      return t('records.error.album');
    case 'bad-year':
      return t('records.error.year');
    case 'bad-format':
      return t('records.error.format');
    case 'bad-cover':
      return t('records.error.cover');
    case 'bad-rpm':
      return t('records.error.rpm');
    case 'bad-disc-count':
      return t('records.error.discCount', { max: MAX_RECORD_DISCS });
    case 'not-found':
      return t('records.error.notFound');
    case 'too-long':
      return t('records.error.tooLong', { field: recordFieldLabel(t, error.field), max: recordFieldLimit(error.field) });
  }
}

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export interface RecordDialogProps {
  /** Gesetzt = bearbeiten, sonst neu anlegen. */
  record?: CollectionRecord;
  /** `cover`: der Fokus startet beim Cover (Menü "Cover suchen oder ändern"), sonst beim Künstler. */
  initialFocus?: 'cover';
  onClose: () => void;
}

/**
 * Maske "Platte hinzufügen" bzw. "Platte bearbeiten": LP-Nummer, Künstler und Album (Pflicht), Jahr, Label, Format (Art)
 * und Größe, RPM, LP-Anzahl, Genre und Stil (Chips mit Vorschlägen), Notiz, Cover (hochladen oder suchen) und, beim Bearbeiten,
 * die verknüpften Audiodateien ("Audiodateien hinzufügen") sowie Löschen (mit Rückfrage). Standardwerte des Formulars:
 * Größe 12", LP-Anzahl 1.
 */
export function RecordDialog({ record, initialFocus, onClose }: RecordDialogProps) {
  const t = useT();
  const baseId = useId();
  const addRecord = useCodaStore((s) => s.addRecord);
  const updateRecord = useCodaStore((s) => s.updateRecord);
  const removeRecord = useCodaStore((s) => s.removeRecord);
  const records = useCodaStore((s) => s.records);
  const tracks = useCodaStore((s) => s.tracks);
  const spotifyConnected = useSpotifyStore((s) => s.connected);
  const filesImport = useRecordFilesImport();

  const initialSize = record?.formatSize ?? (record ? '' : DEFAULT_RECORD_SIZE);
  const sizeIsStandard = RECORD_SIZES.includes(initialSize) || initialSize === '';
  const [lpNumber, setLpNumber] = useState(record?.lpNumber ?? '');
  const [artist, setArtist] = useState(record?.artist ?? '');
  const [album, setAlbum] = useState(record?.album ?? '');
  const [year, setYear] = useState(record?.year === undefined ? '' : String(record.year));
  const [label, setLabel] = useState(record?.label ?? '');
  const [format, setFormat] = useState<RecordFormat>(record?.format ?? 'vinyl');
  const [sizeChoice, setSizeChoice] = useState(sizeIsStandard ? initialSize : OTHER_SIZE);
  const [sizeOther, setSizeOther] = useState(sizeIsStandard ? '' : initialSize);
  const [rpm, setRpm] = useState(record?.rpm === undefined ? '' : String(record.rpm));
  const [discCount, setDiscCount] = useState(record?.discCount === undefined ? '1' : String(record.discCount));
  const [genres, setGenres] = useState<string[]>(record?.genres ?? []);
  const [styles, setStyles] = useState<string[]>(record?.styles ?? []);
  const [notes, setNotes] = useState(record?.notes ?? '');
  const [mbReleaseId, setMbReleaseId] = useState<string | null>(record?.mbReleaseId ?? null);
  const [staged, setStaged] = useState<Blob | null>(null);
  const [coverRemoved, setCoverRemoved] = useState(false);
  const [extraTags, setExtraTags] = useState<string[]>([]);
  const [suggestState, setSuggestState] = useState<'idle' | 'busy'>('idle');
  const [suggestMessage, setSuggestMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const artistRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const coverButton = initialFocus === 'cover' ? coverRef.current?.querySelector<HTMLElement>('button') : null;
    if (coverButton) {
      coverButton.scrollIntoView?.({ block: 'center' });
      coverButton.focus({ preventScroll: true });
    } else {
      artistRef.current?.focus();
    }
    // Nur beim Öffnen.
  }, []);

  const genreSuggestions = useMemo(() => collectTagSuggestions(records, 'genres', extraTags, genres), [records, extraTags, genres]);
  const styleSuggestions = useMemo(() => collectTagSuggestions(records, 'styles', extraTags, styles), [records, extraTags, styles]);

  const links = useMemo(() => recordLinks(records, tracks), [records, tracks]);
  const fileCount = record ? (links.get(record.id)?.files.length ?? 0) : 0;
  const canSuggest = mbReleaseId !== null || spotifyConnected;

  const sizeValue = sizeChoice === OTHER_SIZE ? sizeOther : sizeChoice;

  const handleSuggest = async () => {
    setSuggestState('busy');
    setSuggestMessage(null);
    const names: string[] = [];
    let failure: string | null = null;
    if (mbReleaseId !== null) {
      try {
        names.push(...(await fetchReleaseTags(mbReleaseId)));
      } catch (suggestError) {
        failure = suggestError instanceof Error ? suggestError.message : null;
      }
    }
    if (spotifyConnected && artist.trim() !== '') {
      try {
        const result = await fetchSpotifyArtist(artist, { isConnected: () => useSpotifyStore.getState().connected });
        if (result.status === 'found') {
          names.push(...result.artist.genres.map(capitalize));
        }
      } catch {
        // Spotify ist nur eine zusätzliche Quelle; Fehler bleiben still.
      }
    }
    setExtraTags((current) => [...current, ...names]);
    setSuggestMessage(names.length > 0 ? t('records.suggest.found', { count: names.length }) : (failure ?? t('records.suggest.none')));
    setSuggestState('idle');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    const input: RecordInput = {
      lpNumber,
      artist,
      album,
      year,
      label,
      format,
      formatSize: sizeValue,
      rpm: rpm === '' ? null : rpm,
      discCount,
      genres,
      styles,
      notes,
      mbReleaseId,
    };
    const result = record ? updateRecord(record.id, input) : addRecord(input);
    if (!result.ok) {
      setError(recordErrorText(t, result.error));
      return;
    }
    setSaving(true);
    try {
      if (staged) {
        // Das Bild liegt in IndexedDB (Schlüssel = Platten-ID); im Store steht nur der Verweis.
        const ref = await saveRecordCover(result.id, staged);
        updateRecord(result.id, { coverUrl: ref });
      } else if (coverRemoved && record?.coverUrl) {
        await deleteRecordCover(result.id);
        updateRecord(result.id, { coverUrl: '' });
      }
    } catch {
      // Die Platte ist gespeichert; nur das Cover ließ sich nicht ablegen.
      setSaving(false);
      setError(t('records.cover.err.save'));
      return;
    }
    onClose();
  };

  const handleDelete = () => {
    if (!record) {
      return;
    }
    if (window.confirm(t('records.confirmDelete', { album: record.album, artist: record.artist }))) {
      removeRecord(record.id);
      void deleteRecordCover(record.id);
      onClose();
    }
  };

  const field = (
    id: string,
    labelText: string,
    value: string,
    onChange: (value: string) => void,
    extra?: { inputMode?: 'numeric'; maxLength?: number; ref?: boolean },
  ) => (
    <div>
      <label htmlFor={`${baseId}-${id}`} className={LABEL_CLASS}>
        {labelText}
      </label>
      <input
        id={`${baseId}-${id}`}
        ref={extra?.ref ? artistRef : undefined}
        type="text"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setError(null);
        }}
        autoComplete="off"
        maxLength={extra?.maxLength ?? MAX_RECORD_FIELD_LENGTH}
        inputMode={extra?.inputMode}
        className={INPUT_CLASS}
      />
    </div>
  );

  return (
    <FormDialog heading={record ? t('records.form.editHeading') : t('records.form.addHeading')} onClose={onClose} wide>
      {/* Dateifeld und Import-Dialog stehen außerhalb des Formulars: verschachtelte Formulare gäbe es sonst. */}
      {filesImport.element}
      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {field('lp', t('records.form.lpNumber'), lpNumber, setLpNumber, { maxLength: MAX_RECORD_LP_LENGTH })}
          {field('year', t('records.form.year'), year, setYear, { inputMode: 'numeric', maxLength: 4 })}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {field('artist', t('records.form.artist'), artist, setArtist, { ref: true })}
          {field('album', t('records.form.album'), album, setAlbum)}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {field('label', t('records.form.label'), label, setLabel)}
          <div>
            <label htmlFor={`${baseId}-format`} className={LABEL_CLASS}>
              {t('records.form.format')}
            </label>
            <select
              id={`${baseId}-format`}
              value={format}
              onChange={(event) => setFormat(event.target.value as RecordFormat)}
              className={INPUT_CLASS}
            >
              {RECORD_FORMATS.map((id) => (
                <option key={id} value={id}>
                  {t(RECORD_FORMAT_LABEL_KEYS[id])}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor={`${baseId}-size`} className={LABEL_CLASS}>
              {t('records.form.size')}
            </label>
            <select
              id={`${baseId}-size`}
              value={sizeChoice}
              onChange={(event) => setSizeChoice(event.target.value)}
              className={INPUT_CLASS}
            >
              <option value="">{t('records.form.none')}</option>
              {RECORD_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
              <option value={OTHER_SIZE}>{t('records.form.sizeOther')}</option>
            </select>
          </div>
          {sizeChoice === OTHER_SIZE
            ? field('size-other', t('records.form.sizeOtherLabel'), sizeOther, setSizeOther, { maxLength: MAX_RECORD_SIZE_LENGTH })
            : null}
          <div>
            <label htmlFor={`${baseId}-rpm`} className={LABEL_CLASS}>
              {t('records.form.rpm')}
            </label>
            <select id={`${baseId}-rpm`} value={rpm} onChange={(event) => setRpm(event.target.value)} className={INPUT_CLASS}>
              <option value="">{t('records.form.none')}</option>
              {RECORD_RPMS.map((value) => (
                <option key={value} value={String(value)}>
                  {value}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${baseId}-discs`} className={LABEL_CLASS}>
              {t('records.form.discCount')}
            </label>
            <input
              id={`${baseId}-discs`}
              type="number"
              min={1}
              max={MAX_RECORD_DISCS}
              value={discCount}
              onChange={(event) => {
                setDiscCount(event.target.value);
                setError(null);
              }}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <ChipInput
          label={t('records.form.genre')}
          values={genres}
          onChange={setGenres}
          suggestions={genreSuggestions}
          placeholder={t('records.form.genrePlaceholder')}
        />
        <ChipInput
          label={t('records.form.style')}
          values={styles}
          onChange={setStyles}
          suggestions={styleSuggestions}
          placeholder={t('records.form.stylePlaceholder')}
        />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleSuggest()}
            disabled={!canSuggest || suggestState === 'busy'}
            className={SMALL_BUTTON}
          >
            {suggestState === 'busy' ? t('records.suggest.busy') : t('records.suggest.fetch')}
          </button>
          <p role="status" className="min-w-0 flex-1 text-xs text-coda-textMuted">
            {suggestMessage ?? (canSuggest ? t('records.suggest.hint') : t('records.suggest.needsRelease'))}
          </p>
        </div>

        {field('notes', t('records.form.notes'), notes, setNotes)}

        <div ref={coverRef}>
          <RecordCoverField
            recordId={record?.id}
            artist={artist}
            album={album}
            coverUrl={record?.coverUrl ?? ''}
            staged={staged}
            removed={coverRemoved}
            onStage={(blob, releaseId) => {
              setStaged(blob);
              setCoverRemoved(false);
              if (releaseId) {
                setMbReleaseId(releaseId);
              }
            }}
            onRemove={() => {
              setStaged(null);
              setCoverRemoved(true);
            }}
            onRelease={setMbReleaseId}
          />
        </div>

        {record ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-coda-border p-3">
            <p className="min-w-0 flex-1 text-sm text-coda-text">
              {fileCount > 0 ? t('records.files.count', { count: fileCount }) : t('records.files.none')}
            </p>
            <button type="button" onClick={() => filesImport.start(record)} className={SMALL_BUTTON}>
              {t('records.files.add')}
            </button>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-coda-textMuted">
            {error}
          </p>
        ) : null}
        {record ? (
          <div>
            <button type="button" onClick={handleDelete} className={SMALL_BUTTON}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {t('records.form.delete')}
            </button>
          </div>
        ) : null}
        <FormActions
          submitLabel={record ? t('common.save') : t('records.form.add')}
          disabled={artist.trim() === '' || album.trim() === '' || saving}
          onCancel={onClose}
        />
      </form>
    </FormDialog>
  );
}
