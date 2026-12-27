import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download } from 'lucide-react';
import { useModalKeys } from '../hooks/useModalKeys';
import { useT } from '../i18n/react';
import { saveBackup } from '../store/saveBackup';
import type { SyncReview } from '../sync/syncReview';
import { useSyncReviewStore } from '../sync/useSyncReviewStore';
import { sourceLabel } from '../utils/formatters';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const SECONDARY = `inline-flex items-center gap-2 rounded-lg border border-coda-border px-4 py-2 text-sm text-coda-text transition-colors hover:bg-coda-base disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`;
/** Je Abschnitt werden höchstens so viele Einträge ausgeschrieben, der Rest wird gezählt. */
export const MAX_REVIEW_ITEMS = 100;

function Section({ heading, items }: { heading: string; items: string[] }) {
  const t = useT();
  if (items.length === 0) {
    return null;
  }
  return (
    <section>
      <h3 className="text-sm font-medium text-coda-text">
        {heading} <span className="font-normal tabular-nums text-coda-textMuted">({items.length})</span>
      </h3>
      <ul className="mt-1 space-y-0.5 text-xs text-coda-textMuted">
        {items.slice(0, MAX_REVIEW_ITEMS).map((item, index) => (
          <li key={index} className="break-words">
            {item}
          </li>
        ))}
        {items.length > MAX_REVIEW_ITEMS ? <li>{t('sync.review.more', { count: items.length - MAX_REVIEW_ITEMS })}</li> : null}
      </ul>
    </section>
  );
}

function ReviewDialog({ review }: { review: SyncReview }) {
  const t = useT();
  const answer = useSyncReviewStore((s) => s.answer);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const backupRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  const source = sourceLabel(review.source);

  useModalKeys(dialogRef, () => answer(false));
  useEffect(() => backupRef.current?.focus(), []);

  const handleBackup = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const saved = await saveBackup();
      if (saved) {
        setMessage({ text: t('sync.review.backupDone', { file: saved.file }), error: false });
      }
    } catch {
      setMessage({ text: t('backup.export.failed'), error: true });
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        className="flex max-h-full w-full max-w-lg flex-col gap-4 rounded-xl border border-coda-border bg-coda-surface p-5 shadow-card"
      >
        <h2 id={`${id}-title`} className="text-lg font-semibold tracking-tight text-coda-text">
          {t('sync.review.title', { source })}
        </h2>
        <p id={`${id}-body`} className="text-sm text-coda-textMuted">
          {t('sync.review.body', { source })}
        </p>
        <div tabIndex={0} role="group" aria-label={t('sync.review.list')} className={`min-h-0 space-y-4 overflow-y-auto rounded-lg border border-coda-border bg-coda-base p-3 ${FOCUS_RING}`}>
          <Section heading={t('sync.review.playlists')} items={review.playlists} />
          <Section heading={t('sync.review.albums')} items={review.albums.map((album) => `${album.title} · ${album.artist}`)} />
          <Section
            heading={t('sync.review.tracks')}
            items={review.tracks.map(({ title, artist, playlist }) =>
              playlist ? t('sync.review.trackIn', { title, artist, playlist }) : `${title} · ${artist}`,
            )}
          />
        </div>
        {message ? (
          <p role={message.error ? 'alert' : 'status'} className={`text-sm ${message.error ? 'text-coda-danger' : 'text-coda-text'}`}>
            {message.text}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <button ref={backupRef} type="button" onClick={() => void handleBackup()} disabled={saving} className={`${SECONDARY} mr-auto`}>
            <Download className="h-4 w-4" aria-hidden="true" />
            {t('backup.export')}
          </button>
          <button type="button" onClick={() => answer(false)} disabled={saving} className={SECONDARY}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={() => answer(true)}
            disabled={saving}
            className={`rounded-lg bg-coda-accent px-4 py-2 text-sm font-medium text-coda-onAccent transition-colors hover:bg-coda-accentHover disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`}
          >
            {t('sync.review.proceed')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Rückfrage vor dem Sync, wenn beim Dienst etwas fehlt: zeigt, was, und bietet vor dem Übernehmen ein Backup an. */
export function SyncReviewDialog() {
  const pending = useSyncReviewStore((s) => s.pending);
  return pending ? <ReviewDialog review={pending} /> : null;
}
