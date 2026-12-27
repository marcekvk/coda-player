import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X } from 'lucide-react';
import type { TranslationKey } from '../i18n';
import { useT } from '../i18n/react';
import { AppearanceSettings } from './AppearanceSettings';
import { ArtistInfoSettings } from './ArtistInfoSettings';
import { DataBackupSection } from './DataBackupSection';
import { ProfilePane } from './ProfileView';
import {
  LocalSourcePane,
  RecordsSourcePane,
  SOURCE_ORDER,
  SourceAddPane,
  SpotifySourcePane,
  TidalSourcePane,
  useConnectedSources,
} from './SourcesSection';
import type { ActiveSourceId } from './SourcesSection';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

/** Seiten der Einstellungen. Quellen haben je eine Seite; "source-add" ist "Quelle hinzufügen". */
export type SettingsPane =
  | 'profile'
  | 'appearance'
  | 'artistInfo'
  | 'backup'
  | 'source-add'
  | 'source-local'
  | 'source-records'
  | 'source-spotify'
  | 'source-tidal';

const SOURCE_PANE: Record<ActiveSourceId, SettingsPane> = {
  local: 'source-local',
  records: 'source-records',
  spotify: 'source-spotify',
  tidal: 'source-tidal',
};
const SOURCE_LABEL_KEY: Record<ActiveSourceId, TranslationKey> = {
  local: 'source.local',
  records: 'records.settings.heading',
  spotify: 'source.spotify',
  tidal: 'source.tidal',
};

/** Die Quelle, zu der eine Seite gehört (`null` für alle anderen Seiten). */
function sourceOfPane(pane: SettingsPane): ActiveSourceId | null {
  const found = (Object.keys(SOURCE_PANE) as ActiveSourceId[]).find((id) => SOURCE_PANE[id] === pane);
  return found ?? null;
}

interface NavItem {
  pane: SettingsPane;
  label: string;
}

interface NavSection {
  key: string;
  label: string;
  items: NavItem[];
}

/**
 * Einstellungen als Überlagerung über der App. Links die Navigation mit Gruppen: Konto, Darstellung, Musikquellen (je
 * eingerichteter Quelle ein Eintrag, darunter "Quelle hinzufügen"), Daten. Rechts die gewählte Seite; der Gruppenname
 * steht als Kopf darüber. Öffnen über das Zahnrad der Seitenleiste; Escape und der Schließen-Knopf beenden.
 */
export function SettingsOverlay({
  pane,
  onPaneChange,
  onClose,
}: {
  pane: SettingsPane;
  onPaneChange: (pane: SettingsPane) => void;
  onClose: () => void;
}) {
  const t = useT();
  const dialogRef = useRef<HTMLDivElement>(null);
  // Die Schließen-Funktion über eine Ref: ein neuer Funktions-Wert beim Neurendern löst weder neuen Fokus noch neue Listener aus.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const connected = useConnectedSources();

  // Solange die Einstellungen offen sind, scrollt die App im Hintergrund nicht mit (die App scrollt über das Fenster).
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Musikquellen: eingerichtete Quellen in fester Reihenfolge; die gerade offene Quelle bleibt sichtbar, auch wenn sie
  // noch nicht eingerichtet ist (dann wird sie dort gerade eingerichtet).
  const currentSource = sourceOfPane(pane);
  const sourceItems: NavItem[] = SOURCE_ORDER.filter((id) => connected.includes(id) || id === currentSource).map((id) => ({
    pane: SOURCE_PANE[id],
    label: t(SOURCE_LABEL_KEY[id]),
  }));
  const sections: NavSection[] = [
    { key: 'account', label: t('settings.group.account'), items: [{ pane: 'profile', label: t('nav.profile') }] },
    {
      key: 'display',
      label: t('settings.group.display'),
      items: [
        { pane: 'appearance', label: t('appearance.heading') },
        { pane: 'artistInfo', label: t('profile.enrich.heading') },
      ],
    },
    {
      key: 'sources',
      label: t('settings.group.sources'),
      items: [...sourceItems, { pane: 'source-add', label: t('sources.add') }],
    },
    { key: 'data', label: t('settings.group.data'), items: [{ pane: 'backup', label: t('backup.heading') }] },
  ];

  const groupLabel = sourceOfPane(pane) || pane === 'source-add'
    ? t('settings.group.sources')
    : (sections.find((section) => section.items.some((item) => item.pane === pane))?.label ?? t('settings.title'));

  let content;
  switch (pane) {
    case 'profile':
      content = <ProfilePane />;
      break;
    case 'appearance':
      content = <AppearanceSettings flat />;
      break;
    case 'artistInfo':
      content = <ArtistInfoSettings flat />;
      break;
    case 'backup':
      content = <DataBackupSection flat />;
      break;
    case 'source-add':
      content = <SourceAddPane onChoose={(id) => onPaneChange(SOURCE_PANE[id])} />;
      break;
    case 'source-local':
      content = <LocalSourcePane />;
      break;
    case 'source-records':
      content = <RecordsSourcePane onManage={onClose} />;
      break;
    case 'source-spotify':
      content = <SpotifySourcePane onForgotten={() => onPaneChange('source-add')} />;
      break;
    case 'source-tidal':
      content = <TidalSourcePane onForgotten={() => onPaneChange('source-add')} />;
      break;
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-stretch justify-center overscroll-contain bg-black/60 sm:items-center sm:p-6" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="flex h-full w-full flex-col overflow-hidden bg-coda-base outline-none sm:h-[min(46rem,100%)] sm:max-w-5xl sm:flex-row sm:rounded-2xl sm:border sm:border-coda-border sm:shadow-card"
      >
        <nav
          aria-label={t('settings.navLabel')}
          className="flex shrink-0 flex-row gap-1 overflow-x-auto border-b border-coda-border bg-coda-sunken p-3 sm:w-60 sm:flex-col sm:gap-4 sm:overflow-y-auto sm:border-b-0 sm:border-r sm:p-4"
        >
          <h2 id="settings-title" className="hidden px-2 pb-1 text-base font-semibold tracking-tight text-coda-text sm:block">
            {t('settings.title')}
          </h2>
          {sections.map((section) => (
            <div key={section.key} className="flex shrink-0 flex-row gap-1 sm:flex-col sm:gap-0.5">
              <p className="hidden px-2 pb-1 text-[11px] uppercase tracking-[0.2em] text-coda-textMuted sm:block">{section.label}</p>
              {section.items.map((item) => {
                const active = item.pane === pane;
                return (
                  <button
                    key={item.pane}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onPaneChange(item.pane)}
                    className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm transition-colors ${FOCUS_RING} ${
                      active
                        ? 'bg-coda-surface font-medium text-coda-text'
                        : 'text-coda-textMuted hover:bg-coda-surface/60 hover:text-coda-text'
                    }`}
                  >
                    {item.pane === 'source-add' ? <Plus className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                    {item.label}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <section className="flex min-h-0 flex-1 flex-col">
          <header className="flex shrink-0 items-center justify-between gap-4 border-b border-coda-border px-6 py-4 sm:px-8">
            <p className="text-xs uppercase tracking-[0.2em] text-coda-textMuted">{groupLabel}</p>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.closeDialog')}
              className={`rounded-full p-2 text-coda-textMuted transition-colors hover:bg-coda-surface hover:text-coda-text ${FOCUS_RING}`}
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-8">{content}</div>
        </section>
      </div>
    </div>,
    document.body,
  );
}
