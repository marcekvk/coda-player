import { useMemo } from 'react';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { groupTracksByArtistCached } from '../utils/artists';
import { viewTitle } from '../utils/viewTitle';
import { StickyViewHeader } from './StickyViewHeader';
import type { ViewId } from './Sidebar';

export interface ActiveViewHeaderProps {
  view: ViewId;
  selectedPlaylistId: string | null;
  openFolderId: string | null;
  selectedArtistKey: string | null;
  top?: number;
  className?: string;
}

/** Der klebende Kopf (StickyViewHeader) mit dem Titel der aktiven Ansicht; hält die Store-Abos von der App fern. */
export function ActiveViewHeader({
  view,
  selectedPlaylistId,
  openFolderId,
  selectedArtistKey,
  top,
  className,
}: ActiveViewHeaderProps) {
  const t = useT();
  const playlistName = useCodaStore((s) =>
    selectedPlaylistId ? (s.playlists.find((p) => p.id === selectedPlaylistId)?.name ?? null) : null,
  );
  const folderName = useCodaStore((s) =>
    openFolderId ? (s.folders.find((f) => f.id === openFolderId)?.name ?? null) : null,
  );
  const tracks = useCodaStore((s) => s.tracks);
  const artistName = useMemo(
    () =>
      view === 'artists' && selectedArtistKey
        ? (groupTracksByArtistCached(tracks).find((group) => group.key === selectedArtistKey)?.name ?? null)
        : null,
    [view, selectedArtistKey, tracks],
  );

  const title = viewTitle({
    view,
    playlistName,
    folderName,
    artistName,
    labels: {
      discover: t('nav.discover'),
      library: t('nav.library'),
      artists: t('nav.artists'),
      playlists: t('nav.playlists'),
      records: t('nav.records'),
      wishlist: t('nav.wishlist'),
      queue: t('nav.queue'),
    },
  });

  return <StickyViewHeader title={title} top={top} className={className} />;
}
