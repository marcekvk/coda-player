import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useModalKeys } from '../hooks/useModalKeys';
import { useT } from '../i18n/react';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
/** Gedecktes Rot: bewusst nicht leuchtend, damit die Aktion sichtbar ist, aber nicht zum Klicken lockt. */
const FORGET_BUTTON =
  'rounded-full border border-coda-danger/40 bg-coda-danger/15 px-4 py-2 text-sm font-medium text-coda-danger transition-colors hover:bg-coda-danger/25 disabled:cursor-not-allowed disabled:opacity-40';

export interface ForgetSourceDialogProps {
  /** Anzeigename der Quelle, z. B. "Spotify". Der Nutzer muss ihn exakt eintippen. */
  name: string;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
  /** Eigene Erklärung (statt der allgemeinen), z. B. für lokale Dateien oder die Plattensammlung. */
  body?: string;
}

/**
 * Bestätigung "Quelle vergessen": ein modaler Dialog mit Eintippen des Namens. Der Knopf "Vergessen" bleibt bis zur
 * passenden Eingabe deaktiviert; der Standard-Fokus liegt auf "Abbrechen", Escape bricht ab. So entsteht die Löschung
 * nie aus Versehen.
 */
export function ForgetSourceDialog({ name, onConfirm, onCancel, body }: ForgetSourceDialogProps) {
  const t = useT();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLFormElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const matches = typed.trim().toLowerCase() === name.trim().toLowerCase();

  // Escape gilt nur diesem Dialog; die Einstellungen dahinter bleiben offen.
  useModalKeys(dialogRef, onCancel);
  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!matches || busy) {
      return;
    }
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" onClick={onCancel}>
      <form
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onSubmit={handleSubmit}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-xl border border-coda-border bg-coda-surface p-5 shadow-card"
      >
        <h2 id={titleId} className="text-lg font-semibold tracking-tight text-coda-text">
          {t('sources.forget.title', { name })}
        </h2>
        <p id={bodyId} className="text-sm text-coda-textMuted">
          {body ?? t('sources.forget.body', { name })}
        </p>
        <div className="space-y-2">
          <label htmlFor={`${titleId}-input`} className="block text-xs text-coda-textMuted">
            {t('sources.forget.typeLabel', { name })}
          </label>
          <input
            id={`${titleId}-input`}
            type="text"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            className={`w-full rounded-lg border border-coda-border bg-coda-base px-3 py-2 text-sm text-coda-text placeholder:text-coda-textMuted ${FOCUS_RING}`}
          />
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className={`rounded-full border border-coda-border px-4 py-2 text-sm text-coda-text transition-colors hover:bg-coda-base ${FOCUS_RING}`}
          >
            {t('common.cancel')}
          </button>
          <button type="submit" disabled={!matches || busy} className={`${FORGET_BUTTON} ${FOCUS_RING}`}>
            {t('sources.forget.confirm')}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
