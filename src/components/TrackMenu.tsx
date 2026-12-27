import { useMemo, useRef, useState } from 'react';
import { Disc3, ExternalLink, FolderSearch, ListEnd, ListPlus, Pencil, Share, User } from 'lucide-react';
import { useWishMenuItem } from '../hooks/useWish';
import { useT } from '../i18n/react';
import { canRevealInFinder, revealInFinder } from '../localSources/revealInFinder';
import { useCodaStore } from '../store/useCodaStore';
import type { CodaTrack } from '../types/music';
import { openInTidalWithNotice, tidalTrackTarget } from '../tidal/openInTidal';
import { playsInCoda } from '../tidal/playable';
import { shareTrackText } from '../utils/shareText';
import { trackWish } from '../utils/wishlist';
import { trackNavigationTargets } from '../utils/trackTargets';
import { useAppNavigation } from './AppNavigation';
import { EditMetadataDialog } from './EditMetadataDialog';
import type { AppNavigation } from './AppNavigation';
import { AddToPlaylistDialog } from './PlaylistPickerList';
import { PopupMenu } from './PopupMenu';
import { shareWithNotice } from './ShareButton';
import type { PopupMenuItem } from './PopupMenu';

export interface TrackMenuProps {
  track: CodaTrack;
  /** In der Albumansicht selbst ist "Zum Album" überflüssig. */
  hideAlbum?: boolean;
  /** Läuft vor dem Sprung, z. B. um die Albumansicht zu schließen, die den Titel zeigt. */
  beforeNavigate?: () => void;
  /** Eigene Sprünge statt der App-Navigation (z. B. in der Suche, die danach das Ergebnisfenster schließt). */
  navigation?: AppNavigation;
  /**
   * Nimmt "Zur Warteschlange" ins Menü auf, sichtbar nur auf schmalen Bildschirmen (unter `sm`), wo der
   * Warteschlangen-Knopf der Zeile entfällt, damit die Aktionsspalte nicht überläuft.
   */
  queueFallback?: boolean;
  /** Nimmt "Zur Warteschlange" immer ins Menü auf (Album-Rückseite: dort gibt es keinen eigenen Knopf). */
  queueInMenu?: boolean;
  /** Nimmt "Metadaten bearbeiten" ins Menü auf (Album-Rückseite: dort gibt es keinen eigenen Knopf). */
  editMetadata?: boolean;
  className?: string;
}

/**
 * Menü "Weitere Aktionen" eines Titels: "Zum Album", "Zum Künstler", "Im Finder zeigen" (nur macOS-App, nur mit
 * lokaler Datei) und "Teilen" (reiner Text, siehe `shareTrackText`); optional "Zur Warteschlange" und "Metadaten bearbeiten". Sprungziele ohne Ziel (Titel ohne
 * Album bzw. Künstler, siehe `trackNavigationTargets`) und ohne Navigation entfallen.
 * Warteschlange, Playlist und Metadaten bleiben in Tabellenzeilen eigene Knöpfe.
 */
export function TrackMenu({
  track,
  hideAlbum = false,
  beforeNavigate,
  navigation,
  queueFallback = false,
  queueInMenu = false,
  editMetadata = false,
  className,
}: TrackMenuProps) {
  const t = useT();
  const addToQueue = useCodaStore((s) => s.addToQueue);
  const contextNavigation = useAppNavigation();
  const nav = navigation ?? contextNavigation;
  const [editing, setEditing] = useState(false);
  const [addingToPlaylist, setAddingToPlaylist] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const wishItems = useWishMenuItem(useMemo(() => trackWish(track), [track]));
  const items: PopupMenuItem[] = [];
  if (nav) {
    const targets = trackNavigationTargets(track, { hideAlbum });
    if (targets.albumKey !== null) {
      const key = targets.albumKey;
      items.push({
        id: 'album',
        label: t('trackMenu.toAlbum'),
        icon: <Disc3 className="h-4 w-4" aria-hidden="true" />,
        onSelect: (trigger) => {
          beforeNavigate?.();
          nav.openAlbum(key, trigger);
        },
      });
    }
    if (targets.artistKey !== null) {
      const key = targets.artistKey;
      items.push({
        id: 'artist',
        label: t('trackMenu.toArtist'),
        icon: <User className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => {
          beforeNavigate?.();
          nav.openArtist(key);
        },
      });
    }
  }
  if ((queueInMenu || queueFallback) && playsInCoda(track)) {
    items.push({
      id: 'queue',
      label: t('row.queue'),
      icon: <ListEnd className="h-4 w-4" aria-hidden="true" />,
      // Als einziger Eintrag der Zeile nur dort, wo der Knopf der Zeile fehlt (unter `sm`).
      className: queueInMenu ? undefined : 'sm:hidden',
      onSelect: () => addToQueue(track.id),
    });
  }
  if (editMetadata) {
    items.push({
      id: 'edit',
      label: t('row.editMeta'),
      icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
      onSelect: (trigger) => {
        triggerRef.current = trigger;
        setEditing(true);
      },
    });
  }
  // Nur in der macOS-App und nur mit lokaler Datei (`localPath`). Für Platten der Plattensammlung folgt der Eintrag in B2.
  if (canRevealInFinder(track)) {
    items.push({
      id: 'reveal',
      label: t('row.reveal'),
      icon: <FolderSearch className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => void revealInFinder(track.localPath ?? ''),
    });
  }
  const tidalTarget = tidalTrackTarget(track);
  if (tidalTarget) {
    items.push({
      id: 'tidal',
      label: t('tidal.openInApp'),
      icon: <ExternalLink className="h-4 w-4" aria-hidden="true" />,
      onSelect: () => openInTidalWithNotice(tidalTarget),
    });
  }
  items.push({
    id: 'playlist',
    label: t('addMenu.add'),
    icon: <ListPlus className="h-4 w-4" aria-hidden="true" />,
    onSelect: () => setAddingToPlaylist(true),
  });
  items.push(...wishItems);
  items.push({
    id: 'share',
    label: t('share.label'),
    icon: <Share className="h-4 w-4" aria-hidden="true" />,
    onSelect: (trigger) => void shareWithNotice(shareTrackText(track), trigger),
  });
  return (
    <>
      <PopupMenu
        buttonLabel={t('trackMenu.open', { title: track.title })}
        tooltip={t('trackMenu.tooltip')}
        menuLabel={t('trackMenu.menu', { title: track.title })}
        items={items}
        className={className}
      />
      {addingToPlaylist ? <AddToPlaylistDialog trackIds={[track.id]} onClose={() => setAddingToPlaylist(false)} /> : null}
      {editing ? (
        <EditMetadataDialog
          track={track}
          onClose={() => {
            setEditing(false);
            triggerRef.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}
