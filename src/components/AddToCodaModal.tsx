import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { CheckCircle2, Sparkles, X } from 'lucide-react';
import { t as translateNow } from '../i18n';
import { useT } from '../i18n/react';
import { normalizeIsrc, useCodaStore } from '../store/useCodaStore';
import type { AddTrackResult } from '../store/useCodaStore';
import { Tooltip } from './Tooltip';
import type { CodaSource } from '../types/music';
import { generateFakeIsrc, parseDuration, sourceLabel } from '../utils/formatters';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const INPUT_CLASS =
  'w-full rounded-lg border border-coda-border bg-coda-base px-3 py-2 text-sm text-coda-text placeholder:text-coda-textMuted focus:border-coda-accentText focus:outline-none focus-visible:ring-1 focus-visible:ring-coda-accentText';
const LABEL_CLASS = 'mb-1 block text-sm text-coda-textMuted';
const ERROR_CLASS = 'mt-1 text-xs text-coda-danger';

const SOURCE_OPTIONS: CodaSource[] = ['local', 'spotify', 'tidal', 'apple'];

interface FormState {
  title: string;
  artist: string;
  album: string;
  duration: string;
  isrc: string;
  source: CodaSource;
  coverUrl: string;
}

type FormErrors = Partial<Record<'title' | 'artist' | 'duration' | 'isrc', string>>;

const EMPTY_FORM: FormState = {
  title: '',
  artist: '',
  album: '',
  duration: '',
  isrc: '',
  source: 'local',
  coverUrl: '',
};

function validate(form: FormState): { errors: FormErrors; durationSec: number; isrc: string } {
  const errors: FormErrors = {};
  if (!form.title.trim()) {
    errors.title = translateNow('addTrack.err.title');
  }
  if (!form.artist.trim()) {
    errors.artist = translateNow('addTrack.err.artist');
  }
  const durationSec = parseDuration(form.duration);
  if (durationSec === null || durationSec <= 0) {
    errors.duration = translateNow('addTrack.err.duration');
  }
  const isrc = normalizeIsrc(form.isrc);
  if (!/^[A-Z0-9]{12}$/.test(isrc)) {
    errors.isrc = translateNow('addTrack.err.isrc');
  }
  return { errors, durationSec: durationSec ?? 0, isrc };
}

export interface AddToCodaModalProps {
  open: boolean;
  onClose: () => void;
}

export function AddToCodaModal({ open, onClose }: AddToCodaModalProps) {
  const t = useT();
  const addTrackToCoda = useCodaStore((s) => s.addTrackToCoda);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [result, setResult] = useState<AddTrackResult | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const baseId = useId();
  const ids = {
    heading: `${baseId}-heading`,
    title: `${baseId}-title`,
    artist: `${baseId}-artist`,
    album: `${baseId}-album`,
    duration: `${baseId}-duration`,
    isrc: `${baseId}-isrc`,
    source: `${baseId}-source`,
    cover: `${baseId}-cover`,
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    setForm(EMPTY_FORM);
    setErrors({});
    setResult(null);
    titleRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validate(form);
    setErrors(validation.errors);
    if (Object.keys(validation.errors).length > 0) {
      setResult(null);
      return;
    }
    setResult(
      addTrackToCoda({
        isrc: validation.isrc,
        title: form.title.trim(),
        artist: form.artist.trim(),
        album: form.album.trim(),
        durationSec: validation.durationSec,
        coverUrl: form.coverUrl.trim(),
        source: form.source,
      }),
    );
    setForm(EMPTY_FORM);
    titleRef.current?.focus();
  };

  const handleGenerateIsrc = () => {
    update('isrc', generateFakeIsrc());
    setErrors((prev) => ({ ...prev, isrc: undefined }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overflow-x-hidden bg-coda-scrim/60 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={ids.heading}
        className="my-auto w-full min-w-0 max-w-lg rounded-xl border border-coda-border bg-coda-surface p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id={ids.heading} className="text-lg font-semibold tracking-tight text-coda-text">
            {t('addTrack.heading')}
          </h2>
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

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
          <div>
            <label htmlFor={ids.title} className={LABEL_CLASS}>
              {t('addTrack.title')}
            </label>
            <input
              ref={titleRef}
              id={ids.title}
              type="text"
              value={form.title}
              onChange={(event) => update('title', event.target.value)}
              aria-invalid={errors.title ? true : undefined}
              className={INPUT_CLASS}
            />
            {errors.title ? <p className={ERROR_CLASS}>{errors.title}</p> : null}
          </div>

          <div>
            <label htmlFor={ids.artist} className={LABEL_CLASS}>
              {t('addTrack.artist')}
            </label>
            <input
              id={ids.artist}
              type="text"
              value={form.artist}
              onChange={(event) => update('artist', event.target.value)}
              aria-invalid={errors.artist ? true : undefined}
              className={INPUT_CLASS}
            />
            {errors.artist ? <p className={ERROR_CLASS}>{errors.artist}</p> : null}
          </div>

          <div>
            <label htmlFor={ids.album} className={LABEL_CLASS}>
              {t('addTrack.album')}
            </label>
            <input
              id={ids.album}
              type="text"
              value={form.album}
              onChange={(event) => update('album', event.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={ids.duration} className={LABEL_CLASS}>
                {t('addTrack.duration')}
              </label>
              <input
                id={ids.duration}
                type="text"
                inputMode="numeric"
                placeholder="3:45"
                value={form.duration}
                onChange={(event) => update('duration', event.target.value)}
                aria-invalid={errors.duration ? true : undefined}
                className={INPUT_CLASS}
              />
              {errors.duration ? <p className={ERROR_CLASS}>{errors.duration}</p> : null}
            </div>
            <div>
              <label htmlFor={ids.source} className={LABEL_CLASS}>
                {t('addTrack.source')}
              </label>
              <select
                id={ids.source}
                value={form.source}
                onChange={(event) => update('source', event.target.value as CodaSource)}
                className={`${INPUT_CLASS}`}
              >
                {SOURCE_OPTIONS.map((source) => (
                  <option key={source} value={source}>
                    {sourceLabel(source)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor={ids.isrc} className={LABEL_CLASS}>
              {t('addTrack.isrc')}
            </label>
            <div className="flex gap-2">
              <input
                id={ids.isrc}
                type="text"
                placeholder={t('addTrack.isrcPlaceholder')}
                value={form.isrc}
                onChange={(event) => update('isrc', event.target.value)}
                aria-invalid={errors.isrc ? true : undefined}
                className={INPUT_CLASS}
              />
              <button
                type="button"
                onClick={handleGenerateIsrc}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-coda-border px-3 py-2 text-sm text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {t('addTrack.generate')}
              </button>
            </div>
            {errors.isrc ? <p className={ERROR_CLASS}>{errors.isrc}</p> : null}
          </div>

          <div>
            <label htmlFor={ids.cover} className={LABEL_CLASS}>
              {t('addTrack.cover')}
            </label>
            <input
              id={ids.cover}
              type="url"
              placeholder="https://…"
              value={form.coverUrl}
              onChange={(event) => update('coverUrl', event.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          {result ? (
            <p
              role="status"
              className="flex items-center gap-2 rounded-lg border border-coda-border bg-coda-base px-3 py-2 text-sm text-coda-text"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-coda-accentText" aria-hidden="true" />
              {result.status === 'created' ? t('addTrack.created') : t('addTrack.merged')}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className={`rounded-lg border border-coda-border px-4 py-2 text-sm text-coda-text transition-colors hover:bg-coda-base ${FOCUS_RING}`}
            >
              {t('addTrack.done')}
            </button>
            <button
              type="submit"
              className={`rounded-lg bg-coda-accent px-4 py-2 text-sm font-medium text-coda-onAccent transition-colors hover:bg-coda-accentHover ${FOCUS_RING}`}
            >
              {t('addTrack.submit')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
