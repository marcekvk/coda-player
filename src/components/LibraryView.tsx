import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { AlbumsView, LibraryModeToggle } from './AlbumsView';
import type { LibraryMode } from './AlbumsView';
import { TrackTable } from './TrackTable';

/** Die Kollektion: Alben (Standard) oder Titel (Umschalter); Suche und Quellenfilter wirken auf den gewählten Typ. */
export function LibraryView({
  mode,
  onModeChange,
}: {
  mode: LibraryMode;
  onModeChange: (mode: LibraryMode) => void;
}) {
  const t = useT();
  const tracks = useCodaStore((s) => s.tracks);
  if (mode === 'albums') {
    return <AlbumsView tracks={tracks} mode={mode} onModeChange={onModeChange} />;
  }
  return (
    <TrackTable
      tracks={tracks}
      title={t('library.title')}
      subtitle={t('library.subtitle')}
      emptyText={t('library.empty')}
      headerActions={<LibraryModeToggle mode={mode} onChange={onModeChange} />}
    />
  );
}
