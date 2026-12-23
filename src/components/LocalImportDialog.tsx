import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import type { ImportFallback } from '../adapters/localImport';
import { useT } from '../i18n/react';
import { selectLibraryPath, useProfileStore } from '../profile/useProfileStore';
import { chooseLibraryFolder, importAudioFiles } from '../localSources/importFiles';
import type { ImportReport } from '../localSources/importFiles';
import type { ImportMode } from '../localSources/tauriLocal';
import { shortenPath } from './LocalFoldersPanel';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const PRIMARY_BUTTON = `rounded-lg bg-coda-accent px-4 py-2 text-sm font-medium text-coda-onAccent transition-colors hover:bg-coda-accentHover disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`;
const SECONDARY_BUTTON = `rounded-lg border border-coda-border px-4 py-2 text-sm text-coda-text transition-colors hover:bg-coda-base ${FOCUS_RING}`;

const MODES: readonly ImportMode[] = ['link', 'copy', 'move'];

export interface LocalImportDialogProps {
  /** Vom Dateidialog gewählte Dateien. */
  paths: readonly string[];
  onClose: () => void;
  onDone: (report: ImportReport) => void;
  /** Platte der Plattensammlung: Album und Künstler, falls die Tags beides nicht nennen. */
  fallback?: ImportFallback;
}

/**
 * Nach der Dateiauswahl: verbinden (bleibt am Ort), in den Musikordner kopieren oder dorthin verschieben.
 * Kopieren und Verschieben brauchen einen festgelegten Musikordner; er lässt sich hier gleich wählen.
 */
export function LocalImportDialog({ paths, onClose, onDone, fallback }: LocalImportDialogProps) {
  const t = useT();
  const libraryPath = useProfileStore(selectLibraryPath);
  const [mode, setMode] = useState<ImportMode>('link');
  const [busy, setBusy] = useState(false);
  const [libraryMessage, setLibraryMessage] = useState<string | null>(null);
  const titleId = useId();
  const hasLibrary = libraryPath !== '';

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [busy, onClose]);

  const chooseLibrary = async () => {
    setLibraryMessage(null);
    const outcome = await chooseLibraryFolder(t('import.library.dialog'));
    if (outcome.status === 'inside' || outcome.status === 'contains') {
      setLibraryMessage(t('import.library.overlap', { name: outcome.otherName }));
    } else if (outcome.status === 'error') {
      setLibraryMessage(t('import.library.error'));
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    const report = await importAudioFiles([...paths], mode, fallback);
    setBusy(false);
    onDone(report);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-coda-base/70 p-4 pt-24" onMouseDown={busy ? undefined : onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        onMouseDown={(event) => event.stopPropagation()}
        className="w-full max-w-lg space-y-5 rounded-xl border border-coda-border bg-coda-surface p-5 shadow-pop"
      >
        <div>
          <h2 id={titleId} className="text-lg font-semibold tracking-tight text-coda-text">
            {t('import.choice.title')}
          </h2>
          <p className="mt-1 text-sm text-coda-textMuted">{t('import.choice.count', { count: paths.length })}</p>
        </div>

        <fieldset className="space-y-2">
          <legend className="sr-only">{t('import.choice.title')}</legend>
          {MODES.map((id) => {
            const disabled = id !== 'link' && !hasLibrary;
            const checked = mode === id;
            return (
              <label
                key={id}
                className={`flex items-start gap-3 rounded-lg border p-3 transition-colors ${
                  checked ? 'border-coda-accentText bg-coda-base' : 'border-coda-border'
                } ${disabled ? 'opacity-50' : 'cursor-pointer hover:bg-coda-base'}`}
              >
                <input
                  type="radio"
                  name="import-mode"
                  value={id}
                  checked={checked}
                  disabled={disabled || busy}
                  onChange={() => setMode(id)}
                  className="mt-1 h-4 w-4 shrink-0 accent-coda-accentText"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-coda-text">{t(`import.choice.${id}.title`)}</span>
                  <span className="mt-0.5 block text-xs text-coda-textMuted">{t(`import.choice.${id}.desc`)}</span>
                </span>
              </label>
            );
          })}
        </fieldset>

        <div className="rounded-lg bg-coda-base px-3 py-2.5 text-sm">
          {hasLibrary ? (
            <p className="flex flex-wrap items-center justify-between gap-2 text-coda-text">
              <span className="min-w-0 break-all" title={libraryPath}>
                {t('import.choice.library', { path: shortenPath(libraryPath) })}
              </span>
              <button type="button" onClick={() => void chooseLibrary()} disabled={busy} className={`text-sm text-coda-accentText hover:underline ${FOCUS_RING}`}>
                {t('import.library.change')}
              </button>
            </p>
          ) : (
            <p className="flex flex-wrap items-center justify-between gap-2 text-coda-textMuted">
              <span>{t('import.choice.noLibrary')}</span>
              <button type="button" onClick={() => void chooseLibrary()} disabled={busy} className={SECONDARY_BUTTON}>
                {t('import.choice.chooseLibrary')}
              </button>
            </p>
          )}
          {libraryMessage ? (
            <p role="alert" className="mt-2 text-xs text-coda-danger">
              {libraryMessage}
            </p>
          ) : null}
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>
            {t('common.cancel')}
          </button>
          <button type="submit" disabled={busy || paths.length === 0} className={PRIMARY_BUTTON}>
            {t('import.choice.submit')}
          </button>
        </div>
      </form>
    </div>
  );
}
