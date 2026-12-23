import { useMemo, useState } from 'react';
import { Dices } from 'lucide-react';
import { usePlaylistDrop } from '../hooks/usePlaylistDrop';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { groupTracksByAlbumCached } from '../utils/albums';
import { homeSelectionAlbums } from '../utils/homeSelection';
import { favoriteAlbums } from '../utils/likes';
import { recordOnlyAlbums } from '../utils/recordAlbums';
import { homePlaylists } from '../utils/playlistFavorites';
import { newSeed, sampleItems } from '../utils/sample';
import { AlbumCard } from './AlbumCard';
import { useAlbumDetail } from './AlbumDetail';
import { DropMessage } from './DropMessage';
import { HorizontalRow, HorizontalRowItem } from './HorizontalRow';
import { PageHeader } from './PageHeader';
import { PlaylistTile } from './PlaylistTile';
import { ShelfRow } from './ShelfRow';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const SHUFFLE_BUTTON = `inline-flex items-center gap-1.5 rounded-full border border-coda-border px-3 py-1 text-sm text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`;

/** Alben in der Vorschlagsreihe "Alben" und Playlists in der Playlist-Reihe. */
export const HOME_SUGGESTED_ALBUM_COUNT = 12;
export const HOME_PLAYLIST_COUNT = 12;

export interface HomeViewProps {
  onOpenPlaylist: (id: string, trigger?: HTMLElement | null) => void;
  onShowPlaylists: () => void;
  /** "Alle Alben anzeigen": öffnet die Kollektion im Alben-Modus. */
  onShowAlbums: () => void;
}

/**
 * Home, von oben nach unten: Im Regal (vom Nutzer kuratiert, `shelfAlbumKeys`), Alben (Vorschläge zum
 * Neu-Mischen, mit "Alle Alben anzeigen"), Playlists und zuletzt Lieblingsalben (nur mit Inhalt). Home hat keinen Quellenfilter;
 * die Vorschläge kommen aus allen Quellen. Playlists haben ihren eigenen Filter in der Playlist-Ansicht; die Reihe
 * zeigt zunächst die ersten Playlists in gespeicherter Reihenfolge, "Neu mischen" wechselt zu einer Auswahl.
 * (Frühere Reihen "Zuletzt hinzugefügt", "Künstler" und "Titel" gibt es hier nicht mehr; Künstler und Titel
 * stehen in ihren eigenen Ansichten.)
 */
export function HomeView({ onOpenPlaylist, onShowPlaylists, onShowAlbums }: HomeViewProps) {
  const t = useT();
  const playlists = useCodaStore((s) => s.playlists);
  const tracks = useCodaStore((s) => s.tracks);
  const shelfKeys = useCodaStore((s) => s.shelfAlbumKeys);
  const favoriteKeys = useCodaStore((s) => s.favoriteAlbumKeys);
  const favoritesPlaylistId = useCodaStore((s) => s.favoritesPlaylistId);
  const drop = usePlaylistDrop();
  const album = useAlbumDetail();
  // Seeds: `null` = noch nicht gemischt (Alben: zufällige Vorschläge, Playlists: gespeicherte Reihenfolge).
  const [albumSeed, setAlbumSeed] = useState(newSeed);
  const [playlistSeed, setPlaylistSeed] = useState<number | null>(null);

  const records = useCodaStore((s) => s.records);
  // Regal und Lieblingsalben tragen auch Platten ohne Titel ("Nur Platte"): ihr Schlüssel löst sich über die Platte auf.
  const shelfAndFavoriteSource = useMemo(
    () => (records.length === 0 ? groupTracksByAlbumCached(tracks) : [...groupTracksByAlbumCached(tracks), ...recordOnlyAlbums(records, tracks)]),
    [tracks, records],
  );
  const shelf = useMemo(
    () => homeSelectionAlbums(shelfAndFavoriteSource, shelfKeys),
    [shelfAndFavoriteSource, shelfKeys],
  );
  const favorites = useMemo(
    () => favoriteAlbums(shelfAndFavoriteSource, favoriteKeys),
    [shelfAndFavoriteSource, favoriteKeys],
  );
  const suggestedAlbums = useMemo(
    () =>
      sampleItems(
        groupTracksByAlbumCached(tracks).filter((group) => !group.isNoAlbum),
        HOME_SUGGESTED_ALBUM_COUNT,
        albumSeed,
      ),
    [tracks, albumSeed],
  );
  // Die Lieblingslieder-Playlist steht immer vorn, auch nach "Neu mischen".
  const shownPlaylists = useMemo(
    () => homePlaylists(playlists, favoritesPlaylistId, HOME_PLAYLIST_COUNT, playlistSeed),
    [playlists, favoritesPlaylistId, playlistSeed],
  );
  const tracksById = useMemo(() => new Map(tracks.map((track) => [track.id, track] as const)), [tracks]);

  return (
    <div className="space-y-12">
      <section aria-labelledby="discover-heading">
        <PageHeader headingId="discover-heading" title={t('discover.heading')} subtitle={t('discover.intro')} />
        <DropMessage message={drop.message} />
      </section>

      <ShelfRow albums={shelf} onOpenAlbum={album.open} />

      {suggestedAlbums.length > 0 ? (
        <HorizontalRow
          title={t('discover.albums.title')}
          subtitle={t('discover.albums.subtitle')}
          listLabel={t('discover.albums.title')}
          showAll={{ label: t('home.showAll.albums'), onClick: onShowAlbums }}
          extraActions={
            <button type="button" onClick={() => setAlbumSeed(newSeed())} className={SHUFFLE_BUTTON}>
              <Dices className="h-4 w-4" aria-hidden="true" />
              {t('discover.shuffle')}
            </button>
          }
        >
          {suggestedAlbums.map((group) => (
            <HorizontalRowItem key={group.key}>
              <AlbumCard group={group} onOpen={(trigger) => album.open(group.key, trigger)} />
            </HorizontalRowItem>
          ))}
        </HorizontalRow>
      ) : null}

      <HorizontalRow
        title={t('discover.playlists.title')}
        subtitle={playlists.length > HOME_PLAYLIST_COUNT ? t('discover.playlists.subtitle') : undefined}
        listLabel={t('home.playlists.list')}
        extraActions={
          playlists.length > 1 ? (
            <button type="button" onClick={() => setPlaylistSeed(newSeed())} className={SHUFFLE_BUTTON}>
              <Dices className="h-4 w-4" aria-hidden="true" />
              {t('discover.shuffle')}
            </button>
          ) : undefined
        }
        showAll={playlists.length > 0 ? { label: t('home.showAll.playlists'), onClick: onShowPlaylists } : undefined}
        empty={playlists.length === 0 ? <p className="text-sm text-coda-textMuted">{t('discover.noPlaylists')}</p> : undefined}
      >
        {shownPlaylists.map((playlist) => (
          <HorizontalRowItem key={playlist.id} {...drop.bind(playlist)}>
            <PlaylistTile
              playlist={playlist}
              tracks={playlist.trackIds.flatMap((id) => {
                const track = tracksById.get(id);
                return track ? [track] : [];
              })}
              isDropTarget={drop.overId === playlist.id}
              onOpen={(trigger) => onOpenPlaylist(playlist.id, trigger)}
            />
          </HorizontalRowItem>
        ))}
      </HorizontalRow>

      {/* Lieblingsalben (Herz am Album): nur, wenn es welche gibt; wie das Regal ungefiltert. */}
      {favorites.length > 0 ? (
        <HorizontalRow
          title={t('discover.favorites.title')}
          subtitle={t('discover.favorites.subtitle')}
          listLabel={t('discover.favorites.title')}
        >
          {favorites.map((group) => (
            <HorizontalRowItem key={group.key}>
              <AlbumCard group={group} onOpen={(trigger) => album.open(group.key, trigger)} />
            </HorizontalRowItem>
          ))}
        </HorizontalRow>
      ) : null}
    </div>
  );
}
