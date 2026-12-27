import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Disc, HardDrive, Plus, Radio, Waves } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useT } from '../i18n/react';
import { isTauri } from '../platform/isTauri';
import { useProfileStore } from '../profile/useProfileStore';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import { useTidalStore } from '../tidal/useTidalStore';
import { useCodaStore } from '../store/useCodaStore';
import { deleteLocalAudio, deleteLocalFile } from '../adapters/localFileStore';
import { deleteRecordCover } from '../adapters/recordCovers';
import { useNavStore } from '../store/useNavStore';
import { ForgetSourceDialog } from './ForgetSourceDialog';
import { LocalPanel } from './LocalPanel';
import { RecordsCsvTools } from './RecordsSettings';
import { SpotifyPanel, spotifyStatusText } from './SpotifyPanel';
import { TidalPanel, tidalStatusText } from './TidalPanel';

export type ActiveSourceId = 'local' | 'records' | 'spotify' | 'tidal';

/** Reihenfolge der Quellen in Navigation und Hinzufügen-Liste (wie in den Einstellungen festgelegt). */
export const SOURCE_ORDER: readonly ActiveSourceId[] = ['local', 'records', 'spotify', 'tidal'];

const MANAGE_BUTTON =
  'rounded-lg border border-coda-border px-4 py-2 text-sm text-coda-text transition-colors hover:bg-coda-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText disabled:cursor-not-allowed disabled:opacity-40';
const FORGET_BUTTON =
  'rounded-full border border-coda-danger/40 bg-coda-danger/15 px-4 py-2 text-sm text-coda-danger transition-colors hover:bg-coda-danger/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const ADD_ROW = 'flex flex-col gap-3 rounded-xl border border-coda-border bg-coda-surface p-4 sm:flex-row sm:items-center sm:justify-between';

/**
 * Welche Quellen gelten als eingerichtet: Lokal, wenn es in der App Ordner-Quellen gibt bzw. im Browser Titel mit
 * lokaler Quelle existieren; Plattensammlung, wenn eingeschaltet; Spotify und Tidal, wenn verbunden.
 */
export function activeSources(input: {
  tauri: boolean;
  folderCount: number;
  hasLocalTracks: boolean;
  recordsEnabled: boolean;
  spotifyConnected: boolean;
  tidalConnected?: boolean;
}): ActiveSourceId[] {
  const active: ActiveSourceId[] = [];
  if (input.tauri ? input.folderCount > 0 : input.hasLocalTracks) {
    active.push('local');
  }
  if (input.recordsEnabled) {
    active.push('records');
  }
  if (input.spotifyConnected) {
    active.push('spotify');
  }
  if (input.tidalConnected) {
    active.push('tidal');
  }
  return active;
}

/** Die eingerichteten Quellen in fester Reihenfolge (für die Navigation unter Musikquellen). */
export function useConnectedSources(): ActiveSourceId[] {
  const spotifyConnected = useSpotifyStore((s) => s.connected);
  const tidalConnected = useTidalStore((s) => s.connected);
  const recordsEnabled = useProfileStore((s) => s.recordsEnabled);
  const recordCount = useCodaStore((s) => s.records.length);
  const folderCount = useCodaStore((s) => s.localSources.length);
  const hasLocalTracks = useCodaStore((s) => s.tracks.some((track) => track.sources.includes('local')));
  // Die Plattensammlung ist eingerichtet, sobald sie eingerichtet wurde oder Platten enthält (kein eigener Schalter).
  return activeSources({
    tauri: isTauri(),
    folderCount,
    hasLocalTracks,
    recordsEnabled: recordsEnabled || recordCount > 0,
    spotifyConnected,
    tidalConnected,
  });
}

interface SourcePaneFrameProps {
  id: ActiveSourceId;
  icon: LucideIcon;
  name: string;
  connected: boolean;
  status: string;
  description: string;
  /** Inhalt der Quelle (Bedienelemente), immer unter der Beschreibung. */
  children: ReactNode;
  /** Aktion unten rechts (z. B. "Vergessen"); der Platz bleibt auch ohne Aktion, damit das Layout gleich ist. */
  footer?: ReactNode;
}

/**
 * Gemeinsamer Aufbau jeder Quellen-Seite: Kopf (Symbol, Name, Status-Pille rechts), Beschreibung, Bedienelemente, dann
 * unten rechts die Aktionen. So steht in jeder Quelle alles an derselben Stelle.
 */
export function SourcePaneFrame({ id, icon: Icon, name, connected, status, description, children, footer }: SourcePaneFrameProps) {
  return (
    <section data-testid={`source-pane-${id}`} aria-labelledby={`source-pane-${id}-title`} className="flex min-h-[28rem] flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Icon className="h-6 w-6 shrink-0 text-coda-textMuted" aria-hidden="true" />
          <h3 id={`source-pane-${id}-title`} className="text-xl font-semibold tracking-tight text-coda-text">
            {name}
          </h3>
        </div>
        <span
          data-testid={`source-status-${id}`}
          className={`rounded-full border px-3 py-0.5 text-xs ${
            connected ? 'border-coda-accentText/50 text-coda-accentText' : 'border-coda-border text-coda-textMuted'
          }`}
        >
          {status}
        </span>
      </header>
      <p className="max-w-prose text-sm text-coda-textMuted">{description}</p>
      <div className="space-y-5">{children}</div>
      <footer className="mt-auto flex min-h-[2.75rem] items-center justify-end border-t border-coda-border pt-4">{footer}</footer>
    </section>
  );
}

/**
 * Lokal: Ordner-Quellen (App) bzw. Dateien im Browser. Im Browser zeigt die Seite, wie viele Titel aus Dateien gespeichert
 * sind, und entfernt sie auf Wunsch (Bestätigung). Die Dateien auf dem Gerät bleiben unberührt.
 */
export function LocalSourcePane() {
  const t = useT();
  const connected = useConnectedSources().includes('local');
  const allTracks = useCodaStore((s) => s.tracks);
  const browserTracks = useMemo(
    () => allTracks.filter((track) => track.sources.includes('local') && !track.localPath),
    [allTracks],
  );
  const [forgetting, setForgetting] = useState(false);
  const name = t('source.local');
  const forgetBrowserFiles = async () => {
    for (const track of browserTracks) {
      // `deleteLocalFile` löscht Datei und Cover. Bleibt der Titel über eine andere Quelle, braucht er sein Cover weiter.
      const remains = track.sources.some((source) => source !== 'local');
      await (remains ? deleteLocalAudio : deleteLocalFile)(track.id).catch(() => undefined);
    }
    useCodaStore.getState().forgetSource('local');
  };
  return (
    <>
      <SourcePaneFrame
        id="local"
        icon={HardDrive}
        name={name}
        connected={connected}
        status={t(connected ? 'sources.local.status' : 'sources.notConnected')}
        description={t('sources.local.description')}
        footer={
          !isTauri() && browserTracks.length > 0 ? (
            <button type="button" onClick={() => setForgetting(true)} aria-label={t('sources.forget.aria', { name })} className={FORGET_BUTTON}>
              {t('sources.local.forget')}
            </button>
          ) : null
        }
      >
        {!isTauri() ? (
          <p className="text-sm text-coda-text" data-testid="local-browser-count">
            {t('sources.local.browserCount', { count: browserTracks.length })}
          </p>
        ) : null}
        <LocalPanel />
      </SourcePaneFrame>
      {forgetting ? (
        <ForgetSourceDialog
          name={name}
          body={t('sources.local.forget.body')}
          onCancel={() => setForgetting(false)}
          onConfirm={async () => {
            await forgetBrowserFiles();
            setForgetting(false);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Plattensammlung: wie Spotify entweder eingerichtet oder nicht. Eingerichtet heißt: Verwalten und CSV-Werkzeuge, unten
 * rechts "Vergessen" (leert die Sammlung und richtet sie ab; die Audiodateien bleiben als lokale Musik erhalten).
 */
export function RecordsSourcePane({ onManage }: { onManage?: () => void }) {
  const t = useT();
  const enabled = useProfileStore((s) => s.recordsEnabled);
  const setRecordsEnabled = useProfileStore((s) => s.setRecordsEnabled);
  const records = useCodaStore((s) => s.records);
  const count = records.length;
  const showRecords = useNavStore((s) => s.showRecords);
  const [forgetting, setForgetting] = useState(false);
  const connected = enabled || count > 0;
  const name = t('records.settings.heading');
  const status = `${t(connected ? 'sources.records.active' : 'sources.records.inactive')} · ${t('sources.records.count', { count })}`;
  const forget = async () => {
    for (const record of records) {
      await deleteRecordCover(record.id).catch(() => undefined);
    }
    useCodaStore.setState({ records: [] });
    setRecordsEnabled(false);
  };
  return (
    <>
      <SourcePaneFrame
        id="records"
        icon={Disc}
        name={name}
        connected={connected}
        status={status}
        description={t('sources.records.description')}
        footer={
          connected ? (
            <button type="button" onClick={() => setForgetting(true)} aria-label={t('sources.forget.aria', { name })} className={FORGET_BUTTON}>
              {t('sources.forget')}
            </button>
          ) : null
        }
      >
        {connected ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  // Zur Plattensammlung wechseln und die Einstellungen schließen.
                  showRecords();
                  onManage?.();
                }}
                className={MANAGE_BUTTON}
              >
                {t('sources.records.manage')}
              </button>
            </div>
            <RecordsCsvTools />
          </>
        ) : (
          <button type="button" onClick={() => setRecordsEnabled(true)} className={MANAGE_BUTTON}>
            {t('sources.add.setup', { name })}
          </button>
        )}
      </SourcePaneFrame>
      {forgetting ? (
        <ForgetSourceDialog
          name={name}
          body={t('sources.records.clear.body', { count })}
          onCancel={() => setForgetting(false)}
          onConfirm={async () => {
            await forget();
            setForgetting(false);
          }}
        />
      ) : null}
    </>
  );
}

/** Spotify: Anmeldung, Import und Sync; "Vergessen" unten rechts (mit Bestätigung), wenn verbunden. */
export function SpotifySourcePane({ onForgotten }: { onForgotten: () => void }) {
  const t = useT();
  const connected = useSpotifyStore((s) => s.connected);
  const forget = useSpotifyStore((s) => s.forget);
  // Während Import oder Sync gesperrt: der laufende Vorgang würde die gerade entfernten Inhalte wieder anlegen.
  const busy = useSpotifyStore((s) => s.importing || s.syncingPlaylists);
  const [forgetting, setForgetting] = useState(false);
  const name = t('source.spotify');
  return (
    <>
      <SourcePaneFrame
        id="spotify"
        icon={Radio}
        name={name}
        connected={connected}
        status={spotifyStatusText(connected)}
        description={t('sources.spotify.description')}
        footer={
          connected ? (
            <button
              type="button"
              onClick={() => setForgetting(true)}
              disabled={busy}
              aria-label={t('sources.forget.aria', { name })}
              className={`${FORGET_BUTTON} disabled:cursor-not-allowed disabled:opacity-40`}
            >
              {t('sources.forget')}
            </button>
          ) : null
        }
      >
        <p className="max-w-prose text-sm text-coda-textMuted">
          {t('playlists.originNote', { source: name })}
        </p>
        <SpotifyPanel />
      </SourcePaneFrame>
      {forgetting ? (
        <ForgetSourceDialog
          name={name}
          onCancel={() => setForgetting(false)}
          onConfirm={async () => {
            await forget();
            setForgetting(false);
            onForgotten();
          }}
        />
      ) : null}
    </>
  );
}

/** Tidal: Anmeldung, Import und Sync; "Vergessen" unten rechts (mit Bestätigung), wenn verbunden. */
export function TidalSourcePane({ onForgotten }: { onForgotten: () => void }) {
  const t = useT();
  const connected = useTidalStore((s) => s.connected);
  const forget = useTidalStore((s) => s.forget);
  // Während Import oder Sync gesperrt: der laufende Vorgang würde die gerade entfernten Inhalte wieder anlegen.
  const busy = useTidalStore((s) => s.importing || s.syncingPlaylists);
  const [forgetting, setForgetting] = useState(false);
  const name = t('source.tidal');
  return (
    <>
      <SourcePaneFrame
        id="tidal"
        icon={Waves}
        name={name}
        connected={connected}
        status={tidalStatusText(connected)}
        description={t('sources.tidal.description')}
        footer={
          connected ? (
            <button
              type="button"
              onClick={() => setForgetting(true)}
              disabled={busy}
              aria-label={t('sources.forget.aria', { name })}
              className={`${FORGET_BUTTON} disabled:cursor-not-allowed disabled:opacity-40`}
            >
              {t('sources.forget')}
            </button>
          ) : null
        }
      >
        <p className="max-w-prose text-sm text-coda-textMuted">
          {t('playlists.originNote', { source: name })}
        </p>
        <TidalPanel />
      </SourcePaneFrame>
      {forgetting ? (
        <ForgetSourceDialog
          name={name}
          onCancel={() => setForgetting(false)}
          onConfirm={async () => {
            await forget();
            setForgetting(false);
            onForgotten();
          }}
        />
      ) : null}
    </>
  );
}

/**
 * "Quelle hinzufügen": listet die noch nicht eingerichteten Quellen. Ein Klick öffnet die Seite der Quelle, dort wird
 * sie eingerichtet. Weitere Dienste erscheinen hier, sobald sie verfügbar sind.
 */
export function SourceAddPane({ onChoose }: { onChoose: (id: ActiveSourceId) => void }) {
  const t = useT();
  const connected = useConnectedSources();
  const missing = SOURCE_ORDER.filter((id) => !connected.includes(id));
  const details: Record<ActiveSourceId, { icon: LucideIcon; name: string; description: string }> = {
    local: { icon: HardDrive, name: t('source.local'), description: t('sources.local.description') },
    records: { icon: Disc, name: t('records.settings.heading'), description: t('sources.records.description') },
    spotify: { icon: Radio, name: t('source.spotify'), description: t('sources.spotify.description') },
    tidal: { icon: Waves, name: t('source.tidal'), description: t('sources.tidal.description') },
  };
  return (
    <section aria-labelledby="source-add-title" className="flex flex-col gap-6">
      <header>
        <h3 id="source-add-title" className="text-xl font-semibold tracking-tight text-coda-text">
          {t('sources.add')}
        </h3>
        <p className="mt-2 max-w-prose text-sm text-coda-textMuted">{t('sources.add.description')}</p>
      </header>
      {missing.length === 0 ? <p className="text-sm text-coda-textMuted">{t('sources.addNone')}</p> : null}
      <ul className="space-y-3">
        {missing.map((id) => {
          const { icon: Icon, name, description } = details[id];
          return (
            <li key={id} data-testid={`source-add-${id}`} className={ADD_ROW}>
              <div className="flex min-w-0 items-start gap-3">
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-coda-textMuted" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="font-medium text-coda-text">{name}</p>
                  <p className="text-sm text-coda-textMuted">{description}</p>
                </div>
              </div>
              <button type="button" onClick={() => onChoose(id)} className={`${MANAGE_BUTTON} shrink-0`}>
                <Plus className="mr-1 inline h-4 w-4" aria-hidden="true" />
                {t('sources.add.setup', { name })}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-coda-textMuted">{t('sources.add.later')}</p>
    </section>
  );
}
