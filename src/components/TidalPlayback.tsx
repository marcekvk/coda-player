import { ExternalLink, Play } from 'lucide-react';
import { useT } from '../i18n/react';
import { isTauri } from '../platform/isTauri';
import { tidalWebUrl } from '../tidal/openInTidal';
import type { TidalTarget } from '../tidal/openInTidal';
import { playsInCoda } from '../tidal/playable';
import type { CodaTrack } from '../types/music';

const LINK =
  'inline-flex items-center gap-1 rounded text-coda-accentText underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

/** Symbol der Abspiel-Knöpfe: Play, oder "öffnet extern" für Titel, die nur in Tidal laufen. */
export function PlayGlyph({ track, className }: { track: Pick<CodaTrack, 'activeSource'>; className: string }) {
  const Icon = playsInCoda(track) ? Play : ExternalLink;
  return <Icon className={className} aria-hidden="true" />;
}

/**
 * Hinweis unter den Aktionen von Album und Playlist, sobald Titel darin nur in Tidal laufen: warum Coda sie nicht spielt und
 * wohin es geht. Enthält die Liste auch abspielbare Titel, sagt er, dass die übrigen übersprungen werden.
 */
export function TidalPlaybackNote({ tracks, target }: { tracks: readonly CodaTrack[]; target: TidalTarget | null }) {
  const t = useT();
  const external = tracks.filter((track) => !playsInCoda(track)).length;
  if (external === 0) {
    return null;
  }
  return (
    <div data-testid="tidal-note" className="mt-4 max-w-prose space-y-1 rounded-lg border border-coda-border bg-coda-surface/40 px-3 py-2 text-xs text-coda-textMuted">
      <p>
        {external < tracks.length
          ? t('tidal.note.some', { count: external })
          : t(target ? 'tidal.note.all' : 'tidal.note.single')}
      </p>
      {/* In der Mac-App öffnet der Hauptknopf die Tidal-App; hier geht es ohne sie in den Webplayer. */}
      {target && isTauri() ? (
        <a href={tidalWebUrl(target)} target="_blank" rel="noopener noreferrer" className={LINK}>
          {t('tidal.openInBrowser')}
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      ) : null}
    </div>
  );
}
