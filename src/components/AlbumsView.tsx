import { useMemo, useRef, useState } from 'react';
import { VIRTUALIZE_MIN_ALBUMS, gridSpacerHeight, useWindowedGrid } from '../hooks/useWindowedGrid';
import { useSourceFilter } from '../hooks/useSourceFilter';
import { useT } from '../i18n/react';
import { filterTracks, useCodaStore } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';
import { groupTracksByAlbumCached } from '../utils/albums';
import { collectionAlbums } from '../utils/recordAlbums';
import { AlbumCard } from './AlbumCard';
import { favoriteAlbumSet } from '../utils/likes';
import { useAlbumDetail } from './AlbumDetail';
import { SegmentedToggle } from './PageHeader';
import { TrackToolbar } from './TrackTable';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

/** Die Kollektion zeigt Alben (Standard) oder Titel. */
export type LibraryMode = 'albums' | 'tracks';

const MODES = [
  { id: 'albums', labelKey: 'albums.modeAlbums' },
  { id: 'tracks', labelKey: 'albums.modeTracks' },
] as const satisfies readonly { id: LibraryMode; labelKey: string }[];

/** Umschaltung "Alben | Titel" der Kollektion (gleiches Design wie Kacheln | Liste); die globale Suche wirkt auf den gewählten Typ. */
export function LibraryModeToggle({
  mode,
  onChange,
}: {
  mode: LibraryMode;
  onChange: (mode: LibraryMode) => void;
}) {
  const t = useT();
  return (
    <SegmentedToggle
      label={t('albums.modeGroup')}
      value={mode}
      options={MODES.map(({ id, labelKey }) => ({ id, label: t(labelKey) }))}
      onChange={onChange}
    />
  );
}

export interface AlbumsViewProps {
  tracks: CodaTrack[];
  mode: LibraryMode;
  onModeChange: (mode: LibraryMode) => void;
}

/** Alben der Kollektion (aus Titeln und aus Platten ohne Titel) als Raster großer Cover; ein Klick öffnet die Album-Detailansicht mit Vorder- und Rückseite. */
export function AlbumsView({ tracks, mode, onModeChange }: AlbumsViewProps) {
  const t = useT();
  const searchQuery = useCodaStore((s) => s.searchQuery);
  const { effective: sourceFilter } = useSourceFilter();
  const album = useAlbumDetail();
  const favoriteKeys = useCodaStore((s) => s.favoriteAlbumKeys);
  const records = useCodaStore((s) => s.records);
  // Filter-Chip "Lieblingsalben": nur Alben, die mit dem Herz gemerkt sind. Er steht nur zur Wahl, solange es welche gibt.
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const favoritesFilterActive = onlyFavorites && favoriteKeys.length > 0;

  const groups = useMemo(() => {
    // Alben aus Titeln plus Platten ohne Titel ("Nur Platte"); Platten haben keine Quelle: nur bei "Alle".
    const all = collectionAlbums({
      groups: groupTracksByAlbumCached(filterTracks(tracks, searchQuery, sourceFilter)),
      records,
      allTracks: tracks,
      searchQuery,
      allSources: sourceFilter === 'all',
    });
    if (!favoritesFilterActive) {
      return all;
    }
    const favorites = favoriteAlbumSet(favoriteKeys);
    return all.filter((group) => favorites.has(group.key));
  }, [tracks, records, searchQuery, sourceFilter, favoritesFilterActive, favoriteKeys]);
  // Ab vielen Alben nur den sichtbaren Ausschnitt des Rasters rendern (sonst hängen Hunderte Karten im DOM).
  const virtualized = groups.length >= VIRTUALIZE_MIN_ALBUMS;
  const gridRef = useRef<HTMLUListElement>(null);
  const { start, end, columns, rowPitch } = useWindowedGrid({
    count: groups.length,
    enabled: virtualized,
    anchorRef: gridRef,
    itemSelector: 'li[data-album-card]',
  });
  const spacerStyle = (rows: number) => ({ gridColumn: '1 / -1', height: gridSpacerHeight(rows, rowPitch) });

  return (
    <section aria-label={t('albums.section')}>
      <TrackToolbar
        title={t('library.title')}
        subtitle={t('library.subtitle')}
        actions={<LibraryModeToggle mode={mode} onChange={onModeChange} />}
        extraFilters={
          favoriteKeys.length > 0 ? (
            <button
              type="button"
              aria-pressed={favoritesFilterActive}
              onClick={() => setOnlyFavorites((value) => !value)}
              className={`rounded-full border px-3.5 py-1 text-sm transition-colors duration-150 ${FOCUS_RING} ${
                favoritesFilterActive
                  ? 'border-coda-accentText bg-coda-accent font-medium text-coda-onAccent'
                  : 'border-coda-border text-coda-textMuted hover:text-coda-text'
              }`}
            >
              {t('albums.favoritesFilter')}
            </button>
          ) : undefined
        }
      />
      {groups.length === 0 ? (
        <p className="mt-10 text-center text-sm text-coda-textMuted">
          {tracks.length === 0 && records.length === 0 ? t('albums.emptyLibrary') : t('albums.none')}
        </p>
      ) : (
        <ul
          ref={gridRef}
          className="mt-6 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
          style={virtualized ? { overflowAnchor: 'none' } : undefined}
        >
          {virtualized && start > 0 ? (
            <li aria-hidden="true" style={spacerStyle(start / columns)} />
          ) : null}
          {groups.slice(start, end).map((group, offset) => (
            <li
              key={group.key}
              data-album-card=""
              aria-setsize={virtualized ? groups.length : undefined}
              aria-posinset={virtualized ? start + offset + 1 : undefined}
            >
              <AlbumCard group={group} onOpen={(trigger) => album.open(group.key, trigger)} />
            </li>
          ))}
          {virtualized && end < groups.length ? (
            <li aria-hidden="true" style={spacerStyle(Math.ceil((groups.length - end) / columns))} />
          ) : null}
        </ul>
      )}
    </section>
  );
}
