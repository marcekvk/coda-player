import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { ListMusic, Search, X } from 'lucide-react';
import { SEARCH_DEBOUNCE_MS, useDebouncedValue } from '../hooks/useDebouncedValue';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';
import type { AlbumGroup } from '../utils/albums';
import type { ArtistGroup } from '../utils/artists';
import { EMPTY_GLOBAL_RESULTS, hasGlobalResults, searchEverything } from '../utils/globalSearch';
import { useArtistImageLookup } from '../enrich/useArtistImages';
import { ArtistAvatar } from './ArtistAvatar';
import { CoverImage } from './CoverImage';
import { LikeButton } from './LikeButton';
import { playsInCoda } from '../tidal/playable';
import { PlayGlyph } from './TidalPlayback';
import { TrackMenu } from './TrackMenu';
import type { CodaPlaylist } from '../types/music';

/**
 * Vorfilter der globalen Suche je Ansicht:
 *  - `global` (Home, Profil): Titel, Alben, Künstler, Playlists im Ergebnis-Popup,
 *  - `playlists`, `all`, `tracks`, `albums`, `artists`, `queue` (Warteschlange und Verlauf), `records`: filtert die Liste der Ansicht über
 *    `searchQuery` im Store (Quelle der Wahrheit für TrackTable, AlbumsView, PlaylistsView, …).
 */
export type SearchScope = 'global' | 'playlists' | 'all' | 'tracks' | 'albums' | 'artists' | 'queue' | 'records';

type Option =
  | { id: string; kind: 'track'; track: CodaTrack }
  | { id: string; kind: 'album'; album: AlbumGroup }
  | { id: string; kind: 'artist'; artist: ArtistGroup }
  | { id: string; kind: 'playlist'; playlist: CodaPlaylist };

export interface GlobalSearchProps {
  scope: SearchScope;
  /**
   * Ändert sich der Wert (andere Ansicht, anderer Unterbereich), wird die Suche geleert. Der Wechsel des
   * `scope` allein (Kollektion: Alle/Titel/Alben) behält den Text.
   */
  resetKey: string;
  onOpenAlbum: (albumKey: string) => void;
  onOpenArtist: (artistKey: string) => void;
  onOpenPlaylist: (playlistId: string) => void;
}

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
/** Erstes Ergebnis der Ansicht, das die Tastatur anspringen kann (Zeilen-, Karten- und Listenknöpfe). */
const FIRST_RESULT_SELECTOR = 'main tbody button, main ul li button';

function useOptions(scope: SearchScope, query: string) {
  const tracks = useCodaStore((s) => s.tracks);
  const playlists = useCodaStore((s) => s.playlists);
  const records = useCodaStore((s) => s.records);
  return useMemo(() => {
    const results = scope === 'global' ? searchEverything(query, { tracks, playlists, records }) : EMPTY_GLOBAL_RESULTS;
    const options: Option[] = [
      ...results.tracks.map((track): Option => ({ id: `track-${track.id}`, kind: 'track', track })),
      ...results.albums.map((album): Option => ({ id: `album-${album.key}`, kind: 'album', album })),
      ...results.artists.map((artist): Option => ({ id: `artist-${artist.key}`, kind: 'artist', artist })),
      ...results.playlists.map((playlist): Option => ({ id: `playlist-${playlist.id}`, kind: 'playlist', playlist })),
    ];
    return { results, options };
  }, [scope, query, tracks, playlists, records]);
}

/** Die Suchleiste der Kopfzeile: ein Feld für alle Ansichten, Verhalten je nach `scope`. */
export function GlobalSearch({ scope, resetKey, onOpenAlbum, onOpenArtist, onOpenPlaylist }: GlobalSearchProps) {
  const t = useT();
  const setSearchQuery = useCodaStore((s) => s.setSearchQuery);
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const debounced = useDebouncedValue(draft, SEARCH_DEBOUNCE_MS);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const artistImage = useArtistImageLookup();
  const baseId = useId();
  const listboxId = `${baseId}-results`;

  const { results, options } = useOptions(scope, debounced);
  const isGlobal = scope === 'global';
  const popupOpen = isGlobal && open && debounced.trim() !== '';

  // Andere Ansicht: Suche leeren (Feld und Store).
  useEffect(() => {
    setDraft('');
    setOpen(false);
    setActiveIndex(-1);
    setSearchQuery('');
  }, [resetKey, setSearchQuery]);

  // Filter-Ansichten lesen `searchQuery`; auf Home/Profil bleibt der Store leer (nur das Popup sucht).
  useEffect(() => {
    setSearchQuery(isGlobal ? '' : debounced);
  }, [debounced, isGlobal, setSearchQuery]);

  // Neues Ergebnis: Auswahl zurücksetzen.
  useEffect(() => {
    setActiveIndex(-1);
  }, [debounced, scope]);

  // Klick außerhalb schließt das Popup.
  useEffect(() => {
    if (!popupOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      // Das Titelmenü eines Ergebnisses liegt per Portal außerhalb des Containers, gehört aber dazu.
      const target = event.target as Element;
      if (!containerRef.current?.contains(target) && target.closest?.('[data-popup-menu]') === null) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [popupOpen]);

  const clear = () => {
    setDraft('');
    setOpen(false);
    setActiveIndex(-1);
  };

  const activate = (option: Option) => {
    switch (option.kind) {
      case 'track':
        // Die gefundenen Titel sind der Kontext für "Weiter" und "Zurück".
        useCodaStore.getState().play(
          option.track,
          results.tracks.map((track) => track.id),
        );
        break;
      case 'album':
        onOpenAlbum(option.album.key);
        break;
      case 'artist':
        onOpenArtist(option.artist.key);
        break;
      case 'playlist':
        onOpenPlaylist(option.playlist.id);
        break;
    }
    clear();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (draft !== '') {
        event.preventDefault();
        clear();
      } else {
        inputRef.current?.blur();
      }
      return;
    }
    if (isGlobal) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (options.length === 0) {
          return;
        }
        event.preventDefault();
        setOpen(true);
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActiveIndex((index) => (index === -1 ? (step === 1 ? 0 : options.length - 1) : (index + step + options.length) % options.length));
      } else if (event.key === 'Enter' && popupOpen && options.length > 0) {
        event.preventDefault();
        activate(options[activeIndex === -1 ? 0 : activeIndex]);
      }
      return;
    }
    // Filter-Ansichten: Pfeil nach unten bzw. Enter springen zum ersten Ergebnis der Liste.
    if (event.key === 'ArrowDown' || event.key === 'Enter') {
      const first = document.querySelector<HTMLElement>(FIRST_RESULT_SELECTOR);
      if (first) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const renderOption = (option: Option, index: number): ReactNode => {
    const selected = index === activeIndex;
    let thumb: ReactNode;
    let title: string;
    let subtitle = '';
    let action: string;
    switch (option.kind) {
      case 'track':
        thumb = <CoverImage src={option.track.coverUrl} alt="" className="h-9 w-9" seed={option.track.id} />;
        title = option.track.title;
        subtitle = option.track.artist;
        action = t(playsInCoda(option.track) ? 'search.action.play' : 'tidal.openInApp');
        break;
      case 'album':
        thumb = <CoverImage src={option.album.coverUrl} alt="" className="h-9 w-9" seed={option.album.key} />;
        title = option.album.title;
        subtitle = option.album.artist;
        action = t('search.action.openAlbum');
        break;
      case 'artist':
        thumb = <ArtistAvatar
            name={option.artist.isUnknown ? '' : option.artist.name}
            imageUrl={option.artist.isUnknown ? undefined : (artistImage(option.artist.name) ?? undefined)}
            className="h-9 w-9 text-xs"
          />;
        title = option.artist.name;
        action = t('search.action.openArtist');
        break;
      case 'playlist':
        thumb = (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-coda-raised text-coda-textMuted">
            <ListMusic className="h-4 w-4" aria-hidden="true" />
          </span>
        );
        title = option.playlist.name;
        subtitle = option.playlist.description ?? '';
        action = t('search.action.openPlaylist');
        break;
    }
    return (
      <div
        key={option.id}
        id={`${baseId}-${option.id}`}
        role="option"
        aria-selected={selected}
        // Der Fokus bleibt im Eingabefeld; geklickt wird per Maus.
        onMouseDown={(event) => event.preventDefault()}
        onMouseEnter={() => setActiveIndex(index)}
        onClick={() => activate(option)}
        className={`flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 ${
          selected ? 'bg-coda-raised' : 'hover:bg-coda-raised'
        }`}
      >
        {thumb}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-coda-text">{title}</span>
          {subtitle ? <span className="block truncate text-xs text-coda-textMuted">{subtitle}</span> : null}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs text-coda-textMuted">
          {option.kind === 'track' ? <PlayGlyph track={option.track} className="h-3 w-3" /> : null}
          {action}
        </span>
        {option.kind === 'track' ? <LikeButton track={option.track} /> : null}
        {option.kind === 'track' ? (
          <TrackMenu
            track={option.track}
            navigation={{
              openAlbum: (key) => {
                onOpenAlbum(key);
                clear();
              },
              openArtist: (key) => {
                onOpenArtist(key);
                clear();
              },
            }}
          />
        ) : null}
      </div>
    );
  };

  const groups: { key: string; labelKey: 'search.group.tracks' | 'search.group.albums' | 'search.group.artists' | 'search.group.playlists'; kind: Option['kind'] }[] = [
    { key: 'tracks', labelKey: 'search.group.tracks', kind: 'track' },
    { key: 'albums', labelKey: 'search.group.albums', kind: 'album' },
    { key: 'artists', labelKey: 'search.group.artists', kind: 'artist' },
    { key: 'playlists', labelKey: 'search.group.playlists', kind: 'playlist' },
  ];

  const label = t(`search.${scope}.label`);
  const hasResults = hasGlobalResults(results);

  return (
    <div ref={containerRef} className="relative w-full" data-search-scope={scope}>
      <Search
        className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-coda-textMuted"
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        id="global-search"
        type="search"
        role={isGlobal ? 'combobox' : undefined}
        aria-label={label}
        aria-expanded={isGlobal ? popupOpen : undefined}
        aria-controls={isGlobal ? listboxId : undefined}
        aria-autocomplete={isGlobal ? 'list' : undefined}
        aria-activedescendant={popupOpen && activeIndex >= 0 ? `${baseId}-${options[activeIndex]?.id}` : undefined}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder={t(`search.${scope}.placeholder`)}
        autoComplete="off"
        spellCheck={false}
        className="w-full rounded-full border border-coda-border bg-coda-surface py-2 pl-10 pr-10 text-sm text-coda-text placeholder:text-coda-textMuted focus:border-coda-accentText focus:outline-none focus-visible:ring-1 focus-visible:ring-coda-accentText [&::-webkit-search-cancel-button]:appearance-none"
      />
      {draft !== '' ? (
        <button
          type="button"
          aria-label={t('search.clear')}
          onClick={() => {
            clear();
            inputRef.current?.focus();
          }}
          className={`absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-coda-textMuted hover:text-coda-text ${FOCUS_RING}`}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}

      {isGlobal ? (
        <>
          <span role="status" className="sr-only">
            {popupOpen && hasResults ? t('search.count', { count: options.length }) : ''}
          </span>
          <div
            id={listboxId}
            role="listbox"
            aria-label={t('search.results')}
            hidden={!popupOpen}
            className="absolute left-0 right-0 top-full z-40 mt-2 max-h-[70vh] overflow-y-auto rounded-xl border border-coda-border bg-coda-surface p-2 shadow-pop"
          >
            {popupOpen && !hasResults ? (
              <p className="px-3 py-4 text-center text-sm text-coda-textMuted">
                {t('search.none', { query: debounced.trim() })}
              </p>
            ) : null}
            {popupOpen
              ? groups.map(({ key, labelKey, kind }) => {
                  const entries = options.flatMap((option, index) => (option.kind === kind ? [{ option, index }] : []));
                  if (entries.length === 0) {
                    return null;
                  }
                  return (
                    <div key={key} role="group" aria-labelledby={`${baseId}-group-${key}`} className="py-1">
                      <div
                        id={`${baseId}-group-${key}`}
                        className="px-2 pb-1 pt-1.5 text-xs font-medium uppercase tracking-wider text-coda-textMuted"
                      >
                        {t(labelKey)}
                      </div>
                      {entries.map(({ option, index }) => renderOption(option, index))}
                    </div>
                  );
                })
              : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
