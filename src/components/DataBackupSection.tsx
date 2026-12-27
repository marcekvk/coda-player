import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Download, FileDown, Upload } from 'lucide-react';
import { useFormat, useT } from '../i18n/react';
import { applyBackup, backupFileName, buildBackup, parseBackup, serializeBackup } from '../store/backup';
import type { BackupErrorCode } from '../store/backup';
import type { PersistedCodaState } from '../store/useCodaStore';
import { useCodaStore } from '../store/useCodaStore';
import { readFileAsText } from '../utils/download';
import { ALL_PLAYLISTS_CSV_FILE, playlistsToCsv } from '../utils/playlistsCsv';
import { saveTextFile } from '../utils/saveTextFile';
import { CollapsibleSection } from './CollapsibleSection';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const BUTTON =
  'inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-coda-border px-4 py-2 text-sm text-coda-text transition-colors duration-150 hover:bg-coda-surface';

const ERROR_KEYS = {
  'invalid-json': 'backup.error.invalid-json',
  'not-a-backup': 'backup.error.not-a-backup',
  'unsupported-format': 'backup.error.unsupported-format',
  'too-new': 'backup.error.too-new',
  'invalid-state': 'backup.error.invalid-state',
} as const satisfies Record<BackupErrorCode, string>;

interface PendingImport {
  state: PersistedCodaState;
  exportedAt: string;
}

/** Profil-Bereich „Backup“ (zugeklappt): Backup des Gesamtstands als JSON-Datei erstellen und mit Bestätigung wiederherstellen. */
export function DataBackupSection({ flat = false }: { flat?: boolean } = {}) {
  const t = useT();
  const format = useFormat();
  const hasPlaylists = useCodaStore((s) => s.playlists.length > 0);
  const inputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, setPending] = useState<PendingImport | null>(null);

  const describe = (state: { tracks: unknown[]; playlists: unknown[] }) => ({
    tracks: t('count.tracks', { count: state.tracks.length }),
    playlists: t('folders.playlists', { count: state.playlists.length }),
  });

  const handleExport = async () => {
    setPending(null);
    setMessage(null);
    try {
      const now = new Date();
      const backup = buildBackup(undefined, now);
      const file = backupFileName(now);
      if (await saveTextFile(file, serializeBackup(backup))) {
        setMessage({ text: t('backup.export.done', { file, ...describe(backup.state) }), error: false });
      }
    } catch {
      setMessage({ text: t('backup.export.failed'), error: true });
    }
  };

  const handleExportPlaylists = async () => {
    setPending(null);
    setMessage(null);
    const { playlists, tracks, favoritesPlaylistId } = useCodaStore.getState();
    try {
      if (await saveTextFile(ALL_PLAYLISTS_CSV_FILE, playlistsToCsv(playlists, tracks, favoritesPlaylistId), 'text/csv;charset=utf-8')) {
        setMessage({ text: t('playlistsCsv.done'), error: false });
      }
    } catch {
      setMessage({ text: t('playlistsCsv.failed'), error: true });
    }
  };

  const handleFileChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // dieselbe Datei später erneut wählbar
    if (!file) {
      return;
    }
    setPending(null);
    setMessage(null);
    let text: string;
    try {
      text = await readFileAsText(file);
    } catch {
      setMessage({ text: t('backup.import.readFailed'), error: true });
      return;
    }
    const result = parseBackup(text);
    if (!result.ok) {
      setMessage({ text: t(ERROR_KEYS[result.code]), error: true });
      return;
    }
    // Der Stand wird erst nach Bestätigung ersetzt.
    setPending({ state: result.state, exportedAt: result.exportedAt });
  };

  const handleConfirm = () => {
    if (!pending) {
      return;
    }
    applyBackup(pending.state);
    setMessage({ text: t('backup.import.done', describe(pending.state)), error: false });
    setPending(null);
  };

  const current = pending ? describe(useCodaStore.getState()) : null;
  const incoming = pending ? describe(pending.state) : null;
  const date = pending?.exportedAt ? format.date(pending.exportedAt) : '';

  return (
    <CollapsibleSection flat={flat} id="backup" title={t('backup.heading')} summary={t('backup.summary')} description={t('backup.intro')}>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void handleExport()} className={`${BUTTON} ${FOCUS_RING}`}>
          <Download className="h-4 w-4" aria-hidden="true" />
          {t('backup.export')}
        </button>
        <button type="button" onClick={() => inputRef.current?.click()} className={`${BUTTON} ${FOCUS_RING}`}>
          <Upload className="h-4 w-4" aria-hidden="true" />
          {t('backup.import')}
        </button>
        <button type="button" onClick={() => void handleExportPlaylists()} disabled={!hasPlaylists} className={`${BUTTON} ${FOCUS_RING} disabled:cursor-not-allowed disabled:opacity-50`}>
          <FileDown className="h-4 w-4" aria-hidden="true" />
          {t('playlistsCsv.exportAll')}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          aria-label={t('backup.import.fileLabel')}
          onChange={handleFileChosen}
        />
      </div>

      {pending && current && incoming ? (
        <div
          role="group"
          aria-labelledby="backup-confirm-title"
          className="max-w-2xl rounded-card border border-coda-border bg-coda-surface p-4"
        >
          <p id="backup-confirm-title" className="text-sm font-semibold text-coda-text">
            {t('backup.import.confirmTitle')}
          </p>
          <p className="mt-1 text-sm text-coda-textMuted">
            {t('backup.import.confirmText', {
              date: date ? t('backup.import.confirmDate', { date }) : '',
              incoming: `${incoming.tracks}, ${incoming.playlists}`,
              current: `${current.tracks}, ${current.playlists}`,
            })}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleConfirm}
              className={`rounded-full bg-coda-accent px-4 py-2 text-sm font-semibold text-coda-onAccent transition-colors duration-150 hover:bg-coda-accentHover ${FOCUS_RING}`}
            >
              {t('backup.import.confirmAction')}
            </button>
            <button type="button" onClick={() => setPending(null)} className={`${BUTTON} ${FOCUS_RING}`}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      ) : null}

      {message ? (
        <p role={message.error ? 'alert' : 'status'} className="text-sm text-coda-textMuted">
          {message.text}
        </p>
      ) : null}
    </CollapsibleSection>
  );
}
