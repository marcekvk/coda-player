import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Disc, FileAudio, FolderSearch, ListEnd, Pause, Play, RotateCw, Shuffle, User, X, ExternalLink, ShoppingBag } from 'lucide-react';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { VIRTUALIZE_MIN_ROWS, useWindowedRows } from '../hooks/useWindowedRows';
import { usePlaylistReorder } from '../hooks/usePlaylistReorder';
import { useTrackSelection } from '../hooks/useTrackSelection';
import { useFormat, useT } from '../i18n/react';
import { applyFilterForAlbum, applyFilterForPlaylist } from '../store/openTargetFilter';
import { useCodaStore } from '../store/useCodaStore';
import { PLAYLIST_DETAIL_PREFIX, useNavStore } from '../store/useNavStore';
import { canRevealInFinder, revealInFinder } from '../localSources/revealInFinder';
import type { CodaPlaylist, CodaTrack, CollectionRecord } from '../types/music';
import {
  albumContextIds,
  albumDiscs,
  albumDuration,
  albumPlayRequest,
  artistDiffers,
  formatAlbumDuration,
  shuffledAlbumRequest,
  trackNumberLabel,
} from '../utils/albums';
import type { AlbumGroup } from '../utils/albums';
import { formatDuration } from '../utils/formatters';
import { playlistBackdropCover } from '../utils/playlistCover';
import { playlistDisplayName } from '../utils/playlistFavorites';
import { findAlbumOrRecord, findRecordDetail } from '../utils/recordAlbums';
import { shareAlbumText, sharePlaylistSummaryText } from '../utils/shareText';
import { AddToPlaylistMenu } from './AddToPlaylistMenu';
import { BulkActionBar } from './BulkActionBar';
import { AlbumLikeButton, LikeButton } from './LikeButton';
import { useVinylRecord } from '../hooks/useVinylRecord';
import { ShareButton } from './ShareButton';
import { TrackWishButton, WishButton } from './WishButton';
import { PopupMenu } from './PopupMenu';
import type { PopupMenuItem } from './PopupMenu';
import { openInTidalWithNotice, tidalAlbumTarget, tidalPlayAllTarget, tidalPlaylistTarget } from '../tidal/openInTidal';
import type { TidalTarget } from '../tidal/openInTidal';
import { albumWish, useWishMenuItem, wishTracks } from '../hooks/useWish';
import { goneTrackIdSet } from '../utils/playlistGone';
import { playlistCsvFileName, playlistsToCsv } from '../utils/playlistsCsv';
import { saveTextFile } from '../utils/saveTextFile';
import { playsInCoda } from '../tidal/playable';
import { PlayGlyph, TidalPlaybackNote } from './TidalPlayback';
import { ShelfAddIcon } from './ShelfAddIcon';
import { artistKey } from '../utils/artists';
import { TrackMenu } from './TrackMenu';
import { CoverImage, coverGradient, useResolvedCoverSrc } from './CoverImage';
import { Tooltip } from './Tooltip';
import { ArtistLink } from './ArtistLink';
import { MovePlaylistDialog, PlaylistEditDialog, PlaylistMenu, useDeletePlaylist } from './PlaylistParts';
import { PlaylistOriginBadge, SourceBadge, originLabel } from './PlaylistOriginBadge';
import { FavoritesStar, PlaylistCover } from './PlaylistTile';
import { RecordDialog } from './RecordDialog';
import { useRecordFilesImport } from './RecordFilesImport';
import { RecordFacts, RecordMenu, useDeleteRecord } from './RecordParts';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const PRIMARY_BUTTON = `inline-flex items-center gap-2 rounded-full bg-coda-accent px-5 py-2.5 text-sm font-semibold text-coda-onAccent shadow-card transition-colors duration-coda hover:bg-coda-accentHover ${FOCUS_RING}`;
const SECONDARY_BUTTON = `inline-flex items-center gap-2 rounded-full border border-coda-border bg-coda-surface/60 px-4 py-2.5 text-sm text-coda-text transition-colors duration-coda hover:bg-coda-raised ${FOCUS_RING}`;
/** Symbolknopf der zweiten Aktionszeile (Warteschlange, Playlist, Regal, Like, Teilen). */
const ICON_BUTTON = `inline-flex h-10 w-10 items-center justify-center rounded-full border border-coda-border bg-coda-surface/60 text-coda-text transition-colors duration-coda hover:bg-coda-raised ${FOCUS_RING}`;
const ICON_BUTTON_ACTIVE = 'border-coda-accentText text-coda-accentText';
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const TABLE_COLUMNS = 6;
/** Feste Zeilenhöhe der Playlist-Titelliste (Windowing ab `VIRTUALIZE_MIN_ROWS` Titeln; große Playlists haben Tausende). */
const PLAYLIST_ROW_HEIGHT = 56;
const DROP_MARK =
  'data-[drop=before]:[box-shadow:inset_0_2px_0_0_theme(colors.coda.accent)] data-[drop=after]:[box-shadow:inset_0_-2px_0_0_theme(colors.coda.accent)]';

function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) => element.closest('[inert], [aria-hidden="true"]') === null,
  );
}

/** Weichgezeichneter Hintergrund aus dem Cover (nur CSS). Dieselbe URL wie das große Cover: ein Bild, zwei Darstellungen. */
function CoverBackdrop({ src, seed }: { src: string; seed: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = src !== '' && failedSrc !== src;
  return (
    <div
      aria-hidden="true"
      data-testid="album-backdrop"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={showImage ? undefined : { backgroundImage: coverGradient(seed) }}
    >
      {showImage ? (
        <img
          src={src}
          alt=""
          decoding="async"
          className="h-full w-full scale-125 object-cover opacity-70 blur-3xl saturate-150"
          onError={() => setFailedSrc(src)}
        />
      ) : null}
      <div className="absolute inset-0 bg-gradient-to-b from-coda-base/55 via-coda-base/80 to-coda-base" />
    </div>
  );
}

/** Eine Seite der Karte; die abgewandte ist für Tastatur, Zeiger und Hilfstechnik gesperrt. */
function Face({
  side,
  active,
  label,
  children,
}: {
  side: 'front' | 'back';
  active: boolean;
  label: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) {
      (ref.current as HTMLDivElement & { inert: boolean }).inert = !active;
    }
  }, [active]);
  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      aria-hidden={!active}
      data-face={side}
      className={`flip-face ${side === 'back' ? 'flip-face-back' : ''}`}
    >
      {children}
    </div>
  );
}

/** Hinweis "Auf Platte in deiner Sammlung" mit Sprung zum Eintrag der Plattensammlung (schließt die Albumansicht). */
function VinylNotice({ record }: { record: CollectionRecord }) {
  const t = useT();
  const openRecord = useNavStore((s) => s.openRecord);
  return (
    <p data-testid="vinyl-notice" className="mt-3 inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-coda-text/90">
      <Disc className="h-4 w-4 text-coda-accentText" aria-hidden="true" />
      <span>{t('records.notice.onVinyl')}</span>
      <button
        type="button"
        onClick={() => openRecord(record.id)}
        aria-label={t('records.notice.openAria', { album: record.album })}
        className={`rounded text-coda-accentText underline-offset-2 hover:underline ${FOCUS_RING}`}
      >
        {t('records.notice.open')}
      </button>
    </p>
  );
}

/** Hinweis in der Platten-Detailansicht: die Platte ist auch ein Album der Kollektion (verknüpfte Dateien); Sprung zur Albumansicht. */
function RecordAlbumNotice({ albumKey, title }: { albumKey: string; title: string }) {
  const t = useT();
  const openAlbum = useNavStore((s) => s.openAlbum);
  return (
    <p data-testid="record-album-notice" className="mt-3 inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-coda-text/90">
      <Disc className="h-4 w-4 text-coda-accentText" aria-hidden="true" />
      <span>{t('records.detail.asAlbum')}</span>
      <button
        type="button"
        onClick={() => openAlbum(albumKey, null)}
        aria-label={t('records.detail.toAlbumAria', { album: title })}
        className={`rounded text-coda-accentText underline-offset-2 hover:underline ${FOCUS_RING}`}
      >
        {t('records.detail.toAlbum')}
      </button>
    </p>
  );
}

/** Rückseite einer Platte ohne Dateien: kein Titelverzeichnis, keine erfundenen Titel; "Audiodateien hinzufügen" startet den Import. */
function RecordNoFiles({ onAddFiles }: { onAddFiles: () => void }) {
  const t = useT();
  return (
    <div data-testid="record-no-files" className="mt-6 space-y-3 rounded-card border border-coda-border bg-coda-surface/40 p-5">
      <p className="text-base font-medium text-coda-text">{t('records.detail.noFiles')}</p>
      <p className="text-sm text-coda-textMuted">{t('records.detail.noFilesHint')}</p>
      <button type="button" onClick={onAddFiles} className={PRIMARY_BUTTON}>
        <FileAudio className="h-4 w-4" aria-hidden="true" />
        {t('records.files.add')}
      </button>
    </div>
  );
}

interface AlbumDialogProps {
  group: AlbumGroup;
  /** Gesetzt = Platten-Modus: dieselbe Ansicht für einen Eintrag der Plattensammlung (mit Platten-Angaben, Menü, Formular). */
  record?: CollectionRecord;
  /**
   * Gesetzt = Playlist-Modus: dieselbe Ansicht für eine Playlist. `group.tracks` sind ihre Titel in Playlist-Reihenfolge
   * (nicht in Albumreihenfolge), `group.title` ihr Anzeigename; Rückseite mit Umsortieren und Entfernen.
   */
  playlist?: CodaPlaylist;
  onClose: () => void;
  /** Element, das die Ansicht geöffnet hat; bekommt beim Schließen den Fokus zurück. */
  returnFocusTo: HTMLElement | null;
}

interface AlbumMenuProps {
  group: AlbumGroup;
  /** Künstler, wenn alle Titel denselben haben (sonst gibt es keinen Eintrag). */
  artist: string | null;
  revealPath: string | null;
  tidalTarget: TidalTarget | null;
}

/** 3-Punkte-Menü für Alben ohne Platte: Künstler öffnen und, sofern lokal, "Im Finder zeigen". Teilen steht als Icon in der Zeile. */
function AlbumMenu({ group, artist, revealPath, tidalTarget }: AlbumMenuProps) {
  const t = useT();
  const wish = useMemo(() => albumWish(group), [group]);
  const wishItems = useWishMenuItem(wish);
  const openArtist = useNavStore((s) => s.openArtist);
  const items: PopupMenuItem[] = [
    ...(artist
      ? [
          {
            id: 'artist',
            label: t('records.menu.artist'),
            icon: <User className="h-4 w-4" aria-hidden="true" />,
            onSelect: () => openArtist(artistKey({ artist })),
          },
        ]
      : []),
    ...wishItems,
    ...(revealPath
      ? [
          {
            id: 'reveal',
            label: t('albums.reveal'),
            icon: <FolderSearch className="h-4 w-4" aria-hidden="true" />,
            onSelect: () => void revealInFinder(revealPath),
          },
        ]
      : []),
    ...(tidalTarget
      ? [
          {
            id: 'tidal',
            label: t('tidal.openInApp'),
            icon: <ExternalLink className="h-4 w-4" aria-hidden="true" />,
            onSelect: () => openInTidalWithNotice(tidalTarget),
          },
        ]
      : []),
  ];
  if (items.length === 0) {
    return null;
  }
  return (
    <PopupMenu
      buttonLabel={t('albumMenu.menu', { title: group.title })}
      tooltip={t('trackMenu.tooltip')}
      items={items}
      className="ml-auto inline-flex"
      buttonClassName={`rounded-full bg-coda-base/70 p-2 text-coda-textMuted backdrop-blur transition-colors duration-coda hover:text-coda-text ${FOCUS_RING}`}
    />
  );
}

function AlbumDialog({ group, record, playlist, onClose, returnFocusTo }: AlbumDialogProps) {
  const t = useT();
  const format = useFormat();
  const reduced = useReducedMotion();
  const [flipped, setFlipped] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [bottomInset, setBottomInset] = useState(0);
  const previouslyFocused = useRef<Element | null>(
    typeof document === 'undefined' ? null : document.activeElement,
  );
  const flipRef = useRef<HTMLButtonElement>(null);

  const currentTrackId = useCodaStore((s) => s.currentTrack?.id ?? null);
  const isPlaying = useCodaStore((s) => s.isPlaying);
  const progressSec = useCodaStore((s) => s.progressSec);
  const currentDurationSec = useCodaStore((s) => s.currentTrack?.durationSec ?? 0);
  const play = useCodaStore((s) => s.play);
  const togglePlay = useCodaStore((s) => s.togglePlay);
  const seek = useCodaStore((s) => s.seek);
  const addToQueue = useCodaStore((s) => s.addToQueue);
  const onShelf = useCodaStore((s) => s.shelfAlbumKeys.includes(group.key));
  const addToShelf = useCodaStore((s) => s.addToShelf);
  const removeFromShelf = useCodaStore((s) => s.removeFromShelf);
  const removeTrackFromPlaylist = useCodaStore((s) => s.removeTrackFromPlaylist);
  const reorderHintId = useId();

  // Platten-Modus: Aktionen, die Dateien brauchen (Abspielen, Warteschlange, Playlist, Finder), gibt es nur mit verknüpften
  // Dateien; sonst "Audiodateien hinzufügen". Im Album-Modus zeigt der Vinyl-Hinweis die passende Platte (falls es eine gibt).
  // Playlist-Modus: Titel in Playlist-Reihenfolge, Cover aus Playlist oder Mosaik; ohne Regal, Like und "Zu Playlist".
  const isRecord = record !== undefined;
  const isPlaylist = playlist !== undefined;
  const dialogWish = useMemo(() => (playlist ? null : albumWish(group)), [playlist, group]);
  const goneIds = useMemo(() => (playlist ? goneTrackIdSet(playlist) : new Set<string>()), [playlist]);
  const playable = group.tracks.length > 0;
  const filesImport = useRecordFilesImport();
  const deleteRecord = useDeleteRecord();
  const deletePlaylist = useDeletePlaylist();
  const [editing, setEditing] = useState<{ cover: boolean } | null>(null);
  const [moving, setMoving] = useState(false);
  const vinylRecordFound = useVinylRecord(group);
  const vinylRecord = isRecord || isPlaylist ? undefined : vinylRecordFound;
  const discs = useMemo(
    () => (isPlaylist ? [{ disc: 1, tracks: group.tracks }] : albumDiscs(group.tracks)),
    [isPlaylist, group.tracks],
  );
  const orderedIds = useMemo(
    () => (isPlaylist ? group.tracks.map((track) => track.id) : albumContextIds(group.tracks)),
    [isPlaylist, group.tracks],
  );
  const selection = useTrackSelection(orderedIds);
  const duration = formatAlbumDuration(albumDuration(group.tracks));
  const hasCoverArea = isPlaylist || !group.isNoAlbum || group.coverUrl !== '';
  // Alle Quellen, bei denen es Titel des Albums gibt (nicht nur die, über die Coda abspielt): ein Tag je Quelle, unter dem Cover.
  const albumSources = [...new Set(group.tracks.flatMap((track) => track.sources))];
  const tableRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const virtualized = isPlaylist && group.tracks.length >= VIRTUALIZE_MIN_ROWS;
  const { start: windowStart, end: windowEnd } = useWindowedRows({
    count: group.tracks.length,
    rowHeight: PLAYLIST_ROW_HEIGHT,
    enabled: virtualized,
    anchorRef: bodyRef,
    scrollRef: tableRef,
  });
  const reorder = usePlaylistReorder({
    playlistId: playlist?.id,
    containerRef: tableRef,
    visibleIds: orderedIds,
    draggedIds: (trackId) => (selection.isSelected(trackId) ? selection.selectedIds : [trackId]),
    onMoved: (trackId, position, count) => {
      const title = group.tracks.find((track) => track.id === trackId)?.title ?? '';
      setMessage(t('queue.moved', { title, position, count }));
    },
  });
  // Das Cover wird einmal aufgelöst (lokale Cover: eine Object-URL) und von Vorderseite und Hintergrund geteilt.
  const cover = useResolvedCoverSrc(group.coverUrl);
  const showTracks = playable || !isRecord;
  const meta = (
    isPlaylist
      ? [t('count.tracks', { count: group.tracks.length }), duration]
      : [
          group.year ? String(group.year) : '',
          record?.label ?? '',
          showTracks ? t('count.tracks', { count: group.tracks.length }) : '',
          showTracks ? duration : '',
        ]
  )
    .filter(Boolean)
    .join(' · ');

  // Fokus beim Öffnen auf den Dialog, beim Schließen zurück zum auslösenden Element; Seite dahinter nicht scrollen.
  useEffect(() => {
    dialogRef.current?.focus({ preventScroll: true });
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
      const target = returnFocusTo ?? previouslyFocused.current;
      if (target instanceof HTMLElement && target.isConnected) {
        target.focus({ preventScroll: true });
      }
    };
  }, [returnFocusTo]);

  // Vollbild über der Seite, aber oberhalb der Player-Leiste, damit Steuerung und laufender Titel sichtbar bleiben.
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>('[data-player-bar]');
    if (!bar) {
      return;
    }
    const measure = () => setBottomInset(Math.round(bar.getBoundingClientRect().height));
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(bar);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, []);

  // Escape und Tab-Falle. Ein Dialog darüber (Metadaten bearbeiten) liegt als Portal außerhalb des
  // Dialogs im DOM; seine Tasten gehören ihm und werden hier ignoriert.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      const target = event.target as Node | null;
      if (!dialog || !target) {
        return;
      }
      const owned = dialog.contains(target) || target === document.body || target === document.documentElement;
      if (!owned) {
        return;
      }
      if (event.key === 'Escape') {
        // Ein offenes Menü (Zu Playlist hinzufügen) schließt sich zuerst selbst.
        if (dialog.querySelector('[aria-haspopup][aria-expanded="true"]')) {
          return;
        }
        event.preventDefault();
        if (flipped) {
          setFlipped(false);
          flipRef.current?.focus();
        } else {
          onClose();
        }
        return;
      }
      if (event.key === 'Tab') {
        const items = focusableIn(dialog);
        if (items.length === 0) {
          event.preventDefault();
          dialog.focus();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || active === dialog || !dialog.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [flipped, onClose]);

  const toggleFlip = () => {
    setFlipped((value) => !value);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  };

  const handlePlayTrack = (track: CodaTrack) => {
    if (currentTrackId === track.id && isPlaying) {
      togglePlay();
      return;
    }
    if (currentTrackId === track.id && currentDurationSec > 0 && progressSec >= currentDurationSec) {
      seek(0);
    }
    // Album: Albumreihenfolge; Playlist: ihre eigene Reihenfolge (auch beim Weiter/Zurück).
    const request = isPlaylist ? { track, contextIds: orderedIds } : albumPlayRequest(group.tracks, track.id);
    if (request) {
      play(request.track, request.contextIds);
    }
  };

  // Läuft alles nur in Tidal, führt der Hauptknopf dorthin (ganzes Album bzw. ganze Playlist); Mischen und Warteschlange entfallen.
  const codaPlayable = group.tracks.some(playsInCoda);
  const tidalAllTarget = tidalPlayAllTarget(group.tracks, playlist);

  /** Startet beim ersten Titel, den Coda selbst spielt; der Kontext bleibt die ganze Liste (der Rest wird übersprungen). */
  const playFrom = (contextIds: string[]) => {
    const first = contextIds
      .map((id) => group.tracks.find((track) => track.id === id))
      .find((track) => track !== undefined && playsInCoda(track));
    if (first) {
      play(first, contextIds);
    }
  };

  const handlePlayAll = () => playFrom(orderedIds);

  const handleShuffle = () => playFrom(shuffledAlbumRequest(group.tracks)?.contextIds ?? []);

  const handleQueue = () => {
    const ids = orderedIds.filter((id) => group.tracks.some((track) => track.id === id && playsInCoda(track)));
    for (const id of ids) {
      addToQueue(id);
    }
    setMessage(t('albums.queued', { tracks: t('count.tracks', { count: ids.length }) }));
  };

  // Der erste lokale Titel des Albums zeigt im Finder den Ordner des Albums.
  const revealTrack = group.tracks.find((track) => canRevealInFinder(track));

  const handleToggleShelf = () => {
    if (onShelf) {
      removeFromShelf(group.key);
      setMessage(t('albums.shelfRemoved'));
    } else {
      addToShelf(group.key);
      setMessage(t('albums.shelfAdded'));
    }
  };

  const handleDeleteRecord = () => {
    if (record && deleteRecord(record)) {
      onClose();
    }
  };

  const handleExportPlaylist = async () => {
    if (!playlist) {
      return;
    }
    const { tracks, favoritesPlaylistId } = useCodaStore.getState();
    try {
      const csv = playlistsToCsv([playlist], tracks, favoritesPlaylistId);
      if (await saveTextFile(playlistCsvFileName(group.title), csv, 'text/csv;charset=utf-8')) {
        setMessage(t('playlistsCsv.done'));
      }
    } catch {
      setMessage(t('playlistsCsv.failed'));
    }
  };

  const handleDeletePlaylist = () => {
    if (playlist && deletePlaylist({ id: playlist.id, name: group.title })) {
      onClose();
    }
  };

  const actions = (
    <div
      role="group"
      aria-label={isRecord ? t('records.actions') : isPlaylist ? t('playlists.actions') : t('albums.actions')}
      className="space-y-3"
    >
      {/* Zeile 1: die Hauptaktionen; eine Platte ohne Dateien bietet stattdessen "Audiodateien hinzufügen". */}
      <div className="flex flex-wrap items-center gap-2">
        {playable && !codaPlayable ? (
          tidalAllTarget ? (
            <button type="button" onClick={() => openInTidalWithNotice(tidalAllTarget)} className={PRIMARY_BUTTON}>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              {t('tidal.openInApp')}
            </button>
          ) : null
        ) : playable ? (
          <>
            <button type="button" onClick={handlePlayAll} className={PRIMARY_BUTTON}>
              <Play className="h-4 w-4" aria-hidden="true" />
              {t('albums.play')}
            </button>
            <button type="button" onClick={handleShuffle} className={SECONDARY_BUTTON}>
              <Shuffle className="h-4 w-4" aria-hidden="true" />
              {t('albums.shuffle')}
            </button>
          </>
        ) : record ? (
          <button type="button" onClick={() => filesImport.start(record)} className={PRIMARY_BUTTON}>
            <FileAudio className="h-4 w-4" aria-hidden="true" />
            {t('records.files.add')}
          </button>
        ) : null}
      </div>
      {/* Zeile 2: Symbolknöpfe mit Tooltip und aria-label. */}
      <div className="flex flex-wrap items-center gap-2">
        {playable ? (
          <>
            {codaPlayable ? (
              <Tooltip label={t('albums.queue')} align="start">
                <button type="button" onClick={handleQueue} aria-label={t('albums.queue')} className={ICON_BUTTON}>
                  <ListEnd className="h-4 w-4" aria-hidden="true" />
                </button>
              </Tooltip>
            ) : null}
            {isPlaylist ? null : <AddToPlaylistMenu trackIds={orderedIds} iconOnly buttonClassName={ICON_BUTTON} />}
          </>
        ) : null}
        {group.isNoAlbum || isPlaylist ? null : (
          <Tooltip label={onShelf ? t('albums.shelfRemove') : t('albums.shelfAdd')} align={playable ? 'center' : 'start'}>
            <button
              type="button"
              onClick={handleToggleShelf}
              aria-pressed={onShelf}
              aria-label={onShelf ? t('albums.shelfRemove') : t('albums.shelfAdd')}
              className={`${ICON_BUTTON} ${onShelf ? ICON_BUTTON_ACTIVE : ''}`}
            >
              <ShelfAddIcon onShelf={onShelf} />
            </button>
          </Tooltip>
        )}
        {/* Playlists haben kein eigenes Like: Titel-Likes sammeln sich in "Lieblingslieder", Alben haben die Lieblingsalben. */}
        {isPlaylist ? null : (
          <AlbumLikeButton
            albumKey={group.key}
            title={group.title}
            className={ICON_BUTTON}
            activeClassName={ICON_BUTTON_ACTIVE}
          />
        )}
        {isPlaylist ? (
          playable ? (
            <Tooltip label={t('wishlist.playlistAdd')}>
              <button type="button" onClick={() => wishTracks(group.tracks)} aria-label={t('wishlist.playlistAdd')} className={ICON_BUTTON}>
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              </button>
            </Tooltip>
          ) : null
        ) : (
          <WishButton wish={dialogWish} className={ICON_BUTTON} activeClassName={ICON_BUTTON_ACTIVE} />
        )}
        <ShareButton
          text={
            playlist
              ? sharePlaylistSummaryText(group.title, t('count.tracks', { count: group.tracks.length }))
              : shareAlbumText(record ? { artist: record.artist, title: record.album } : group)
          }
          ariaKey={isPlaylist ? 'share.playlistAria' : 'share.albumAria'}
          params={{ title: group.title }}
          className={ICON_BUTTON}
        />
      </div>
    </div>
  );

  const motion = reduced ? 'reduced' : 'full';
  const artistLine = group.artist;

  return createPortal(
    // Die Ansicht liegt im React-Baum unter dem Auslöser; Klicks darin dürfen ihn nicht erreichen.
    <div
      className="fixed inset-x-0 top-0 z-[35] flex"
      style={{ bottom: bottomInset }}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={group.title}
        tabIndex={-1}
        data-motion={motion}
        className="relative flex h-full w-full flex-col overflow-hidden bg-coda-base outline-none"
      >
        <CoverBackdrop src={cover} seed={group.key} />
        {isRecord ? filesImport.element : null}

        <div ref={scrollRef} className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable]">
          <div className="sticky top-0 z-10 mx-auto flex w-full max-w-6xl items-center justify-start gap-3 px-5 pb-2 pt-4 sm:px-8 sm:pt-6">
            {/* Schließen links, daneben das Umdrehen (Titelliste). */}
            <Tooltip label={t('common.closeDialog')} align="start" placement="bottom">
              <button
                type="button"
                onClick={onClose}
                aria-label={t('common.closeDialog')}
                className={`rounded-full bg-coda-base/70 p-2 text-coda-textMuted backdrop-blur transition-colors duration-coda hover:text-coda-text ${FOCUS_RING}`}
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </Tooltip>
            <button
              ref={flipRef}
              type="button"
              onClick={toggleFlip}
              className={`inline-flex items-center gap-2 rounded-full border border-coda-border bg-coda-base/70 px-4 py-2 text-sm text-coda-text backdrop-blur transition-colors duration-coda hover:bg-coda-raised ${FOCUS_RING}`}
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" />
              {flipped ? t('albums.flipToFront') : t('albums.flipToBack')}
            </button>
            {playlist ? (
              <PlaylistMenu
                name={group.title}
                onEdit={setEditing}
                onMove={() => setMoving(true)}
                onDelete={handleDeletePlaylist}
                onExport={() => void handleExportPlaylist()}
                onWish={() => wishTracks(group.tracks)}
                tidalTarget={tidalPlaylistTarget(playlist)}
                className="ml-auto inline-flex"
                buttonClassName={`rounded-full bg-coda-base/70 p-2 text-coda-textMuted backdrop-blur transition-colors duration-coda hover:text-coda-text ${FOCUS_RING}`}
              />
            ) : record ? (
              <RecordMenu
                record={record}
                files={group.tracks}
                onEdit={setEditing}
                onAddFiles={() => filesImport.start(record)}
                onDelete={handleDeleteRecord}
                className="ml-auto inline-flex"
                buttonClassName={`rounded-full bg-coda-base/70 p-2 text-coda-textMuted backdrop-blur transition-colors duration-coda hover:text-coda-text ${FOCUS_RING}`}
              />
            ) : (
              <AlbumMenu
                group={group}
                artist={group.tracks.every((track) => !artistDiffers(track, group.artist)) && group.artist ? group.artist : null}
                revealPath={revealTrack?.localPath ?? null}
                tidalTarget={group.isNoAlbum ? null : tidalAlbumTarget(group.tracks)}
              />
            )}
          </div>

          {/* Oben verankert (kein vertikales Zentrieren): Cover und Kopfzeile stehen in jeder Ansicht an derselben Stelle. */}
          <div className="flip-scene mx-auto w-full max-w-6xl px-5 pb-8 pt-4 sm:px-8 sm:pb-10">
            <div className="flip-card" data-flipped={flipped} data-motion={motion}>
              <Face side="front" active={!flipped} label={t('albums.faceFront')}>
                <div className="grid items-start gap-6 md:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] md:gap-10">
                  <div className="min-w-0">
                    {playlist ? (
                      <div className="w-full max-w-xs md:max-w-none">
                        <PlaylistCover playlist={playlist} tracks={group.tracks} className="rounded-card shadow-cover" />
                      </div>
                    ) : hasCoverArea ? (
                      <CoverImage
                        src={cover}
                        alt=""
                        className="aspect-square w-full max-w-xs rounded-card shadow-cover md:max-w-none"
                        seed={group.key}
                      />
                    ) : (
                      // Ohne Cover bleibt die Spalte frei, damit der Text in allen Ansichten gleich weit links steht.
                      <div aria-hidden="true" className="hidden md:block" />
                    )}
                    {/* Unter dem Cover: woher die Angabe stammt (Quelle, eigene Playlist) und Hinweise zur Platte. */}
                    <div className="mt-4 space-y-2 text-xs text-coda-textMuted">
                    {playlist ? (
                    <p data-testid="playlist-origin" className="flex flex-wrap items-center gap-2 text-xs text-coda-textMuted">
                      {originLabel(playlist.origin) ? (
                      <>
                        <PlaylistOriginBadge origin={playlist.origin} />
                      </>
                      ) : (
                      <span className="inline-flex items-center rounded-full border border-coda-border px-2 py-0.5 text-[11px] font-medium leading-none">
                        {t('playlists.origin.own')}
                      </span>
                      )}
                      {playlist.origin?.missingSince ? (
                        <span data-testid="playlist-missing" className="basis-full">
                          {t('playlists.missingNote', {
                            source: originLabel(playlist.origin) ?? '',
                            date: format.date(playlist.origin.missingSince),
                          })}
                        </span>
                      ) : null}
                    </p>
                    ) : null}
                      {!playlist && albumSources.length > 0 ? (
                      <p className="flex flex-wrap items-center gap-2">
                        {albumSources.map((source) => (
                          <SourceBadge key={source} source={source} />
                        ))}
                      </p>
                    ) : null}
                    {vinylRecord ? <VinylNotice record={vinylRecord} /> : null}
                      {record && playable ? <RecordAlbumNotice albumKey={group.key} title={group.title} /> : null}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium uppercase tracking-[0.2em] text-coda-textMuted">
                      {isRecord ? t('records.kind') : isPlaylist ? t('playlists.kind') : t('albums.kind')}
                    </p>
                    {/* `sm:text-5xl` setzt die Zeilenhöhe auf 1 zurück; ohne `sm:leading-tight` schneidet line-clamp Unterlängen (g, p, y) ab.
                        Der Titel belegt immer drei Zeilen und wird danach gekürzt (voller Titel im Tooltip), damit Interpret und Angaben nicht springen. */}
                    <h2 className="mt-2 flex min-h-[3.75em] items-start gap-3 text-3xl font-semibold leading-tight tracking-tight text-coda-text sm:text-5xl sm:leading-tight">
                      {playlist ? <FavoritesStar playlistId={playlist.id} className="[&_svg]:h-7 [&_svg]:w-7 sm:[&_svg]:h-9 sm:[&_svg]:w-9" /> : null}
                      <span className="line-clamp-3 min-w-0 break-words" title={group.title}>
                        {group.title}
                      </span>
                    </h2>
                    <p className="mt-3 min-h-[1.75rem] text-lg text-coda-text/90">
                      {artistLine ? <ArtistLink name={artistLine} /> : null}
                    </p>
                    <p className="mt-1 min-h-[1.25rem] text-sm text-coda-textMuted">{meta}</p>
                    <div className="mt-7">{actions}</div>
                    <p role="status" className="mt-3 min-h-[1rem] text-xs text-coda-textMuted">
                      {message}
                    </p>
                    <TidalPlaybackNote tracks={group.tracks} target={tidalAllTarget} />
                    {/* Zusätzliche Angaben stehen unter den Aktionen, damit sie die Kopfzeile nicht verschieben. */}
                    {playlist ? (
                      <div className="mt-4 space-y-2">
                        {playlist.description ? (
                          <p className="max-w-prose whitespace-pre-line break-words text-base text-coda-text/90">{playlist.description}</p>
                        ) : null}
                      </div>
                    ) : null}
                    {record ? <RecordFacts record={record} fileCount={group.tracks.length} /> : null}
                  </div>
                </div>
              </Face>

              <Face side="back" active={flipped} label={t('albums.faceBack')}>
                <div>
                  <div className="flex items-center gap-4">
                    {hasCoverArea ? (
                      <CoverImage src={cover} alt="" className="h-16 w-16 rounded-lg shadow-card" seed={group.key} />
                    ) : null}
                    <div className="min-w-0">
                      <h2 className="truncate text-2xl font-semibold tracking-tight text-coda-text">{group.title}</h2>
                      <p className="truncate text-sm text-coda-textMuted">
                        {[artistLine, meta].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </div>

                  {record && !playable ? (
                    <RecordNoFiles onAddFiles={() => filesImport.start(record)} />
                  ) : (
                    <>
                      <div className="mt-4">{actions}</div>
                    <p role="status" className="mt-3 min-h-[1rem] text-xs text-coda-textMuted">
                      {message}
                    </p>

                    {isPlaylist && !playable ? (
                      <p className="mt-10 text-center text-sm text-coda-textMuted">{t('playlists.emptyPlaylist')}</p>
                    ) : (
                    <div
                      ref={tableRef}
                      aria-describedby={isPlaylist ? reorderHintId : undefined}
                      className="mt-4 max-h-[calc(100dvh-27rem)] min-h-[14rem] overflow-y-auto overflow-x-hidden rounded-card"
                    >
                      {isPlaylist ? (
                        <p id={reorderHintId} className="sr-only">
                          {t('playlists.reorder.hint')}
                        </p>
                      ) : null}
                      {selection.selectedIds.length > 0 ? (
                        <BulkActionBar
                          selectedIds={selection.selectedIds}
                          onClear={selection.clear}
                          stickyClassName="sticky top-0 z-20"
                          playlistId={playlist?.id}
                        />
                      ) : null}

                      <table className="mt-5 w-full table-fixed border-collapse text-left text-sm">
                        <caption className="sr-only">{t('albums.tracklist', { title: group.title })}</caption>
                        <thead>
                          <tr className="border-b border-coda-border text-xs uppercase tracking-wider text-coda-textMuted">
                            <th scope="col" className="w-10 py-2 pl-2 pr-1 font-medium">
                              <input
                                type="checkbox"
                                aria-label={t('tracks.selectAll')}
                                checked={selection.allSelected}
                                ref={(el) => {
                                  if (el) {
                                    el.indeterminate = selection.selectedIds.length > 0 && !selection.allSelected;
                                  }
                                }}
                                onChange={() => (selection.allSelected ? selection.clear() : selection.selectAll())}
                                className="h-4 w-4 cursor-pointer accent-coda-accentText"
                              />
                            </th>
                            <th scope="col" className="w-12 px-1 py-2 text-center font-medium">
                              {t('albums.col.number')}
                            </th>
                            <th scope="col" className="px-2 py-2 font-medium">
                              {t('tracks.col.title')}
                            </th>
                            <th scope="col" className="hidden w-1/4 px-2 py-2 font-medium sm:table-cell">
                              {t('tracks.col.artist')}
                            </th>
                            <th scope="col" className="w-16 px-2 py-2 text-right font-medium">
                              {t('tracks.col.duration')}
                            </th>
                            <th scope="col" className="w-20 px-2 py-2 sm:w-36">
                              <span className="sr-only">{t('tracks.col.actions')}</span>
                            </th>
                          </tr>
                        </thead>
                        {discs.map((disc) => (
                          <tbody key={disc.disc} ref={isPlaylist ? bodyRef : undefined}>
                            {virtualized && windowStart > 0 ? (
                              <tr aria-hidden="true" style={{ height: windowStart * PLAYLIST_ROW_HEIGHT }}>
                                <td colSpan={TABLE_COLUMNS} className="p-0" />
                              </tr>
                            ) : null}
                            {discs.length > 1 ? (
                              <tr>
                                <th
                                  scope="rowgroup"
                                  colSpan={TABLE_COLUMNS}
                                  className="px-2 pb-1 pt-4 text-xs font-medium uppercase tracking-wider text-coda-textMuted"
                                >
                                  {t('albums.disc', { number: disc.disc })}
                                </th>
                              </tr>
                            ) : null}
                            {(virtualized ? disc.tracks.slice(windowStart, windowEnd) : disc.tracks).map((track, offset) => {
                              const index = (virtualized ? windowStart : 0) + offset;
                              const isCurrent = currentTrackId === track.id;
                              const showPause = isCurrent && isPlaying;
                              const isSelected = selection.isSelected(track.id);
                              // In einer Playlist nennt jede Zeile ihren Künstler (es gibt keinen Album-Künstler).
                              const differs = isPlaylist || artistDiffers(track, group.artist);
                              return (
                                <tr
                                  key={track.id}
                                  data-testid="album-row"
                                  onClick={() => handlePlayTrack(track)}
                                  aria-current={isCurrent ? 'true' : undefined}
                                  style={virtualized ? { height: PLAYLIST_ROW_HEIGHT } : undefined}
                                  {...(reorder.rowProps ? reorder.rowProps(track.id) : {})}
                                  className={`group/row cursor-pointer border-b border-coda-borderSoft transition-colors duration-150 hover:bg-coda-surface/70 ${isPlaylist ? DROP_MARK : ''} ${isSelected ? 'bg-coda-accent/10' : isCurrent ? 'bg-coda-surface/60' : ''}`}
                                >
                                  <td
                                    className="py-2 pl-2 pr-1"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      selection.toggle(track.id, event.shiftKey);
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      aria-label={t('tracks.select', { title: track.title })}
                                      checked={isSelected}
                                      onChange={() => undefined}
                                      className="h-4 w-4 cursor-pointer accent-coda-accentText"
                                    />
                                  </td>
                                  <td className="px-1 py-2 text-center">
                                    <button
                                      type="button"
                                      aria-label={t('tracks.playAria', {
                                        action: !playsInCoda(track) ? t('tidal.openInApp') : showPause ? t('tracks.pausing') : t('tracks.playing'),
                                        title: track.title,
                                        artist: track.artist,
                                      })}
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        handlePlayTrack(track);
                                      }}
                                      className={`relative inline-flex h-8 w-8 items-center justify-center rounded tabular-nums ${FOCUS_RING} ${isCurrent ? 'text-coda-accentText' : 'text-coda-textMuted'}`}
                                    >
                                      <span
                                        aria-hidden="true"
                                        className={`transition-opacity duration-150 ${isCurrent ? 'opacity-0' : 'group-hover/row:opacity-0 group-focus-within/row:opacity-0'}`}
                                      >
                                        {isPlaylist ? String(index + 1) : trackNumberLabel(track, index)}
                                      </span>
                                      <span
                                        aria-hidden="true"
                                        className={`absolute inset-0 flex items-center justify-center text-coda-accentText transition-opacity duration-150 ${isCurrent ? 'opacity-100' : 'opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100'}`}
                                      >
                                        {showPause ? <Pause className="h-4 w-4" /> : <PlayGlyph track={track} className="h-4 w-4" />}
                                      </span>
                                    </button>
                                  </td>
                                  <td className="px-2 py-2">
                                    <div
                                      className={`flex items-center gap-2 font-medium ${isCurrent ? 'text-coda-accentText' : 'text-coda-text'}`}
                                    >
                                      <span className="min-w-0 truncate">{track.title}</span>
                                      {goneIds.has(track.id) ? (
                                        <Tooltip
                                          label={t('playlists.goneTooltip', { source: originLabel(playlist?.origin) ?? '' })}
                                          decorative
                                          className="inline-flex shrink-0"
                                        >
                                          <span className="rounded-full border border-coda-border px-2 py-0.5 text-xs font-normal text-coda-textMuted">
                                            {t('playlists.onlyInCoda')}
                                          </span>
                                        </Tooltip>
                                      ) : null}
                                      {/* Titel ohne Datei bleiben in der Playlist; der Hinweis ist derselbe wie in der Titelliste. */}
                                      {isPlaylist && track.missing ? (
                                        <span className="shrink-0 rounded-full border border-coda-danger px-2 py-0.5 text-xs font-normal text-coda-danger">
                                          {t('tracks.fileMissing')}
                                        </span>
                                      ) : null}
                                    </div>
                                    {differs ? (
                                      <div className="truncate text-xs text-coda-textMuted sm:hidden">
                                        <ArtistLink name={track.artist} stopPropagation />
                                      </div>
                                    ) : null}
                                  </td>
                                  <td className="hidden truncate px-2 py-2 text-coda-textMuted sm:table-cell">
                                    {differs ? <ArtistLink name={track.artist} stopPropagation /> : ''}
                                  </td>
                                  <td className="px-2 py-2 text-right tabular-nums text-coda-textMuted">
                                    {formatDuration(track.durationSec)}
                                  </td>
                                  <td className="px-2 py-2">
                                    <div className="flex items-center justify-end gap-0.5">
                                      <LikeButton track={track} />
                                      <TrackWishButton track={track} />
                                      {playlist ? (
                                        <Tooltip label={t('playlists.removeTrack')} align="end">
                                          <button
                                            type="button"
                                            aria-label={t('playlists.removeTrackAria', { title: track.title })}
                                            onClick={(event) => {
                                              event.stopPropagation();
                                              removeTrackFromPlaylist(playlist.id, track.id);
                                            }}
                                            className={`rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
                                          >
                                            <X className="h-4 w-4" aria-hidden="true" />
                                          </button>
                                        </Tooltip>
                                      ) : null}
                                      {/* Sonst nur das Menü: Warteschlange, Metadaten, Teilen; "Zum Album" entfällt im Album selbst, "Zum Künstler" schließt zuerst die Ansicht. */}
                                      <TrackMenu track={track} hideAlbum={!isPlaylist} beforeNavigate={onClose} queueInMenu editMetadata />
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                            {virtualized && windowEnd < disc.tracks.length ? (
                              <tr aria-hidden="true" style={{ height: (disc.tracks.length - windowEnd) * PLAYLIST_ROW_HEIGHT }}>
                                <td colSpan={TABLE_COLUMNS} className="p-0" />
                              </tr>
                            ) : null}
                          </tbody>
                        ))}
                      </table>
                    </div>
                    )}
                    </>
                  )}
                </div>
              </Face>
            </div>
          </div>
        </div>
        {record && editing
          ? createPortal(
              <RecordDialog record={record} {...(editing.cover ? { initialFocus: 'cover' as const } : {})} onClose={() => setEditing(null)} />,
              document.body,
            )
          : null}
        {playlist && editing
          ? createPortal(
              <PlaylistEditDialog playlist={playlist} {...(editing.cover ? { initialFocus: 'cover' as const } : {})} onClose={() => setEditing(null)} />,
              document.body,
            )
          : null}
        {playlist && moving ? createPortal(<MovePlaylistDialog playlist={playlist} onClose={() => setMoving(false)} />, document.body) : null}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Die Playlist als Albumgruppe der Ansicht: Schlüssel = Verlaufsschlüssel, Titel = Anzeigename, keine Künstlerzeile.
 * `tracks` in Playlist-Reihenfolge; Titel, die es nicht mehr gibt, fallen weg. `coverUrl` ist das Bild für den Hintergrund
 * (gesetztes Cover, sonst das erste Titel-Cover).
 */
function playlistGroup(playlist: CodaPlaylist, allTracks: readonly CodaTrack[], favoritesId: string | null): AlbumGroup {
  const byId = new Map(allTracks.map((track) => [track.id, track] as const));
  const tracks = playlist.trackIds.flatMap((id) => {
    const track = byId.get(id);
    return track ? [track] : [];
  });
  return {
    key: `${PLAYLIST_DETAIL_PREFIX}${playlist.id}`,
    title: playlistDisplayName(playlist, favoritesId),
    artist: '',
    coverUrl: playlistBackdropCover(playlist, tracks),
    tracks,
    isNoAlbum: false,
  };
}

export interface AlbumDetailProps {
  /** Schlüssel des Albums (`AlbumGroup.key`); die Titel kommen frisch aus dem Store. */
  albumKey: string;
  /** Gesetzt = Detailansicht dieser Platte der Plattensammlung (Platten-Modus); `albumKey` ist dann nur der Verlaufsschlüssel. */
  recordId?: string;
  /** Gesetzt = Detailansicht dieser Playlist (Playlist-Modus); `albumKey` ist dann nur der Verlaufsschlüssel. */
  playlistId?: string;
  onClose: () => void;
  returnFocusTo?: HTMLElement | null;
}

/**
 * Detailansicht eines Albums als Dialog mit zwei Seiten: Vorderseite (Cover, Angaben, Aktionen) und
 * Rückseite (Titelliste). Verschwindet das Album (Löschen, Umbenennen aller Titel), schließt sie sich.
 *
 * Dieselbe Ansicht dient als Platten-Detailansicht (Platten-Modus, Entscheidung: eine generische Komponente statt einer
 * Schwester, damit Umdrehen, Tastatur, Fokus, Aktionszeile, Titelliste und Regal/Like nur einmal existieren). Sie öffnet sich im
 * Platten-Modus, wenn `recordId` gesetzt ist (Liste und Kacheln der Plattensammlung; Datei-Titel erscheinen auf der Rückseite)
 * oder wenn der Schlüssel zu einer Platte ohne Titel ("Nur Platte") gehört (Kollektion, Künstlerseite, Suche).
 * Ein Album mit Platte und Dateien öffnet in der Kollektion die Album-Ansicht (mit Hinweis "Auf Platte in deiner Sammlung").
 *
 * Ebenso die Playlist-Detailansicht (Playlist-Modus, `playlistId` gesetzt): Cover (Dienst, eigenes oder Mosaik), Angaben und
 * Aktionen auf der Vorderseite, die Titel in Playlist-Reihenfolge mit Umsortieren und Entfernen auf der Rückseite. Gleiche
 * Begründung wie bei der Platte: Umdrehen, Tastatur, Fokus, Verlauf und Aktionszeile gibt es nur einmal.
 */
export function AlbumDetail({ albumKey, recordId, playlistId, onClose, returnFocusTo = null }: AlbumDetailProps) {
  const tracks = useCodaStore((s) => s.tracks);
  const records = useCodaStore((s) => s.records);
  const playlists = useCodaStore((s) => s.playlists);
  const favoritesId = useCodaStore((s) => s.favoritesPlaylistId);
  const resolved = useMemo(() => {
    if (playlistId !== undefined) {
      const found = playlists.find((p) => p.id === playlistId);
      return found ? { group: playlistGroup(found, tracks, favoritesId), record: undefined, playlist: found } : undefined;
    }
    if (recordId !== undefined) {
      return findRecordDetail(tracks, records, recordId);
    }
    // Ein Album aus Titeln oder, ohne Titel, aus einer Platte ("Nur Platte"); Letzteres öffnet im Platten-Modus.
    const group = findAlbumOrRecord(tracks, records, albumKey);
    if (group?.recordOnly && group.recordId) {
      return findRecordDetail(tracks, records, group.recordId);
    }
    return group ? { group, record: undefined } : undefined;
  }, [tracks, records, playlists, favoritesId, albumKey, recordId, playlistId]);

  useEffect(() => {
    if (!resolved) {
      onClose();
    }
  }, [resolved, onClose]);

  return resolved ? (
    <AlbumDialog
      group={resolved.group}
      record={resolved.record}
      {...('playlist' in resolved ? { playlist: resolved.playlist } : {})}
      onClose={onClose}
      returnFocusTo={returnFocusTo}
    />
  ) : null;
}

/**
 * Öffnet ein Album von jeder Stelle aus (`open(key, trigger)`). Der Zustand liegt global im Store; die
 * Ansicht selbst rendert genau einmal `AlbumDetailHost` (in App).
 */
export function useAlbumDetail() {
  const open = useNavStore((s) => s.openAlbum);
  return { open };
}

/** Die eine Albumansicht der App; sie hängt am Store (siehe `useAlbumDetail`, `useNavStore`). */
export function AlbumDetailHost() {
  const request = useNavStore((s) => s.album);
  const close = useNavStore((s) => s.closeAlbum);
  // Zentrale Öffnungsstelle für Alben: ein Quellenfilter ohne Treffer in diesem Album springt auf "Alle".
  // (Platten-Detailansicht: Platten haben keine Quelle, es gibt nichts zu filtern.)
  const requestedKey = request?.key;
  const requestedRecord = request?.recordId;
  const requestedPlaylist = request?.playlistId;
  useEffect(() => {
    if (requestedKey !== undefined && requestedRecord === undefined && requestedPlaylist === undefined) {
      applyFilterForAlbum(requestedKey);
    } else if (requestedPlaylist !== undefined) {
      applyFilterForPlaylist(requestedPlaylist);
    }
  }, [requestedKey, requestedRecord, requestedPlaylist]);
  return request ? (
    <AlbumDetail
      albumKey={request.key}
      {...(request.recordId !== undefined ? { recordId: request.recordId } : {})}
      {...(request.playlistId !== undefined ? { playlistId: request.playlistId } : {})}
      returnFocusTo={request.trigger}
      onClose={close}
    />
  ) : null;
}
