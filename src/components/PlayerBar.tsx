import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';
import { useMemo } from 'react';
import {
  ListOrdered,
  Pause,
  PictureInPicture2,
  Pin,
  PinOff,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
} from 'lucide-react';
import { useT } from '../i18n/react';
import { isTauri } from '../platform/isTauri';
import { useMiniMode } from '../platform/useMiniMode';
import { useCodaStore } from '../store/useCodaStore';
import { useNavStore } from '../store/useNavStore';
import { playlistForContext } from '../utils/playbackContext';
import { playlistDisplayName } from '../utils/playlistFavorites';
import { albumKey } from '../utils/albums';
import { formatDuration, sourceLabel } from '../utils/formatters';
import { useProfileStore } from '../profile/useProfileStore';
import { useAlbumDetail } from './AlbumDetail';
import { ArtistLink } from './ArtistLink';
import { LikeButton } from './LikeButton';
import { CoverImage } from './TrackTable';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const SEEK_STEP_SEC = 5;


export interface PlayerBarProps {
  onOpenQueue?: () => void;
}

export function PlayerBar({ onOpenQueue }: PlayerBarProps) {
  const t = useT();
  const albumDetail = useAlbumDetail();
  const sidebarCollapsed = useProfileStore((s) => s.sidebarCollapsed);
  const currentTrack = useCodaStore((s) => s.currentTrack);
  const contextIds = useCodaStore((s) => s.contextIds);
  const playlists = useCodaStore((s) => s.playlists);
  // Aus welcher Playlist gerade gespielt wird (sonst keine): dann führt ein Link zurück in die Playlist.
  // Die Leiste rendert bei jedem Fortschritts-Tick; der Vergleich läuft nur bei neuem Kontext oder neuen Playlists.
  const contextPlaylist = useMemo(() => playlistForContext(playlists, contextIds), [playlists, contextIds]);
  const favoritesId = useCodaStore((s) => s.favoritesPlaylistId);
  const isPlaying = useCodaStore((s) => s.isPlaying);
  const progressSec = useCodaStore((s) => s.progressSec);
  const volume = useCodaStore((s) => s.volume);
  const playbackError = useCodaStore((s) => s.playbackError);
  const shuffle = useCodaStore((s) => s.shuffle);
  const repeat = useCodaStore((s) => s.repeat);
  const queueCount = useCodaStore((s) => s.queue.length);
  const next = useCodaStore((s) => s.next);
  const previous = useCodaStore((s) => s.previous);
  const toggleShuffle = useCodaStore((s) => s.toggleShuffle);
  const cycleRepeat = useCodaStore((s) => s.cycleRepeat);
  const togglePlay = useCodaStore((s) => s.togglePlay);
  const seek = useCodaStore((s) => s.seek);
  const setVolume = useCodaStore((s) => s.setVolume);
  const alwaysOnTop = useMiniMode((s) => s.alwaysOnTop);
  const toggleAlwaysOnTop = useMiniMode((s) => s.toggleAlwaysOnTop);
  const enterMini = useMiniMode((s) => s.enter);
  // Fenstersteuerung gibt es nur in der App, nicht in der Browser-Version.
  const inApp = isTauri();

  const repeatLabel = t(
    repeat === 'off' ? 'player.repeat.off' : repeat === 'all' ? 'player.repeat.all' : 'player.repeat.current',
  );
  const queueLabel =
    queueCount > 0 ? t('player.openQueueCount', { count: queueCount }) : t('player.openQueue');
  const hasTrack = currentTrack !== null;
  const durationSec = currentTrack?.durationSec ?? 0;
  const progressRatio = durationSec > 0 ? Math.min(1, progressSec / durationSec) : 0;

  const handleTogglePlay = () => {
    // Am Ende des Titels startet ein erneuter Klick von vorn.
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
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      seek(progressSec + SEEK_STEP_SEC);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      seek(progressSec - SEEK_STEP_SEC);
    } else if (event.key === 'Home') {
      event.preventDefault();
      seek(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      seek(durationSec);
    }
  };

  return (
    <footer
      aria-label={t('player.label')}
      data-player-bar=""
      className={`fixed bottom-0 right-0 z-40 border-t border-coda-border bg-coda-sunken transition-[left] duration-coda ease-coda md:min-h-24 ${
        sidebarCollapsed ? 'left-0 md:left-16' : 'left-0 md:left-64'
      }`}
    >
      {playbackError ? (
        <p
          role="alert"
          className="border-b border-coda-border bg-coda-base px-4 py-1.5 text-center text-xs text-coda-danger"
        >
          {playbackError}
        </p>
      ) : null}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(min-content,1fr)] md:min-h-[95px] md:gap-x-6 md:py-0">
        <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-3 md:col-auto md:row-auto">
          {/* Das Cover ist nur eine Maus-Zugabe; Tastatur und Hilfstechnik nutzen den Titel daneben. */}
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            disabled={!currentTrack}
            onClick={(event) => {
              if (currentTrack) {
                albumDetail.open(albumKey(currentTrack), event.currentTarget);
              }
            }}
            className={`group flex shrink-0 items-center rounded-lg enabled:cursor-pointer ${FOCUS_RING}`}
          >
            <CoverImage
              src={currentTrack?.coverUrl ?? ''}
              alt={currentTrack ? t('player.coverOf', { name: currentTrack.album || currentTrack.title }) : ''}
              className="h-10 w-10 transition-[filter] duration-coda group-enabled:group-hover:brightness-110 md:h-14 md:w-14"
              seed={currentTrack?.id}
            />
          </button>
          <span className="min-w-0">
            {currentTrack ? (
              <>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={t('albums.open', { title: currentTrack.album.trim() || t('albums.noAlbum') })}
                  onClick={(event) => albumDetail.open(albumKey(currentTrack), event.currentTarget)}
                  className={`block max-w-full truncate rounded text-left text-sm font-medium text-coda-text hover:underline ${FOCUS_RING}`}
                >
                  {currentTrack.title}
                </button>
                <ArtistLink name={currentTrack.artist} className="block text-xs text-coda-textMuted" />
                {contextPlaylist ? (
                  <button
                    type="button"
                    data-testid="player-from-playlist"
                    aria-haspopup="dialog"
                    onClick={(event) => useNavStore.getState().openPlaylist(contextPlaylist.id, event.currentTarget)}
                    className={`block max-w-full truncate rounded text-left text-xs text-coda-accentText hover:underline ${FOCUS_RING}`}
                  >
                    {t('player.fromPlaylist', { name: playlistDisplayName(contextPlaylist, favoritesId) })}
                  </button>
                ) : null}
              </>
            ) : (
              <span className="block truncate text-sm text-coda-textMuted">{t('player.noTrack')}</span>
            )}
          </span>
          {currentTrack ? <LikeButton track={currentTrack} align="start" /> : null}
          {currentTrack ? (
            <span className="hidden shrink-0 rounded-full border border-coda-accentText px-2 py-0.5 text-xs text-coda-accentText sm:inline">
              {sourceLabel(currentTrack.activeSource)}
            </span>
          ) : null}
        </div>

        <div className="contents md:flex md:flex-col md:items-center md:gap-1">
          <div className="col-start-2 row-start-1 flex items-center gap-1 md:col-auto md:row-auto md:gap-3">
            <Tooltip label={t('player.shuffle')} className="hidden md:inline-flex">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-pressed={shuffle}
                aria-label={t('player.shuffle')}
                className={`hidden rounded p-2 transition-colors md:inline-flex ${FOCUS_RING} ${
                  shuffle ? 'text-coda-accentText' : 'text-coda-textMuted hover:text-coda-text'
                }`}
              >
                <Shuffle className="h-4 w-4" aria-hidden="true" />
              </button>
            </Tooltip>
            <Tooltip label={t('player.previous')}>
              <button
                type="button"
                onClick={previous}
                disabled={!hasTrack}
                aria-label={t('player.previous')}
                className={`rounded p-2 text-coda-text transition-colors hover:text-coda-accentText disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-coda-text ${FOCUS_RING}`}
              >
                <SkipBack className="h-5 w-5" aria-hidden="true" />
              </button>
            </Tooltip>
            <Tooltip label={isPlaying ? t('player.pause') : t('player.play')}>
              <button
                type="button"
                onClick={handleTogglePlay}
                disabled={!hasTrack}
                aria-label={isPlaying ? t('player.pause') : t('player.play')}
                className={`flex h-10 w-10 items-center justify-center rounded-full bg-coda-accent text-coda-onAccent transition-colors hover:bg-coda-accentHover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-coda-accent ${FOCUS_RING}`}
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Play className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            </Tooltip>
            <Tooltip label={t('player.next')}>
              <button
                type="button"
                onClick={() => next()}
                disabled={!hasTrack}
                aria-label={t('player.next')}
                className={`rounded p-2 text-coda-text transition-colors hover:text-coda-accentText disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-coda-text ${FOCUS_RING}`}
              >
                <SkipForward className="h-5 w-5" aria-hidden="true" />
              </button>
            </Tooltip>
            <Tooltip label={repeatLabel} className="hidden md:inline-flex">
              <button
                type="button"
                onClick={cycleRepeat}
                aria-label={repeatLabel}
                aria-pressed={repeat !== 'off'}
                className={`hidden rounded p-2 transition-colors md:inline-flex ${FOCUS_RING} ${
                  repeat !== 'off' ? 'text-coda-accentText' : 'text-coda-textMuted hover:text-coda-text'
                }`}
              >
                {repeat === 'one' ? (
                  <Repeat1 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Repeat className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </Tooltip>
          </div>

          <div className="col-span-2 flex w-full max-w-xl items-center gap-2 text-xs tabular-nums text-coda-textMuted md:col-span-1">
            <span className="w-10 text-right">{formatDuration(hasTrack ? progressSec : 0)}</span>
            <div
              role="slider"
              tabIndex={hasTrack ? 0 : -1}
              aria-label={t('player.position')}
              aria-valuemin={0}
              aria-valuemax={durationSec}
              aria-valuenow={Math.round(hasTrack ? progressSec : 0)}
              aria-valuetext={t('player.positionText', {
                current: formatDuration(hasTrack ? progressSec : 0),
                total: formatDuration(durationSec),
              })}
              aria-disabled={!hasTrack}
              onClick={handleSeekClick}
              onKeyDown={handleSeekKey}
              className={`flex h-4 flex-1 items-center rounded ${hasTrack ? 'cursor-pointer' : 'cursor-default'} ${FOCUS_RING}`}
            >
              <div className="h-1 w-full overflow-hidden rounded-full bg-coda-border">
                <div
                  className="h-full rounded-full bg-coda-accent ring-1 ring-inset ring-coda-accentText/60"
                  style={{ width: `${progressRatio * 100}%` }}
                />
              </div>
            </div>
            <span className="w-10">{formatDuration(durationSec)}</span>
          </div>
        </div>

        <div className="hidden min-w-0 items-center justify-end gap-2 md:flex">
          {inApp ? (
            <>
              <Tooltip label={t('mini.alwaysOnTop')}>
                <button
                  type="button"
                  onClick={() => void toggleAlwaysOnTop()}
                  aria-pressed={alwaysOnTop}
                  aria-label={t('mini.alwaysOnTop')}
                  className={`rounded p-2 transition-colors ${FOCUS_RING} ${
                    alwaysOnTop ? 'text-coda-accentText' : 'text-coda-textMuted hover:text-coda-text'
                  }`}
                >
                  {alwaysOnTop ? (
                    <Pin className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <PinOff className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </Tooltip>
              <Tooltip label={t('mini.enterTooltip')}>
                <button
                  type="button"
                  onClick={() => void enterMini()}
                  aria-label={t('mini.enter')}
                  className={`rounded p-2 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
                >
                  <PictureInPicture2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </Tooltip>
            </>
          ) : null}
          {onOpenQueue ? (
            <Tooltip label={queueLabel} className="mr-2 inline-flex">
              <button
                type="button"
                onClick={onOpenQueue}
                aria-label={queueLabel}
                className={`mr-2 rounded p-2 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
              >
                <ListOrdered className="h-4 w-4" aria-hidden="true" />
              </button>
            </Tooltip>
          ) : null}
          <Volume2 className="h-4 w-4 shrink-0 text-coda-textMuted" aria-hidden="true" />
          <label htmlFor="player-volume" className="sr-only">
            {t('player.volume')}
          </label>
          <input
            id="player-volume"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(event) => setVolume(Number(event.target.value))}
            style={{ '--fill': `${Math.round(volume * 100)}%` } as CSSProperties}
            className={`coda-range w-20 min-w-0 lg:w-28 ${FOCUS_RING}`}
          />
        </div>
      </div>
    </footer>
  );
}
