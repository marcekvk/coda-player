import { useT } from '../i18n/react';
import type { ArtistGroup } from '../utils/artists';
import { ArtistAvatar } from './ArtistAvatar';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

export interface ArtistCardProps {
  artist: ArtistGroup;
  onOpen: (artistKey: string) => void;
  /** Gecachtes Bild des Künstlers (siehe `useArtistImageLookup`); ohne Bild erscheinen die Initialen. */
  imageUrl?: string | null;
}

/** Künstler-Karte für horizontale Reihen: runder Avatar (Bild, sonst Initialen auf Farbverlauf), Name, Anzahl Titel. */
export function ArtistCard({ artist, onOpen, imageUrl }: ArtistCardProps) {
  const t = useT();
  return (
    <button
      type="button"
      aria-label={t('artists.open', { name: artist.name })}
      onClick={() => onOpen(artist.key)}
      className={`group flex w-full flex-col items-center gap-3 rounded-card p-2.5 text-center transition-colors duration-coda ease-coda hover:bg-coda-surface ${FOCUS_RING}`}
    >
      <ArtistAvatar
        name={artist.isUnknown ? '' : artist.name}
        imageUrl={imageUrl ?? undefined}
        className="aspect-square h-auto w-full text-2xl shadow-card transition-[filter] duration-coda ease-coda group-hover:brightness-110"
      />
      <span className="min-w-0 max-w-full">
        <span className="block truncate text-sm font-semibold text-coda-text">{artist.name}</span>
        <span className="mt-0.5 block truncate text-xs text-coda-textMuted">
          {t('count.tracks', { count: artist.trackCount })}
        </span>
      </span>
    </button>
  );
}
