import { ChevronsLeft, ChevronsRight, Disc, Home, Library, ListMusic, ListOrdered, Mic2, Settings, ShoppingBag } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useT } from '../i18n/react';
import type { MessageKey } from '../i18n';
import { recordsNavVisible, useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { AppLogo } from './AppLogo';
import { Tooltip } from './Tooltip';

export type ViewId = 'discover' | 'library' | 'artists' | 'playlists' | 'records' | 'wishlist' | 'queue';

/** Hauptpunkte oben; die Einstellungen (Zahnrad) stehen getrennt ganz unten (siehe `Sidebar`). */
const NAV_ITEMS: { id: Exclude<ViewId, 'profile'>; labelKey: Extract<MessageKey, `nav.${string}`>; icon: LucideIcon }[] = [
  { id: 'discover', labelKey: 'nav.discover', icon: Home },
  { id: 'library', labelKey: 'nav.library', icon: Library },
  // Nur sichtbar, wenn eingeschaltet oder Einträge vorhanden sind (siehe `recordsNavVisible`). Direkt nach der Kollektion:
  // Platten sind wie sie ein Bestand an Tonträgern, Playlists und Künstler sind Ableitungen davon.
  { id: 'records', labelKey: 'nav.records', icon: Disc },
  { id: 'playlists', labelKey: 'nav.playlists', icon: ListMusic },
  { id: 'artists', labelKey: 'nav.artists', icon: Mic2 },
  { id: 'wishlist', labelKey: 'nav.wishlist', icon: ShoppingBag },
  { id: 'queue', labelKey: 'nav.queue', icon: ListOrdered },
];

const FOCUS_RING_INSET = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-coda-accentText';

// Eingeklappt (ab md): Beschriftung ausgeblendet, Tooltip mit dem Namen rechts neben dem Icon.
const COLLAPSED_TIP = 'md:left-full md:right-auto md:top-1/2 md:mt-0 md:ml-2 md:-translate-y-1/2';

/** Steht "Plattensammlung" in der Seitenleiste? Eingeschaltet im Profil oder mindestens ein Eintrag vorhanden. */
export function useRecordsNavVisible(): boolean {
  const enabled = useProfileStore((s) => s.recordsEnabled);
  const hasRecords = useCodaStore((s) => s.records.length > 0);
  return recordsNavVisible(enabled, hasRecords ? 1 : 0);
}

export interface SidebarProps {
  activeView: ViewId;
  onNavigate: (view: ViewId) => void;
  /** Öffnet die Einstellungen als Überlagerung (Zahnrad unten). */
  onOpenSettings: () => void;
  settingsOpen: boolean;
}

interface NavButtonProps {
  label: string;
  active: boolean;
  collapsed: boolean;
  onClick: () => void;
  icon: ReactNode;
  badge?: number;
}

function NavButton({ label, active, collapsed, onClick, icon, badge }: NavButtonProps) {
  return (
    <Tooltip
      label={label}
      placement="bottom"
      align="end"
      decorative
      className="flex w-full"
      // Aufgeklappt zeigt die Navigation ab md ohnehin Beschriftungen; der Tooltip hilft nur bei reinen Icons.
      tipClassName={collapsed ? COLLAPSED_TIP : 'md:hidden'}
    >
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? 'page' : undefined}
        className={`relative flex w-full items-center gap-3 rounded-card px-2 py-2 text-sm sm:px-3 transition-colors duration-150 ${FOCUS_RING_INSET} ${
          collapsed ? 'md:justify-center md:px-0 md:py-3' : 'md:px-4 md:py-3'
        } ${active ? 'bg-coda-raised font-medium text-coda-text' : 'text-coda-textMuted hover:bg-coda-surface hover:text-coda-text'}`}
      >
        {icon}
        <span className={collapsed ? 'sr-only' : 'sr-only md:not-sr-only'}>{label}</span>
        {badge !== undefined && badge > 0 ? (
          <span
            data-testid="queue-badge"
            className={`rounded-full bg-coda-accent px-1.5 text-xs font-medium text-coda-onAccent ${
              collapsed
                ? 'absolute right-0.5 top-0.5 min-w-4 px-1 text-center text-[10px] leading-4 md:right-1.5 md:top-1'
                : 'absolute right-0.5 top-0.5 min-w-4 px-1 text-center text-[10px] leading-4 md:static md:ml-auto md:min-w-0 md:px-1.5 md:text-left md:text-xs md:leading-normal'
            }`}
          >
            {badge}
          </span>
        ) : null}
      </button>
    </Tooltip>
  );
}

/**
 * Seitenleiste: Home, Kollektion, (Plattensammlung), Playlists, Künstler, Warteschlange; das Profil (Avatar, Anzeigename)
 * ganz unten, durch eine Trennlinie abgesetzt. Ab md einklappbar auf eine Icon-Leiste (der Zustand
 * liegt im Profil); darunter bleibt die obere Leiste wie bisher.
 */
export function Sidebar({ activeView, onNavigate, onOpenSettings, settingsOpen }: SidebarProps) {
  const t = useT();
  const queueCount = useCodaStore((s) => s.queue.length);
  const recordsVisible = useRecordsNavVisible();
  const collapsed = useProfileStore((s) => s.sidebarCollapsed);
  const setCollapsed = useProfileStore((s) => s.setSidebarCollapsed);
  const settingsLabel = t('settings.open');

  return (
    <aside
      data-app-sidebar=""
      data-collapsed={collapsed}
      className={`coda-sidebar sticky top-0 z-30 flex min-w-0 shrink-0 items-center gap-3 border-b border-coda-borderSoft bg-coda-sunken px-2 py-2 transition-[width] sm:px-4 duration-coda ease-coda md:h-screen md:flex-col md:items-stretch md:gap-0 md:border-b-0 md:border-r md:px-3 md:py-0 ${
        collapsed ? 'md:w-16' : 'md:w-64'
      }`}
    >
      <div data-tauri-drag-region="" className={`flex items-center gap-3 md:pb-8 md:pt-9 ${collapsed ? 'md:flex-col md:gap-4 md:pb-6' : 'md:px-3'}`}>
        {/* Logo: Gold im Dunkelmodus, Neon-Fassung im Hellmodus (folgt der Erscheinung, siehe AppLogo). */}
        <AppLogo className="h-10 w-10 shrink-0 rounded-card shadow-card" />
        <div className={`hidden items-baseline gap-2 sm:flex md:flex-col md:items-start md:gap-0 ${collapsed ? 'md:hidden' : ''}`}>
          <p className="text-xl font-semibold tracking-tight text-coda-text">Coda</p>
          <p className="text-xs uppercase tracking-[0.2em] text-coda-textMuted">Music</p>
        </div>
        <Tooltip
          label={collapsed ? t('nav.expand') : t('nav.collapse')}
          placement="bottom"
          align="end"
          className={`hidden md:inline-flex ${collapsed ? '' : 'md:ml-auto'}`}
          tipClassName={collapsed ? COLLAPSED_TIP : ''}
        >
          <button
            type="button"
            aria-label={t('nav.sidebar')}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
            className={`flex h-8 w-8 items-center justify-center rounded-full text-coda-textMuted transition-colors duration-150 hover:bg-coda-surface hover:text-coda-text ${FOCUS_RING_INSET}`}
          >
            {collapsed ? (
              <ChevronsRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </Tooltip>
      </div>

      <nav aria-label={t('nav.main')} className="flex flex-1 items-center md:flex-col md:items-stretch">
        <ul className="flex flex-1 justify-end gap-1 md:flex-none md:flex-col md:justify-start md:gap-1">
          {NAV_ITEMS.filter(({ id }) => id !== 'records' || recordsVisible).map(({ id, labelKey, icon: Icon }) => {
            const active = activeView === id;
            return (
              <li key={id}>
                <NavButton
                  label={t(labelKey)}
                  active={active}
                  collapsed={collapsed}
                  onClick={() => onNavigate(id)}
                  badge={id === 'queue' ? queueCount : undefined}
                  icon={
                    <Icon
                      className={`h-5 w-5 shrink-0 transition-colors duration-150 ${active ? 'text-coda-accentText' : ''}`}
                      aria-hidden="true"
                    />
                  }
                />
              </li>
            );
          })}
        </ul>

        {/* Einstellungen: ganz unten, abgesetzt vom Rest (Trennlinie, nach unten gedrückt). */}
        {/* Auf Höhe der Player-Leiste (md:h-24), Linie über die ganze Breite: läuft in die Playerleiste über. */}
        <div className="ml-1 md:ml-0 md:mt-auto md:-mx-3 md:flex md:h-24 md:items-center md:border-t md:border-coda-borderSoft md:px-3 md:py-0">
          <NavButton
            label={settingsLabel}
            active={settingsOpen}
            collapsed={collapsed}
            onClick={onOpenSettings}
            icon={<Settings className="h-5 w-5 shrink-0" aria-hidden="true" />}
          />
        </div>
      </nav>
    </aside>
  );
}
