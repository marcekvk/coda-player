import type { ReactNode } from 'react';
import { useT } from '../i18n/react';
import { useNavStore } from '../store/useNavStore';
import { artistKey } from '../utils/artists';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

export interface ArtistLinkProps {
  /** Anzeigename des Künstlers, so wie er am Titel steht. */
  name: string;
  className?: string;
  /** Innerhalb klickbarer Zeilen: der Klick soll nicht zusätzlich den Titel abspielen. */
  stopPropagation?: boolean;
  children?: ReactNode;
}

/**
 * Künstlername als Sprungziel: öffnet von jeder Stelle aus die Künstlerseite (über den globalen Store,
 * siehe `useNavStore`). Ohne Namen bleibt es bei leerem Text.
 */
export function ArtistLink({ name, className = '', stopPropagation = false, children }: ArtistLinkProps) {
  const t = useT();
  const openArtist = useNavStore((s) => s.openArtist);
  const trimmed = name.trim();
  if (trimmed === '') {
    return null;
  }
  return (
    <button
      type="button"
      aria-label={t('artists.open', { name: trimmed })}
      onClick={(event) => {
        if (stopPropagation) {
          event.stopPropagation();
        }
        openArtist(artistKey({ artist: trimmed }));
      }}
      className={`max-w-full truncate rounded text-left transition-colors duration-150 hover:text-coda-text hover:underline ${FOCUS_RING} ${className}`}
    >
      {children ?? trimmed}
    </button>
  );
}
