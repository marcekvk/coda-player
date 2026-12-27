import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Download, FileDown, Upload } from 'lucide-react';
import { useT } from '../i18n/react';
import type { TFunction } from '../i18n/react';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { readFileAsArrayBuffer } from '../utils/download';
import { saveTextFile } from '../utils/saveTextFile';
import type { RecordInputError } from '../utils/records';
import {
  MAX_CSV_BYTES,
  RECORDS_EXPORT_FILE,
  RECORDS_TEMPLATE_FILE,
  classifyCsvRows,
  decodeCsvBytes,
  parseRecordsCsv,
  planCsvImport,
  recordsTemplateCsv,
  RECORD_FORMAT_LABEL_KEYS,
  recordsToCsv,
} from '../utils/recordsCsv';
import type { CsvFatalError, CsvParseResult, CsvRowStatus } from '../utils/recordsCsv';
import { MAX_RECORD_DISCS } from '../utils/records';
import { recordFieldLabel, recordFieldLimit } from './RecordDialog';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const BUTTON = `inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-coda-border px-4 py-2 text-sm text-coda-text transition-colors duration-150 hover:bg-coda-surface disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
const PRIMARY = `rounded-full bg-coda-accent px-4 py-2 text-sm font-semibold text-coda-onAccent transition-colors duration-150 hover:bg-coda-accentHover disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
/** Zeilen der Vorschau und der Fehlerliste. */
const PREVIEW_ROWS = 10;
const INVALID_LIST_LIMIT = 50;

/** Kurzer Grund einer fehlerhaften Zeile (Vorschau und Fehlerliste). */
export function csvRowErrorText(t: TFunction, error: RecordInputError): string {
  switch (error.code) {
    case 'artist-required':
      return t('recordsCsv.error.artist');
    case 'album-required':
      return t('recordsCsv.error.album');
    case 'bad-year':
      return t('recordsCsv.error.year');
    case 'bad-format':
      return t('recordsCsv.error.format');
    case 'bad-cover':
      return t('recordsCsv.error.cover');
    case 'bad-rpm':
      return t('recordsCsv.error.rpm');
    case 'bad-disc-count':
      return t('recordsCsv.error.discCount', { max: MAX_RECORD_DISCS });
    case 'not-found':
      return t('recordsCsv.error.notFound');
    case 'too-long':
      return t('recordsCsv.error.tooLong', { field: recordFieldLabel(t, error.field), max: recordFieldLimit(error.field) });
  }
}

function fatalText(t: TFunction, error: CsvFatalError, missing: readonly string[] = []): string {
  switch (error) {
    case 'empty':
      return t('recordsCsv.fatal.empty');
    case 'too-large':
      return t('recordsCsv.fatal.tooLarge');
    case 'too-many-rows':
      return t('recordsCsv.fatal.tooManyRows');
    case 'missing-columns':
      return t('recordsCsv.fatal.missingColumns', {
        columns: missing.map((field) => t(field === 'artist' ? 'recordsCsv.col.artist' : 'recordsCsv.col.album')).join(', '),
      });
  }
}

type ParsedOk = Extract<CsvParseResult, { ok: true }>;

interface PendingImport {
  fileName: string;
  parsed: ParsedOk;
}

interface ImportResult {
  added: number;
  duplicates: number;
  invalid: { line: number; error: RecordInputError }[];
}

/** Liste fehlerhafter Zeilen mit Zeilennummer und Grund (gekürzt auf die ersten 50). */
function InvalidList({ invalid }: { invalid: ImportResult['invalid'] }) {
  const t = useT();
  if (invalid.length === 0) {
    return null;
  }
  return (
    <div className="mt-3">
      <p className="text-sm font-medium text-coda-text">{t('recordsCsv.invalid.title')}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-coda-textMuted">
        {invalid.slice(0, INVALID_LIST_LIMIT).map(({ line, error }) => (
          <li key={line}>{t('recordsCsv.invalid.item', { line, reason: csvRowErrorText(t, error) })}</li>
        ))}
      </ul>
      {invalid.length > INVALID_LIST_LIMIT ? (
        <p className="mt-1 text-sm text-coda-textMuted">
          {t('recordsCsv.invalid.more', { count: invalid.length - INVALID_LIST_LIMIT })}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Schalter "Plattensammlung anzeigen". Der Zustand liegt einmal im Profil-Store (`recordsEnabled`, die eine Quelle der
 * Wahrheit); der Schalter steht nur in "Quellen & Sync" (Karte "Plattensammlung"), nicht mehr im Profil.
 */
export function RecordsEnabledSwitch({ className = '', compact = false }: { className?: string; compact?: boolean }) {
  const t = useT();
  const enabled = useProfileStore((s) => s.recordsEnabled);
  const setEnabled = useProfileStore((s) => s.setRecordsEnabled);
  return (
    <label className={`flex cursor-pointer items-start gap-3 ${className}`}>
      <input
        type="checkbox"
        checked={enabled}
        onChange={(event) => setEnabled(event.target.checked)}
        className={`mt-1 h-4 w-4 shrink-0 cursor-pointer accent-coda-accentText ${FOCUS_RING}`}
      />
      <span>
        <span className="block text-sm text-coda-text">{t('records.settings.show')}</span>
        {compact ? null : <span className="block text-xs text-coda-textMuted">{t('records.settings.hint')}</span>}
      </span>
    </label>
  );
}

/**
 * CSV-Werkzeuge der Plattensammlung (Karte "Plattensammlung" in "Quellen & Sync"): Vorlage herunterladen, Import mit
 * Vorschau und Bestätigung sowie Export; sichtbar, wenn die Sammlung eingeschaltet ist oder Einträge enthält. Ein
 * Import mit neuen Einträgen schaltet die Plattensammlung selbst ein. Dateiwahl über das Dateifeld des Browsers (läuft in
 * der macOS-App genauso wie die Datensicherung), Speichern als Download.
 */
export function RecordsCsvTools() {
  const t = useT();
  const enabled = useProfileStore((s) => s.recordsEnabled);
  const setEnabled = useProfileStore((s) => s.setRecordsEnabled);
  const records = useCodaStore((s) => s.records);
  const addRecords = useCodaStore((s) => s.addRecords);
  const inputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, setPending] = useState<PendingImport | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const csvVisible = enabled || records.length > 0;

  /** Speichert eine CSV und meldet `done`; bricht der Nutzer den Sichern-Dialog ab, bleibt die Meldung leer. */
  const saveCsv = async (file: string, csv: string, done: string) => {
    setPending(null);
    setResult(null);
    setMessage(null);
    try {
      if (await saveTextFile(file, csv, 'text/csv;charset=utf-8')) {
        setMessage({ text: done, error: false });
      }
    } catch {
      setMessage({ text: t('playlistsCsv.failed'), error: true });
    }
  };

  const handleTemplate = () =>
    void saveCsv(RECORDS_TEMPLATE_FILE, recordsTemplateCsv(), t('recordsCsv.template.done', { file: RECORDS_TEMPLATE_FILE }));

  const handleExport = () =>
    void saveCsv(
      RECORDS_EXPORT_FILE,
      recordsToCsv(records),
      t('recordsCsv.export.done', { file: RECORDS_EXPORT_FILE, count: records.length }),
    );

  const handleFileChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // dieselbe Datei später erneut wählbar
    if (!file) {
      return;
    }
    setPending(null);
    setResult(null);
    setMessage(null);
    if (file.size > MAX_CSV_BYTES) {
      setMessage({ text: fatalText(t, 'too-large'), error: true });
      return;
    }
    let text: string;
    try {
      text = decodeCsvBytes(await readFileAsArrayBuffer(file));
    } catch {
      setMessage({ text: t('recordsCsv.fatal.readFailed'), error: true });
      return;
    }
    const parsed = parseRecordsCsv(text);
    if (!parsed.ok) {
      setMessage({ text: fatalText(t, parsed.error, parsed.missing), error: true });
      return;
    }
    // Erst nach Bestätigung wird etwas importiert.
    setPending({ fileName: file.name, parsed });
  };

  const handleConfirm = () => {
    if (!pending) {
      return;
    }
    // Gegen den aktuellen Bestand planen (er kann sich seit der Vorschau geändert haben).
    const plan = planCsvImport(pending.parsed.rows, useCodaStore.getState().records);
    const added = addRecords(plan.add);
    if (added > 0 && !enabled) {
      setEnabled(true);
    }
    setResult({ added, duplicates: plan.duplicates, invalid: plan.invalid });
    setMessage(null);
    setPending(null);
  };

  const preview = pending
    ? (() => {
        const plan = planCsvImport(pending.parsed.rows, records);
        const statuses = classifyCsvRows(pending.parsed.rows, records);
        return { plan, statuses };
      })()
    : null;

  const statusText: Record<CsvRowStatus, string> = {
    new: t('recordsCsv.status.new'),
    duplicate: t('recordsCsv.status.duplicate'),
    invalid: t('recordsCsv.status.invalid'),
  };

  return (
    <div data-testid="records-csv">
      {csvVisible ? (
        <div className="mt-5 border-t border-coda-border pt-4">
          <h5 className="text-sm font-semibold text-coda-text">{t('recordsCsv.heading')}</h5>
          <p className="mt-1 max-w-2xl text-xs text-coda-textMuted">{t('recordsCsv.help')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={handleTemplate} className={BUTTON}>
              <FileDown className="h-4 w-4" aria-hidden="true" />
              {t('recordsCsv.template')}
            </button>
            <button type="button" onClick={() => inputRef.current?.click()} className={BUTTON}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              {t('recordsCsv.import')}
            </button>
            <button type="button" onClick={handleExport} disabled={records.length === 0} className={BUTTON}>
              <Download className="h-4 w-4" aria-hidden="true" />
              {t('recordsCsv.export')}
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              className="hidden"
              aria-label={t('recordsCsv.fileLabel')}
              onChange={handleFileChosen}
            />
          </div>

          {pending && preview ? (
            <div
              role="group"
              aria-labelledby="records-csv-preview-title"
              className="mt-4 max-w-3xl rounded-card border border-coda-border bg-coda-surface p-4"
            >
              <p id="records-csv-preview-title" className="text-sm font-semibold text-coda-text">
                {t('recordsCsv.preview.title', { file: pending.fileName })}
              </p>
              <p className="mt-1 text-sm text-coda-textMuted">
                {t('recordsCsv.preview.columns', { columns: pending.parsed.columns.map((column) => column.header).join(', ') })}
              </p>
              {pending.parsed.unknownColumns.length > 0 ? (
                <p className="mt-0.5 text-sm text-coda-textMuted">
                  {t('recordsCsv.preview.unknown', {
                    count: pending.parsed.unknownColumns.length,
                    columns: pending.parsed.unknownColumns.join(', '),
                  })}
                </p>
              ) : null}
              <p className="mt-1 text-sm text-coda-text">
                {t('recordsCsv.preview.summary', {
                  valid: preview.plan.add.length,
                  duplicates: preview.plan.duplicates,
                  invalid: preview.plan.invalid.length,
                })}
              </p>

              <p className="mt-3 text-xs font-medium uppercase tracking-wider text-coda-textMuted">
                {t('recordsCsv.preview.first', { count: Math.min(PREVIEW_ROWS, pending.parsed.rows.length) })}
              </p>
              <div className="mt-1 overflow-x-auto">
                <table className="w-full min-w-[40rem] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-coda-border text-coda-textMuted">
                      <th scope="col" className="py-1 pr-2 font-medium">{t('recordsCsv.row.line')}</th>
                      <th scope="col" className="px-2 py-1 font-medium">{t('records.col.lp')}</th>
                      <th scope="col" className="px-2 py-1 font-medium">{t('records.col.artist')}</th>
                      <th scope="col" className="px-2 py-1 font-medium">{t('records.col.album')}</th>
                      <th scope="col" className="px-2 py-1 font-medium">{t('records.col.year')}</th>
                      <th scope="col" className="px-2 py-1 font-medium">{t('records.col.label')}</th>
                      <th scope="col" className="px-2 py-1 font-medium">{t('records.col.size')}</th>
                      <th scope="col" className="px-2 py-1 font-medium">{t('records.col.genre')}</th>
                      <th scope="col" className="px-2 py-1 font-medium">{t('records.col.format')}</th>
                      <th scope="col" className="px-2 py-1 font-medium">{t('recordsCsv.row.status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pending.parsed.rows.slice(0, PREVIEW_ROWS).map((row, index) => {
                      const status = preview.statuses[index];
                      return (
                        <tr key={row.line} data-status={status} className="border-b border-coda-borderSoft text-coda-text">
                          <td className="py-1 pr-2 tabular-nums text-coda-textMuted">{row.line}</td>
                          <td className="px-2 py-1 tabular-nums">{row.record?.lpNumber ?? ''}</td>
                          <td className="px-2 py-1">{row.record?.artist ?? ''}</td>
                          <td className="px-2 py-1">{row.record?.album ?? ''}</td>
                          <td className="px-2 py-1 tabular-nums">{row.record?.year ?? ''}</td>
                          <td className="px-2 py-1">{row.record?.label ?? ''}</td>
                          <td className="px-2 py-1">{row.record?.formatSize ?? ''}</td>
                          <td className="px-2 py-1">{(row.record?.genres ?? []).join(', ')}</td>
                          <td className="px-2 py-1">{row.record ? t(RECORD_FORMAT_LABEL_KEYS[row.record.format]) : ''}</td>
                          <td className="px-2 py-1 text-coda-textMuted">
                            {status === 'invalid' && row.error
                              ? `${statusText.invalid}: ${csvRowErrorText(t, row.error)}`
                              : statusText[status]}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <InvalidList invalid={preview.plan.invalid} />
              {preview.plan.add.length === 0 ? (
                <p className="mt-3 text-sm text-coda-textMuted">{t('recordsCsv.preview.nothing')}</p>
              ) : null}

              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={handleConfirm} disabled={preview.plan.add.length === 0} className={PRIMARY}>
                  {t('recordsCsv.preview.confirm', { count: preview.plan.add.length })}
                </button>
                <button type="button" onClick={() => setPending(null)} className={BUTTON}>
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          ) : null}

          {result ? (
            <div role="status" className="mt-3 text-sm text-coda-textMuted">
              <p>{t('recordsCsv.result', { added: result.added, duplicates: result.duplicates, invalid: result.invalid.length })}</p>
              <InvalidList invalid={result.invalid} />
            </div>
          ) : null}
        </div>
      ) : null}

      {message ? (
        <p role={message.error ? 'alert' : 'status'} className="mt-3 text-sm text-coda-textMuted">
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
