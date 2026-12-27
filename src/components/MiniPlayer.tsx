import type { KeyboardEvent, MouseEvent } from 'react';
import { ExternalLink, Pause, PictureInPicture2, Pin, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward } from 'lucide-react';
import { useT } from '../i18n/react';
import { useMiniMode } from '../platform/useMiniMode';
import { isTauri } from '../platform/isTauri';
import { useCodaStore } from '../store/useCodaStore';
import { formatDuration } from '../utils/formatters';
import { shareTrackText } from '../utils/shareText';
import { CoverImage } from './CoverImage';
import { LikeButton, useIsLiked } from './LikeButton';
import { NoticeHost } from './NoticeHost';
import { ShareButton } from './ShareButton';
import { openInTidalWithNotice, tidalTrackTarget } from '../tidal/openInTidal';
import { playsInCoda } from '../tidal/playable';
import { Tooltip } from './Tooltip';

// Der Mini-Player hat immer einen dunklen Cover-Hintergrund, auch im Hellmodus. Darum feste Farben (weiß/Schwarz-Verlauf)
// und der Akzent als Farbe über die Variable `--coda-accent` statt `accentText` (im Hellmodus ein dunkles Olivgrün, auf
// Dunkel kaum sichtbar). Bewusst nicht die Tailwind-Klasse für den Flächen-Akzent als Textfarbe: Die verbietet der Quelltext-Wächter
// (contrast.test.ts) wegen hellem Grund im Hellmodus; hier ist der Grund immer dunkel.
const ACCENT_TEXT = 'text-[rgb(var(--coda-accent))]';
const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--coda-accent))]';
const ROUND_BUTTON = `pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full bg-black/40 text-white/90 backdrop-blur-sm transition-colors hover:bg-black/60 hover:text-white ${FOCUS_RING}`;
const ICON_BUTTON = `pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full text-white/80 transition-colors hover:text-white ${FOCUS_RING}`;
const TRANSPORT_BUTTON = `pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:text-[rgb(var(--coda-accent))] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-white ${FOCUS_RING}`;
const TOGGLE_BUTTON = `pointer-events-auto relative flex h-9 w-9 items-center justify-center rounded-full transition-colors ${FOCUS_RING}`;
const SEEK_STEP_SEC = 5;

/** Like (Stern wie in allen Ansichten) in der Optik des Mini-Players: weiß, geliebt in Akzentfarbe. */
function MiniLikeButton({ track }: { track: { id: string; title: string } }) {
  const liked = useIsLiked(track.id);
  return <LikeButton track={track} align="end" className={`${ICON_BUTTON} ${liked ? `!${ACCENT_TEXT}` : ''}`} />;
}

/**
 * Kompakte, quadratische Ansicht für das kleine Fenster (wie der Tidal-Mini-Player): Das Cover füllt die ganze
 * Fläche, darüber liegen Titel, Künstler, Fortschritt und eine Icon-Steuerung. Sie liest
 * und steuert denselben Store wie die Vollansicht; die Wiedergabe selbst läuft weiter über
 * `useAudioBridge` in der App.
 */
export function MiniPlayer() {
  const t = useT();
  const alwaysOnTop = useMiniMode((s) => s.alwaysOnTop);
  const exit = useMiniMode((s) => s.exit);
  const toggleAlwaysOnTop = useMiniMode((s) => s.toggleAlwaysOnTop);

  const currentTrack = useCodaStore((s) => s.currentTrack);
  const isPlaying = useCodaStore((s) => s.isPlaying);
  const progressSec = useCodaStore((s) => s.progressSec);
  const playbackError = useCodaStore((s) => s.playbackError);
  const next = useCodaStore((s) => s.next);
  const previous = useCodaStore((s) => s.previous);
  const togglePlay = useCodaStore((s) => s.togglePlay);
  const seek = useCodaStore((s) => s.seek);
  const shuffle = useCodaStore((s) => s.shuffle);
  const repeat = useCodaStore((s) => s.repeat);
  const toggleShuffle = useCodaStore((s) => s.toggleShuffle);
  const cycleRepeat = useCodaStore((s) => s.cycleRepeat);

  const hasTrack = currentTrack !== null;
  const durationSec = currentTrack?.durationSec ?? 0;
  const shownProgress = hasTrack ? progressSec : 0;
  const repeatLabel = t(
    repeat === 'off' ? 'player.repeat.off' : repeat === 'all' ? 'player.repeat.all' : 'player.repeat.current',
  );
  const progressRatio = durationSec > 0 ? Math.min(1, progressSec / durationSec) : 0;

  // Ein Titel, der nur in Tidal läuft (Quelle umgestellt oder aus einem älteren Stand): der Knopf führt dorthin.
  const externalTarget = currentTrack && !playsInCoda(currentTrack) ? tidalTrackTarget(currentTrack) : null;
  const playLabel = externalTarget ? t('tidal.openInApp') : isPlaying ? t('player.pause') : t('player.play');

  const handleTogglePlay = () => {
    if (externalTarget) {
      openInTidalWithNotice(externalTarget);
      return;
    }
    // Am Ende des Titels startet ein erneuter Klick von vorn (wie in der Vollansicht).
    if (!isPlaying && hasTrack && durationSec > 0 && progressSec >= durationSec) {
      seek(0);
    }
    togglePlay();
  };

  const handleSeekClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!hasTrack) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0) {
      return;
    }
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    seek(ratio * durationSec);
  };

  const handleSeekKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!hasTrack) {
      return;
    }
    const target =
      event.key === 'ArrowRight' || event.key === 'ArrowUp'
        ? progressSec + SEEK_STEP_SEC
        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
          ? progressSec - SEEK_STEP_SEC
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? durationSec
              : null;
    if (target !== null) {
      event.preventDefault();
      seek(target);
    }
  };

  // Ziehbereiche (Tauri): `data-tauri-drag-region` wirkt nur auf das Element, das das Attribut selbst
  // trägt. Das Cover (ganze Fläche) und der Kopfstreifen sind die Träger; die Ebene darüber ist
  // `pointer-events-none`, nur ihre Knöpfe und der Regler sind `pointer-events-auto`. So landet ein Klick auf
  // leerer Fläche (auch auf Titel und Künstler) beim Träger, und kein Knopf liegt je in einem Träger.
  // Interaktiv im Mini-Modus sind nur: Vollansicht, Pin, Album, Teilen, Like, Steuerung und der Regler.
  const tauri = isTauri();
  const dragProps = tauri ? { 'data-tauri-drag-region': '' } : {};
  const iconSize = 'h-5 w-5';

  return (
    <section
      aria-label={t('mini.label')}
      data-mini-player=""
      className="relative h-screen min-h-0 overflow-hidden bg-black text-white"
    >
      {/* Cover füllt die ganze Fläche; ohne Cover der Platzhalter-Verlauf der Coda-Palette (CoverImage). */}
      <div {...dragProps} data-testid="mini-cover" className="mini-cover absolute inset-0 z-0">
        <CoverImage
          src={currentTrack?.coverUrl ?? ''}
          alt={currentTrack ? t('player.coverOf', { name: currentTrack.album || currentTrack.title }) : ''}
          className="pointer-events-none h-full w-full rounded-none"
          seed={currentTrack?.id ?? 'coda-mini'}
        />
      </div>
      {/* Abdunklung: oben leicht (Knöpfe), unten stark (Titel, Regler, Steuerung). */}
      <div
        aria-hidden="true"
        data-testid="mini-scrim"
        className="pointer-events-none absolute inset-0 z-[1] bg-[linear-gradient(to_bottom,rgba(0,0,0,0.4)_0%,rgba(0,0,0,0)_30%,rgba(0,0,0,0.45)_55%,rgba(0,0,0,0.9)_100%)]"
      />
      {/* Kopfstreifen über die ganze Breite (auch hinter den Ampel-Knöpfen der Overlay-Titelleiste), ohne Knöpfe. */}
      {tauri ? (
        <div data-tauri-drag-region="" aria-hidden="true" data-testid="mini-drag-strip" className="absolute inset-x-0 top-0 z-[2] h-8" />
      ) : null}

      <div className="pointer-events-none relative z-10 flex h-full flex-col justify-between p-3">
        {/* Oben rechts wie in der Vollansicht: Pin, dann Wechsel zur Vollansicht (links liegen im Fenster die Ampel-Knöpfe). */}
        <div data-testid="mini-top" className="flex items-start justify-end gap-2">
          <Tooltip label={t('mini.alwaysOnTop')} placement="bottom">
            <button
              type="button"
              onClick={() => void toggleAlwaysOnTop()}
              aria-pressed={alwaysOnTop}
              aria-label={t('mini.alwaysOnTop')}
              className={`${ROUND_BUTTON} ${alwaysOnTop ? '!bg-coda-accent !text-coda-onAccent' : ''}`}
            >
              <Pin className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label={t('mini.exit')} placement="bottom" align="end">
            <button type="button" onClick={() => void exit()} aria-label={t('mini.exit')} className={ROUND_BUTTON}>
              <PictureInPicture2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          {playbackError ? (
            <p role="alert" className="rounded bg-black/60 px-2 py-1 text-center text-xs text-red-200">
              {playbackError}
            </p>
          ) : null}

          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              {currentTrack ? (
                <>
                  <p className="truncate text-lg font-bold leading-tight text-white">{currentTrack.title}</p>
                  <p className="truncate text-sm text-white/70">{currentTrack.artist}</p>
                </>
              ) : (
                <p className="truncate text-lg font-bold leading-tight text-white/80">{t('mini.nothingPlaying')}</p>
              )}
            </div>
            {currentTrack ? (
              <div className="flex shrink-0 items-center">
                <ShareButton
                  text={shareTrackText(currentTrack)}
                  ariaKey="share.trackAria"
                  params={{ title: currentTrack.title }}
                  align="end"
                  className={ICON_BUTTON}
                />
                <MiniLikeButton track={currentTrack} />
              </div>
            ) : null}
          </div>

          <div
            role="slider"
            tabIndex={hasTrack ? 0 : -1}
            aria-label={t('player.position')}
            aria-valuemin={0}
            aria-valuemax={durationSec}
            aria-valuenow={Math.round(shownProgress)}
            aria-valuetext={t('player.positionText', {
              current: formatDuration(shownProgress),
              total: formatDuration(durationSec),
            })}
            aria-disabled={!hasTrack}
            onClick={handleSeekClick}
            onKeyDown={handleSeekKey}
            className={`pointer-events-auto flex h-4 w-full items-center rounded-full ${hasTrack ? 'cursor-pointer' : 'cursor-default'} ${FOCUS_RING}`}
          >
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/30">
              <div data-testid="mini-progress-fill" className="h-full rounded-full bg-coda-accent" style={{ width: `${progressRatio * 100}%` }} />
            </div>
          </div>

          <div className="flex items-center justify-between px-1">
            <Tooltip label={t('player.shuffle')} align="start">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-pressed={shuffle}
                aria-label={t('player.shuffle')}
                className={`${TOGGLE_BUTTON} ${shuffle ? ACCENT_TEXT : 'text-white/70 hover:text-white'}`}
              >
                <Shuffle className="h-5 w-5" aria-hidden="true" />
                {shuffle ? <span aria-hidden="true" className="absolute bottom-0.5 h-1 w-1 rounded-full bg-coda-accent" /> : null}
              </button>
            </Tooltip>
            <Tooltip label={t('player.previous')}>
              <button type="button" onClick={previous} disabled={!hasTrack} aria-label={t('player.previous')} className={TRANSPORT_BUTTON}>
                <SkipBack className={`${iconSize} fill-current`} aria-hidden="true" />
              </button>
            </Tooltip>
            <Tooltip label={playLabel}>
              <button
                type="button"
                onClick={handleTogglePlay}
                disabled={!hasTrack}
                aria-label={playLabel}
                className={`pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-coda-accent text-coda-onAccent transition-colors hover:bg-coda-accentHover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-coda-accent ${FOCUS_RING}`}
              >
                {externalTarget ? <ExternalLink className="h-6 w-6" aria-hidden="true" /> : isPlaying ? <Pause className="h-6 w-6 fill-current" aria-hidden="true" /> : <Play className="h-6 w-6 fill-current" aria-hidden="true" />}
              </button>
            </Tooltip>
            <Tooltip label={t('player.next')}>
              <button type="button" onClick={() => next()} disabled={!hasTrack} aria-label={t('player.next')} className={TRANSPORT_BUTTON}>
                <SkipForward className={`${iconSize} fill-current`} aria-hidden="true" />
              </button>
            </Tooltip>
            <Tooltip label={repeatLabel} align="end">
              <button
                type="button"
                onClick={cycleRepeat}
                aria-pressed={repeat !== 'off'}
                aria-label={repeatLabel}
                className={`${TOGGLE_BUTTON} ${repeat !== 'off' ? ACCENT_TEXT : 'text-white/70 hover:text-white'}`}
              >
                {repeat === 'one' ? <Repeat1 className="h-5 w-5" aria-hidden="true" /> : <Repeat className="h-5 w-5" aria-hidden="true" />}
                {repeat !== 'off' ? <span aria-hidden="true" className="absolute bottom-0.5 h-1 w-1 rounded-full bg-coda-accent" /> : null}
              </button>
            </Tooltip>
          </div>
        </div>
      </div>
      <NoticeHost bottomClassName="bottom-28" />
    </section>
  );
}
