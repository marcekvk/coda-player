import { useEffect } from 'react';
import { NOTICE_MS, useNoticeStore } from '../store/useNoticeStore';

/**
 * Zeigt die letzte Meldung (`announce`) kurz über der Player-Leiste. Eine Live-Region (`role="status"`), die
 * immer im DOM steht, damit Hilfstechnik den Text beim Erscheinen vorliest. Ein Mal in App und im Mini-Player.
 */
export function NoticeHost({ bottomClassName = 'bottom-28' }: { bottomClassName?: string }) {
  const message = useNoticeStore((s) => s.message);
  const seq = useNoticeStore((s) => s.seq);
  const clear = useNoticeStore((s) => s.clear);

  useEffect(() => {
    if (message === null) {
      return;
    }
    const timer = setTimeout(clear, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [message, seq, clear]);

  return (
    <div className={`pointer-events-none fixed inset-x-0 ${bottomClassName} z-[70] flex justify-center px-4`}>
      <p
        role="status"
        data-notice=""
        className={
          message
            ? 'rounded-full border border-coda-border bg-coda-surface px-4 py-2 text-sm text-coda-text shadow-pop'
            : 'sr-only'
        }
      >
        {message}
      </p>
    </div>
  );
}
