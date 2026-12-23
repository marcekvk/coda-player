import { useMemo, useState } from 'react';
import { FolderOpen, Loader2 } from 'lucide-react';
import { formatDate } from '../i18n';
import { useT } from '../i18n/react';
import {
  addFolderSource,
  cancelLocalScan,
  removeFolderSource,
  scanLocalSource,
  useLocalScanStore,
} from '../localSources/scanService';
import type { ScanOutcome } from '../localSources/scanService';
import { isTauri } from '../platform/isTauri';
import { selectLibraryPath, useProfileStore } from '../profile/useProfileStore';
import { chooseLibraryFolder } from '../localSources/importFiles';
import { useCodaStore } from '../store/useCodaStore';
import type { LocalSource } from '../types/music';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const PRIMARY_BUTTON = `rounded-lg bg-coda-accent px-4 py-2 text-sm font-medium text-coda-onAccent transition-colors hover:bg-coda-accentHover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-coda-accent ${FOCUS_RING}`;
const SECONDARY_BUTTON = `rounded-lg border border-coda-border px-3 py-1.5 text-sm text-coda-text transition-colors hover:bg-coda-base disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`;
const DANGER_BUTTON = `rounded-lg border border-coda-danger px-3 py-1.5 text-sm text-coda-danger transition-colors hover:bg-coda-base disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`;

const MAX_PATH_CHARS = 48;

/** Kürzt einen langen Pfad in der Mitte ("/Users/…/iTunes Media/Music"); der volle Pfad steht im Tooltip. */
export function shortenPath(path: string, maxChars: number = MAX_PATH_CHARS): string {
  const chars = Array.from(path);
  if (chars.length <= maxChars) {
    return path;
  }
  const keep = maxChars - 1;
  const tail = Math.ceil(keep * 0.6);
  const head = keep - tail;
  return `${chars.slice(0, head).join('')}…${chars.slice(chars.length - tail).join('')}`;
}

type Message = { kind: 'info' | 'error'; text: string };

/**
 * Ordner-Quellen (nur in der App): Ordner hinzufügen, scannen, entfernen und der Schalter für den
 * Start-Check. Im Browser rendert die Komponente nichts; der Dateiimport bleibt unverändert.
 */
export function LocalFoldersPanel() {
  if (!isTauri()) {
    return null;
  }
  return <LocalFoldersPanelInner />;
}

function LocalFoldersPanelInner() {
  const t = useT();
  const libraryPath = useProfileStore(selectLibraryPath);
  const [libraryMessage, setLibraryMessage] = useState<string | null>(null);
  const chooseLibrary = async () => {
    setLibraryMessage(null);
    const outcome = await chooseLibraryFolder(t('import.library.dialog'));
    if (outcome.status === 'inside' || outcome.status === 'contains') {
      setLibraryMessage(t('import.library.overlap', { name: outcome.otherName }));
    } else if (outcome.status === 'error') {
      setLibraryMessage(t('import.library.error'));
    }
  };
  const localSources = useCodaStore((s) => s.localSources);
  const tracks = useCodaStore((s) => s.tracks);
  const running = useLocalScanStore((s) => s.running);
  const outcomes = useLocalScanStore((s) => s.outcomes);
  const scanOnStart = useProfileStore((s) => s.scanOnStart);
  const setScanOnStart = useProfileStore((s) => s.setScanOnStart);
  const [picking, setPicking] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const result = new Map<string, { total: number; missing: number }>();
    for (const track of tracks) {
      if (track.localSourceId) {
        const entry = result.get(track.localSourceId) ?? { total: 0, missing: 0 };
        entry.total += 1;
        if (track.missing) {
          entry.missing += 1;
        }
        result.set(track.localSourceId, entry);
      }
    }
    return result;
  }, [tracks]);

  const handleAdd = async () => {
    setPicking(true);
    setMessage(null);
    try {
      const result = await addFolderSource(t('localSources.pickTitle'));
      switch (result.status) {
        case 'added':
          setMessage({ kind: 'info', text: t('localSources.added', { name: result.name }) });
          break;
        case 'exists':
          setMessage({ kind: 'info', text: t('localSources.exists', { name: result.name }) });
          break;
        case 'inside':
          setMessage({ kind: 'error', text: t('localSources.nested.inside', { name: result.otherName }) });
          break;
        case 'contains':
          setMessage({ kind: 'error', text: t('localSources.nested.contains', { name: result.otherName }) });
          break;
        case 'error':
          setMessage({ kind: 'error', text: t('localSources.err.pick') });
          break;
        default:
          break; // abgebrochen: keine Meldung
      }
    } finally {
      setPicking(false);
    }
  };

  const handleScan = (source: LocalSource) => {
    setMessage(null);
    setConfirmId(null);
    void scanLocalSource(source.id);
  };

  const handleRemove = async (source: LocalSource) => {
    const result = await removeFolderSource(source.id);
    setConfirmId(null);
    if (result) {
      setMessage({ kind: 'info', text: t('localSources.removed', { name: source.name, count: result.removed }) });
    }
  };

  const outcomeText = (outcome: ScanOutcome, name: string): Message => {
    switch (outcome.error) {
      case 'root_unavailable':
        return { kind: 'error', text: t('localSources.err.rootUnavailable', { name }) };
      case 'not_authorized':
        return { kind: 'error', text: t('localSources.err.notAuthorized', { name }) };
      case 'scan_busy':
        return { kind: 'error', text: t('localSources.err.busy') };
      case 'unknown':
        return { kind: 'error', text: t('localSources.err.generic', { name }) };
      default:
        break;
    }
    const { counts } = outcome;
    if (outcome.cancelled) {
      return { kind: 'info', text: t('localSources.cancelled', { name, scanned: counts.scanned, found: counts.found }) };
    }
    return {
      kind: 'info',
      text: t('localSources.done', {
        name,
        found: counts.found,
        missing: outcome.missing,
        restored: outcome.restored,
        ignored: counts.ignored,
        errors: counts.errors,
      }),
    };
  };

  return (
    <div className="mt-5 space-y-3 border-t border-coda-border pt-4" data-testid="local-folders">
      <div className="rounded-lg border border-coda-border bg-coda-base p-3">
        <p className="text-sm font-medium text-coda-text">{t('import.library.title')}</p>
        <p className="mt-0.5 text-xs text-coda-textMuted">{t('import.library.desc')}</p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span title={libraryPath || undefined} className="min-w-0 break-all text-sm text-coda-text">
            {libraryPath ? shortenPath(libraryPath) : t('import.library.none')}
          </span>
          <button type="button" onClick={() => void chooseLibrary()} className={SECONDARY_BUTTON}>
            {libraryPath ? t('import.library.change') : t('import.library.choose')}
          </button>
        </div>
        {libraryMessage ? (
          <p role="alert" className="mt-2 text-xs text-coda-danger">
            {libraryMessage}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <FolderOpen className="h-4 w-4 text-coda-textMuted" aria-hidden="true" />
        <h5 className="text-sm font-medium text-coda-text">{t('localSources.heading')}</h5>
      </div>
      <p className="text-xs text-coda-textMuted">{t('localSources.intro')}</p>

      <button
        type="button"
        onClick={() => void handleAdd()}
        disabled={picking || running !== null}
        className={PRIMARY_BUTTON}
      >
        {t('localSources.add')}
      </button>

      {localSources.length === 0 ? (
        <p className="text-xs text-coda-textMuted">{t('localSources.empty')}</p>
      ) : (
        <ul aria-label={t('localSources.list')} className="space-y-3">
          {localSources.map((source) => {
            const entry = stats.get(source.id) ?? { total: 0, missing: 0 };
            const isRunning = running?.sourceId === source.id;
            const outcome = outcomes[source.id];
            const outcomeMessage = !isRunning && outcome ? outcomeText(outcome, source.name) : null;
            return (
              <li key={source.id} className="rounded-lg border border-coda-border bg-coda-base p-3">
                <p className="break-words text-sm font-medium text-coda-text">{source.name}</p>
                <p title={source.path} className="break-all text-xs text-coda-textMuted">
                  {shortenPath(source.path)}
                </p>
                <p className="mt-1 text-xs text-coda-textMuted">
                  {t('localSources.trackCount', { count: entry.total })}
                  {entry.missing > 0 ? ` · ${t('localSources.missingCount', { count: entry.missing })}` : ''}
                  {' · '}
                  {source.lastScanAt
                    ? t('localSources.lastScan', {
                        date: formatDate(source.lastScanAt, { dateStyle: 'medium', timeStyle: 'short' }),
                      })
                    : t('localSources.neverScanned')}
                </p>

                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleScan(source)}
                    disabled={running !== null}
                    aria-label={t('localSources.scanNowAria', { name: source.name })}
                    className={SECONDARY_BUTTON}
                  >
                    {t('localSources.scanNow')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmId(source.id)}
                    disabled={running !== null}
                    aria-label={t('localSources.removeAria', { name: source.name })}
                    className={SECONDARY_BUTTON}
                  >
                    {t('localSources.remove')}
                  </button>
                </div>

                {isRunning && running ? (
                  <div role="status" className="mt-2 space-y-2">
                    <p className="flex items-start gap-2 break-words text-xs text-coda-text">
                      <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                      <span>
                        {t(running.kind === 'startup' ? 'localSources.progress.startup' : 'localSources.progress.manual', {
                          name: source.name,
                          ...running.counts,
                        })}
                      </span>
                    </p>
                    <button
                      type="button"
                      onClick={() => void cancelLocalScan()}
                      disabled={running.cancelling}
                      className={SECONDARY_BUTTON}
                    >
                      {running.cancelling ? t('localSources.cancelling') : t('localSources.cancelScan')}
                    </button>
                  </div>
                ) : null}

                {outcomeMessage ? (
                  <p
                    role={outcomeMessage.kind === 'error' ? 'alert' : 'status'}
                    className={`mt-2 break-words text-xs ${outcomeMessage.kind === 'error' ? 'text-coda-danger' : 'text-coda-text'}`}
                  >
                    {outcomeMessage.text}
                  </p>
                ) : null}

                {confirmId === source.id ? (
                  <div
                    role="alertdialog"
                    aria-label={t('localSources.removeConfirm.title', { name: source.name })}
                    className="mt-3 space-y-2 rounded-lg border border-coda-danger p-3"
                  >
                    <p className="text-sm font-medium text-coda-text">
                      {t('localSources.removeConfirm.title', { name: source.name })}
                    </p>
                    <p className="text-xs text-coda-textMuted">
                      {t('localSources.removeConfirm.body', { count: entry.total })}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => void handleRemove(source)} className={DANGER_BUTTON}>
                        {t('localSources.removeConfirm.confirm')}
                      </button>
                      <button type="button" onClick={() => setConfirmId(null)} className={SECONDARY_BUTTON}>
                        {t('common.cancel')}
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {message ? (
        <p
          role={message.kind === 'error' ? 'alert' : 'status'}
          className={`break-words rounded-lg border border-coda-border bg-coda-base px-3 py-2 text-xs ${
            message.kind === 'error' ? 'text-coda-danger' : 'text-coda-text'
          }`}
        >
          {message.text}
        </p>
      ) : null}

      <div className="border-t border-coda-border pt-3">
        <label className="flex cursor-pointer items-start gap-3 text-sm text-coda-text">
          <input
            type="checkbox"
            role="switch"
            checked={scanOnStart}
            onChange={(event) => setScanOnStart(event.target.checked)}
            className="mt-0.5 h-4 w-4 cursor-pointer accent-coda-accentText"
          />
          <span>{t('localSources.startup.label')}</span>
        </label>
        <p className="mt-1 text-xs text-coda-textMuted">{t('localSources.startup.hint')}</p>
      </div>
    </div>
  );
}
