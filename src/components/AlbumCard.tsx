import { useMemo } from 'react';
import type { MouseEvent } from 'react';
import { Disc, ExternalLink, FolderSearch, Home as HomeIcon, MoreHorizontal } from 'lucide-react';
import { useVinylRecord } from '../hooks/useVinylRecord';
import { albumWish, useWishMenuItem } from '../hooks/useWish';
import { useT } from '../i18n/react';
import { canRevealInFinder, revealInFinder } from '../localSources/revealInFinder';
import type { TFunction } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { useNavStore } from '../store/useNavStore';
import { openInTidalWithNotice, tidalAlbumTarget } from '../tidal/openInTidal';
import type { AlbumGroup } from '../utils/albums';
import { CoverImage } from './CoverImage';
import { PopupMenu } from './PopupMenu';
import type { PopupMenuItem } from './PopupMenu';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

export const formatAlbumMeta = (group: AlbumGroup, t: TFunction, label?: string): string => {
  // Platte ohne Titel: keine Titelzahl, dafür Jahr und Label der Platte.
  const parts = group.recordOnly ? [] : [t('count.tracks', { count: group.tracks.length })];
  if (group.year) {
    parts.push(String(group.year));
  }
  if (group.recordOnly && label) {
    parts.push(label);
  }
  return parts.join(' · ');
};

export interface AlbumCardProps {
  group: AlbumGroup;
  /** Bekommt das Element der Karte, damit die Detailansicht beim Schließen den Fokus dorthin zurückgibt. */
  onOpen: (trigger: HTMLElement) => void;
  className?: string;
  /** Weitere Menüpunkte hinter "Ins Regal legen / Aus dem Regal nehmen" (z. B. Verschieben im Regal). */
  extraMenuItems?: readonly PopupMenuItem[];
}

/**
 * Menü einer Albumkarte: legt das Album ins Regal auf Home ("Im Regal", `shelfAlbumKeys`) bzw. nimmt es heraus, zeigt (nur App,
 * nur mit Dateien) im Finder und springt mit "Zum Eintrag" zur Platte in der Plattensammlung (Album mit Vinyl-Platte bzw.
 * "Nur Platte"). Der Auslöser erscheint beim Darüberfahren und bei Fokus, auf Touch-Geräten (ohne Hover) immer.
 */
function AlbumMenu({ group, extraItems }: { group: AlbumGroup; extraItems: readonly PopupMenuItem[] }) {
  const t = useT();
  const onShelf = useCodaStore((s) => s.shelfAlbumKeys.includes(group.key));
  const addToShelf = useCodaStore((s) => s.addToShelf);
  const removeFromShelf = useCodaStore((s) => s.removeFromShelf);
  const openRecord = useNavStore((s) => s.openRecord);
  // Der erste lokale Titel mit Pfad zeigt im Finder den Ordner des Albums (nur macOS-App).
  const revealTrack = group.tracks.find((track) => canRevealInFinder(track));
  const tidalTarget = group.isNoAlbum ? null : tidalAlbumTarget(group.tracks);
  // "Zum Eintrag": die Platte zum Album (Vinyl, Single, EP) bzw. die Platte, aus der das Album allein besteht ("Nur Platte").
  const vinylRecord = useVinylRecord(group);
  const recordId = group.recordOnly ? group.recordId : vinylRecord?.id;
  const wish = useMemo(() => albumWish(group), [group]);
  const wishItems = useWishMenuItem(wish);
  // "Ohne Album" ist keine Karte des Regals.
  if (group.isNoAlbum && extraItems.length === 0 && !revealTrack && !recordId) {
    return null;
  }
  const items: PopupMenuItem[] = [
    ...(group.isNoAlbum
      ? []
      : [
          {
            id: 'shelf',
            label: onShelf ? t('albumMenu.removeShelf') : t('albumMenu.addShelf'),
            icon: <HomeIcon className="h-4 w-4" aria-hidden="true" />,
            onSelect: () => (onShelf ? removeFromShelf(group.key) : addToShelf(group.key)),
          },
        ]),
    ...wishItems,
    ...(revealTrack
      ? [
          {
            id: 'reveal',
            label: t('albums.reveal'),
            icon: <FolderSearch className="h-4 w-4" aria-hidden="true" />,
            onSelect: () => void revealInFinder(revealTrack.localPath ?? ''),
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
    ...(recordId
      ? [
          {
            id: 'open-record',
            label: t('records.notice.open'),
            icon: <Disc className="h-4 w-4" aria-hidden="true" />,
            onSelect: () => openRecord(recordId),
          },
        ]
      : []),
    ...extraItems,
  ];
  return (
    <PopupMenu
      buttonLabel={t('albumMenu.open', { title: group.title })}
      tooltip={t('trackMenu.tooltip')}
      menuLabel={t('albumMenu.menu', { title: group.title })}
      items={items}
      className="absolute right-4 top-4 inline-flex"
      buttonClassName="rounded-full bg-coda-base/80 p-1.5 text-coda-text opacity-0 shadow-card backdrop-blur transition-opacity hover:bg-coda-raised focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-100"
      buttonContent={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
    />
  );
}

const NO_ITEMS: readonly PopupMenuItem[] = [];

/** Albumkarte: großes quadratisches Cover (Platzhalter-Verlauf ohne Bild), Titel, Künstler, Anzahl und Jahr; mit Menü. */
export function AlbumCard({ group, onOpen, className = '', extraMenuItems = NO_ITEMS }: AlbumCardProps) {
  const t = useT();
  // Auf Vinyl in der Plattensammlung: kleines Badge unten links auf dem Cover (oben sitzen Menü und Regal-Kreuz).
  const vinylRecord = useVinylRecord(group);
  const onVinyl = !group.recordOnly && vinylRecord !== undefined;
  const ownRecord = useCodaStore((s) => (group.recordId ? s.records.find((entry) => entry.id === group.recordId) : undefined));
  const badgeAria = group.recordOnly ? t('records.badge.recordOnlyAria') : onVinyl ? t('records.badge.vinylAria') : '';
  const openLabel = group.artist
    ? t('albums.openBy', { title: group.title, artist: group.artist })
    : t('albums.open', { title: group.title });
  return (
    <div className={`group relative ${className}`}>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={(event: MouseEvent<HTMLButtonElement>) => onOpen(event.currentTarget)}
        aria-label={badgeAria ? `${openLabel}, ${badgeAria}` : openLabel}
        className={`flex w-full flex-col gap-3 rounded-card p-2.5 text-left transition-colors duration-coda ease-coda hover:bg-coda-surface ${FOCUS_RING}`}
      >
        <span className="relative block">
          <CoverImage
            src={group.coverUrl}
            alt=""
            className="aspect-square w-full rounded-lg shadow-card transition-[filter] duration-coda ease-coda group-hover:brightness-110"
            seed={group.key}
          />
          {onVinyl ? (
            <span
              data-testid="vinyl-badge"
              aria-hidden="true"
              className="absolute bottom-2 left-2 rounded-full bg-coda-base/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-coda-text shadow-card backdrop-blur"
            >
              {t('records.badge.vinyl')}
            </span>
          ) : null}
          {group.recordOnly ? (
            <span
              data-testid="record-only-badge"
              aria-hidden="true"
              className="absolute bottom-2 left-2 rounded-full bg-coda-base/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-coda-text shadow-card backdrop-blur"
            >
              {t('records.badge.recordOnly')}
            </span>
          ) : null}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-coda-text">{group.title}</span>
          {/* Die Künstlerzeile behält ihre Höhe auch ohne Künstler: alle Karten sind gleich hoch (Windowing). */}
          <span className="mt-0.5 block h-4 truncate text-xs text-coda-textMuted">{group.artist}</span>
          <span className="mt-0.5 block truncate text-xs text-coda-textMuted/70">{formatAlbumMeta(group, t, ownRecord?.label)}</span>
        </span>
      </button>
      <AlbumMenu group={group} extraItems={extraMenuItems} />
    </div>
  );
}
