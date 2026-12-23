import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Disc, FolderOpen, FolderPlus, ListPlus, Music, Plug, Plus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useT } from '../i18n/react';
import type { MessageKey } from '../i18n';
import { useProfileStore } from '../profile/useProfileStore';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

export type AddAction = 'track' | 'playlist' | 'folder' | 'local' | 'record' | 'connector';

interface AddItem {
  id: AddAction;
  icon: LucideIcon;
  titleKey: Extract<MessageKey, `add.${string}.title`>;
  descriptionKey: Extract<MessageKey, `add.${string}.description`>;
}

const BASE_ITEMS: AddItem[] = [
  { id: 'track', icon: Music, titleKey: 'add.track.title', descriptionKey: 'add.track.description' },
  { id: 'playlist', icon: ListPlus, titleKey: 'add.playlist.title', descriptionKey: 'add.playlist.description' },
  { id: 'folder', icon: FolderPlus, titleKey: 'add.folder.title', descriptionKey: 'add.folder.description' },
  { id: 'local', icon: FolderOpen, titleKey: 'add.local.title', descriptionKey: 'add.local.description' },
  { id: 'connector', icon: Plug, titleKey: 'add.connector.title', descriptionKey: 'add.connector.description' },
];

/** "Platte hinzufügen": nur, wenn die Plattensammlung eingeschaltet ist (Profil); steht vor "Connector hinzufügen". */
const RECORD_ITEM: AddItem = { id: 'record', icon: Disc, titleKey: 'add.record.title', descriptionKey: 'add.record.description' };
const ITEMS_WITH_RECORD: AddItem[] = [...BASE_ITEMS.slice(0, -1), RECORD_ITEM, BASE_ITEMS[BASE_ITEMS.length - 1] as AddItem];

export interface AddMenuProps {
  onSelect: (action: AddAction) => void;
}

/**
 * Das +-Menü oben rechts (ersetzt "Track hinzufügen"): Titel, Playlist, Ordner, lokale Dateien, bei eingeschalteter
 * Plattensammlung "Platte hinzufügen" und Connector. Menü-Tastatur: Pfeile, Pos1/Ende, Enter, Escape; schließt bei Klick außerhalb.
 */
export function AddMenu({ onSelect }: AddMenuProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const recordsEnabled = useProfileStore((s) => s.recordsEnabled);
  const menuItems = recordsEnabled ? ITEMS_WITH_RECORD : BASE_ITEMS;

  const focusItem = (index: number) => {
    const count = menuItems.length;
    itemRefs.current[((index % count) + count) % count]?.focus();
  };

  // Beim Öffnen auf den ersten Eintrag fokussieren.
  useEffect(() => {
    if (open) {
      focusItem(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  const close = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  const choose = (action: AddAction) => {
    close(true);
    onSelect(action);
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
    }
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = itemRefs.current.findIndex((item) => item === document.activeElement);
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusItem(current + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusItem(current <= 0 ? menuItems.length - 1 : current - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusItem(0);
        break;
      case 'End':
        event.preventDefault();
        focusItem(menuItems.length - 1);
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        close(true);
        break;
      case 'Tab':
        close(false);
        break;
    }
  };

  return (
    <div ref={rootRef} className="relative">
      {/* Nicht `suppress`: das würde den Knopf neu einhängen und den Fokus verlieren. Stattdessen ausblenden. */}
      <Tooltip label={t('add.button')} placement="bottom" align="end" tipClassName={open ? 'hidden' : ''}>
        <button
          ref={triggerRef}
          type="button"
          aria-label={t('add.button')}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => setOpen((value) => !value)}
          onKeyDown={handleTriggerKeyDown}
          className={`flex h-9 w-9 items-center justify-center rounded-full bg-coda-accent text-coda-onAccent transition-colors duration-150 hover:bg-coda-accentHover ${FOCUS_RING}`}
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
        </button>
      </Tooltip>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={t('add.menuLabel')}
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-coda-border bg-coda-surface p-1.5 shadow-pop"
        >
          {menuItems.map(({ id, icon: Icon, titleKey, descriptionKey }, index) => (
            <button
              key={id}
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => choose(id)}
              className={`flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-coda-raised focus-visible:bg-coda-raised ${FOCUS_RING}`}
            >
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-coda-accentText" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-coda-text">{t(titleKey)}</span>
                <span className="mt-0.5 block text-xs text-coda-textMuted">{t(descriptionKey)}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
