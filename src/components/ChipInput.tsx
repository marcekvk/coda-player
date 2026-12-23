import { useId, useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { useT } from '../i18n/react';
import { MAX_RECORD_TAGS, MAX_RECORD_TAG_LENGTH, normalizeTags } from '../utils/records';
import { LABEL_CLASS } from './CreateDialogs';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const MAX_SHOWN_SUGGESTIONS = 8;

export interface ChipInputProps {
  label: string;
  values: readonly string[];
  onChange: (values: string[]) => void;
  /** Vorschläge (bereits nach Häufigkeit sortiert); gewählte Werte werden ausgeblendet. */
  suggestions: readonly string[];
  placeholder?: string;
}

const fold = (text: string): string => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * Chip-Eingabe für Genre und Stil: Eingabe plus Enter, Komma oder Semikolon (oder Verlassen des Feldes) fügt einen Wert
 * hinzu, Rücktaste im leeren Feld nimmt den letzten zurück; unter dem Feld stehen Vorschläge, die beim Tippen gefiltert
 * werden (Autovervollständigung). Eigene Werte sind erlaubt; Doppelte (ohne Groß-/Kleinschreibung) werden verworfen.
 */
export function ChipInput({ label, values, onChange, suggestions, placeholder }: ChipInputProps) {
  const t = useT();
  const baseId = useId();
  const [draft, setDraft] = useState('');
  const full = values.length >= MAX_RECORD_TAGS;

  const shown = useMemo(() => {
    const chosen = new Set(values.map(fold));
    const needle = fold(draft);
    const open = suggestions.filter((entry) => !chosen.has(fold(entry)));
    const filtered = needle === '' ? open : open.filter((entry) => fold(entry).includes(needle));
    // Treffer, die mit dem Eingegebenen beginnen, zuerst.
    return needle === ''
      ? filtered.slice(0, MAX_SHOWN_SUGGESTIONS)
      : [...filtered.filter((entry) => fold(entry).startsWith(needle)), ...filtered.filter((entry) => !fold(entry).startsWith(needle))].slice(
          0,
          MAX_SHOWN_SUGGESTIONS,
        );
  }, [suggestions, values, draft]);

  const add = (text: string) => {
    const incoming = normalizeTags(text);
    if (incoming.length > 0) {
      onChange(normalizeTags([...values, ...incoming]));
    }
    setDraft('');
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',' || event.key === ';') {
      if (draft.trim() !== '' || event.key === 'Enter') {
        event.preventDefault(); // Enter schickt das Formular nicht ab, solange ein Wert getippt wird
        if (draft.trim() !== '') {
          add(draft);
        }
      } else {
        event.preventDefault();
      }
    } else if (event.key === 'Backspace' && draft === '' && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  };

  return (
    <div>
      <label htmlFor={`${baseId}-input`} className={LABEL_CLASS}>
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-coda-border bg-coda-base px-2 py-1.5 focus-within:border-coda-accentText">
        {values.map((value) => (
          <span
            key={value}
            data-chip=""
            className="inline-flex items-center gap-1 rounded-full bg-coda-raised px-2.5 py-0.5 text-xs text-coda-text"
          >
            {value}
            <button
              type="button"
              aria-label={t('records.chips.remove', { value })}
              onClick={() => onChange(values.filter((entry) => entry !== value))}
              className={`rounded-full text-coda-textMuted hover:text-coda-text ${FOCUS_RING}`}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          id={`${baseId}-input`}
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={() => draft.trim() !== '' && add(draft)}
          disabled={full}
          placeholder={values.length === 0 ? placeholder : undefined}
          maxLength={MAX_RECORD_TAG_LENGTH}
          autoComplete="off"
          className="min-w-[8rem] flex-1 bg-transparent py-0.5 text-sm text-coda-text placeholder:text-coda-textMuted focus:outline-none"
        />
      </div>
      {shown.length > 0 && !full ? (
        <ul aria-label={t('records.chips.suggestions', { field: label })} className="mt-1.5 flex flex-wrap gap-1.5">
          {shown.map((entry) => (
            <li key={entry}>
              <button
                type="button"
                aria-label={t('records.chips.add', { value: entry })}
                onClick={() => add(entry)}
                className={`rounded-full border border-coda-border px-2.5 py-0.5 text-xs text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
              >
                {entry}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
