import { useT } from '../i18n/react';
import type { CodaSource, PlaylistOrigin } from '../types/music';
import { sourceLabel } from '../utils/formatters';
import { Tooltip } from './Tooltip';

/** Lokale Playlists haben keinen Herkunftshinweis; die Namen externer Quellen sind Markennamen. */
const HAS_ORIGIN_LABEL: Record<CodaSource, boolean> = { local: false, spotify: true, tidal: true, apple: true };

/** Anzeigename der Quelle einer gespiegelten Playlist; `null`, wenn kein Hinweis nötig ist. */
export function originLabel(origin: PlaylistOrigin | undefined): string | null {
  return origin && HAS_ORIGIN_LABEL[origin.source] ? sourceLabel(origin.source) : null;
}

/** Quellen-Tag für einzelne Quellen (z. B. "Lokal", "Spotify"), gleiche Optik wie der Herkunftshinweis. */
export function SourceBadge({ source }: { source: CodaSource }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full border border-coda-border px-2 py-0.5 text-[11px] font-medium leading-none text-coda-textMuted">
      {sourceLabel(source)}
    </span>
  );
}

/** Kleiner Herkunftshinweis ("Spotify") für aus einer Quelle gespiegelte Playlists. */
export function PlaylistOriginBadge({ origin }: { origin: PlaylistOrigin | undefined }) {
  const t = useT();
  const label = originLabel(origin);
  if (!label) {
    return null;
  }
  const tooltip = t(origin?.missingSince ? 'playlists.missingTooltip' : 'playlists.originTooltip', { source: label });
  // Der Badge liegt oft in einem Button und ist nicht fokussierbar; der Hinweis ist reiner Maus-Zusatz.
  return (
    <Tooltip label={tooltip} decorative className="inline-flex shrink-0">
      <span className="inline-flex shrink-0 items-center rounded-full border border-coda-border px-2 py-0.5 text-[11px] font-medium leading-none text-coda-textMuted">
        {label}
        {origin?.missingSince ? ` · ${t('playlists.onlyInCoda')}` : null}
      </span>
    </Tooltip>
  );
}
