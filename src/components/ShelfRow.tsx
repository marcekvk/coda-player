import { useEffect, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import { ArrowLeft, ArrowRight, Plus, X } from 'lucide-react';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import type { AlbumGroup } from '../utils/albums';
import { dropTargetIndex } from '../utils/homeSelection';
import type { DropPosition } from '../utils/homeSelection';
import { AlbumCard } from './AlbumCard';
import { HorizontalRow, HorizontalRowItem } from './HorizontalRow';
import type { PopupMenuItem } from './PopupMenu';
import { ShelfPicker } from './ShelfPicker';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

/** Eigener MIME-Typ für das Umsortieren des Regals; die Nutzlast ist der Albumschlüssel. */
const SHELF_ALBUM_MIME = 'application/x-coda-shelf-album';

// Einfügemarke als Schatten am Rand der Zielkarte.
const MARK_BEFORE = '[box-shadow:inset_3px_0_0_0_theme(colors.coda.accent)]';
const MARK_AFTER = '[box-shadow:inset_-3px_0_0_0_theme(colors.coda.accent)]';

export interface ShelfRowProps {
  /** Die vorhandenen Alben des Regals in Anzeigereihenfolge. */
  albums: AlbumGroup[];
  onOpenAlbum: (albumKey: string, trigger: HTMLElement) => void;
}

/**
 * "Im Regal" (Store-Feld `shelfAlbumKeys`): vom Nutzer kuratierte Alben auf Home. Hinzufügen per Kachel
 * "Album ablegen" (Auswahldialog) oder im Menü bzw. der Ansicht eines Albums, Entfernen per Kreuz auf der Karte
 * oder im Menü. Die Reihenfolge ändert sich per Drag & Drop, per Menü ("Nach links/rechts verschieben") oder
 * mit Alt + Pfeil links/rechts auf einer Karte. Ohne Alben erklärt ein Hinweis, wie man welche ablegt.
 */
export function ShelfRow({ albums, onOpenAlbum }: ShelfRowProps) {
  const t = useT();
  const shelfKeys = useCodaStore((s) => s.shelfAlbumKeys);
  const moveShelfAlbum = useCodaStore((s) => s.moveShelfAlbum);
  const removeFromShelf = useCodaStore((s) => s.removeFromShelf);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [marker, setMarker] = useState<{ key: string; position: DropPosition } | null>(null);
  const items = useRef(new Map<string, HTMLLIElement>());
  const pendingFocus = useRef<string | null>(null);

  // Nach dem Verschieben bekommt die Karte den Fokus zurück (das Verschieben setzt das Element im DOM um).
  useEffect(() => {
    const key = pendingFocus.current;
    if (key !== null) {
      pendingFocus.current = null;
      items.current.get(key)?.querySelector<HTMLElement>('button')?.focus();
    }
  }, [albums]);

  const moveTo = (album: AlbumGroup, storedIndex: number) => {
    pendingFocus.current = album.key;
    moveShelfAlbum(album.key, storedIndex);
    const order = useCodaStore.getState().shelfAlbumKeys.filter((id) => albums.some((entry) => entry.key === id));
    setMessage(
      t('albumMenu.moved', { title: album.title, position: order.indexOf(album.key) + 1, count: albums.length }),
    );
  };

  /** Verschiebt um eine Karte; Nachbar in der Anzeige, auch wenn dazwischen Schlüssel fehlender Alben liegen. */
  const step = (index: number, delta: -1 | 1) => {
    const neighbour = albums[index + delta];
    if (neighbour) {
      moveTo(albums[index], shelfKeys.indexOf(neighbour.key));
    }
  };

  const handleItemKey = (event: KeyboardEvent<HTMLLIElement>, index: number) => {
    if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) {
      return;
    }
    event.preventDefault();
    step(index, event.key === 'ArrowLeft' ? -1 : 1);
  };

  const hasAlbumDrag = (event: DragEvent) => Array.from(event.dataTransfer.types).includes(SHELF_ALBUM_MIME);

  const handleDragOver = (event: DragEvent<HTMLLIElement>, key: string) => {
    if (!hasAlbumDrag(event)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const position: DropPosition = event.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
    setMarker((prev) => (prev?.key === key && prev.position === position ? prev : { key, position }));
  };

  const handleDrop = (event: DragEvent<HTMLLIElement>, targetKey: string) => {
    if (!hasAlbumDrag(event)) {
      return;
    }
    event.preventDefault();
    const position = marker?.key === targetKey ? marker.position : 'after';
    setMarker(null);
    const draggedKey = event.dataTransfer.getData(SHELF_ALBUM_MIME);
    const dragged = albums.find((album) => album.key === draggedKey);
    const from = shelfKeys.indexOf(draggedKey);
    const target = shelfKeys.indexOf(targetKey);
    if (dragged && from !== -1 && target !== -1 && draggedKey !== targetKey) {
      moveTo(dragged, dropTargetIndex(from, target, position));
    }
  };

  const menuItems = (index: number): PopupMenuItem[] => [
    ...(index > 0
      ? [
          {
            id: 'left',
            label: t('albumMenu.moveLeft'),
            icon: <ArrowLeft className="h-4 w-4" aria-hidden="true" />,
            onSelect: () => step(index, -1),
          },
        ]
      : []),
    ...(index < albums.length - 1
      ? [
          {
            id: 'right',
            label: t('albumMenu.moveRight'),
            icon: <ArrowRight className="h-4 w-4" aria-hidden="true" />,
            onSelect: () => step(index, 1),
          },
        ]
      : []),
  ];

  return (
    <div>
      <HorizontalRow
        title={t('discover.shelf.title')}
        subtitle={t('discover.shelf.subtitle')}
        listLabel={t('discover.shelf.title')}
      >
        {albums.map((album, index) => (
          <HorizontalRowItem
            key={album.key}
            draggable
            onKeyDown={(event) => handleItemKey(event, index)}
            onDragStart={(event) => {
              event.dataTransfer.setData(SHELF_ALBUM_MIME, album.key);
              event.dataTransfer.setData('text/plain', album.title);
              event.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(event) => handleDragOver(event, album.key)}
            onDrop={(event) => handleDrop(event, album.key)}
            onDragEnd={() => setMarker(null)}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setMarker((prev) => (prev?.key === album.key ? null : prev));
              }
            }}
            className={`group/shelf relative ${
              marker?.key === album.key ? (marker.position === 'before' ? MARK_BEFORE : MARK_AFTER) : ''
            }`}
            ref={(element) => {
              if (element) {
                items.current.set(album.key, element);
              } else {
                items.current.delete(album.key);
              }
            }}
          >
            <AlbumCard group={album} onOpen={(trigger) => onOpenAlbum(album.key, trigger)} extraMenuItems={menuItems(index)} />
            {/* Entfernen direkt auf der Karte (Basis-Bedienung); links oben, rechts oben sitzt das Kartenmenü. */}
            <button
              type="button"
              onClick={() => removeFromShelf(album.key)}
              aria-label={t('discover.shelf.remove', { title: album.title })}
              className={`absolute left-4 top-4 flex h-7 w-7 items-center justify-center rounded-full bg-coda-base/80 text-coda-text opacity-0 shadow-card transition-opacity hover:bg-coda-raised group-hover/shelf:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 ${FOCUS_RING}`}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </HorizontalRowItem>
        ))}
        <HorizontalRowItem>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            aria-haspopup="dialog"
            className={`flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-card border border-dashed border-coda-border text-sm text-coda-textMuted transition-colors hover:border-coda-accentText hover:text-coda-text ${FOCUS_RING}`}
          >
            <Plus className="h-6 w-6" aria-hidden="true" />
            {t('discover.shelf.add')}
          </button>
        </HorizontalRowItem>
      </HorizontalRow>
      {albums.length === 0 ? <p className="mt-2 text-sm text-coda-textMuted">{t('discover.shelf.empty')}</p> : null}
      <p role="status" className="sr-only">
        {message}
      </p>
      <ShelfPicker open={pickerOpen} onClose={() => setPickerOpen(false)} />
    </div>
  );
}
