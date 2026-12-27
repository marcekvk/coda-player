import { useState } from 'react';
import { ChevronRight, Loader2, X } from 'lucide-react';
import { t as translateNow } from '../i18n';
import { useRich, useT } from '../i18n/react';
import { SPOTIFY_PORTAL_URL, isLocalhostOrigin, suggestedRedirectUri } from '../spotify/config';
import { getActiveClientId, hasBuiltInClientId, isValidClientId } from '../spotify/clientId';
import type { SpotifyAppMode } from '../spotify/clientId';
import { useSpotifyStore } from '../spotify/useSpotifyStore';
import type { PlaylistSyncFailure } from '../sync/playlistSync';
import { ServiceNotice, SetupGuide } from './ServiceSetup';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const PRIMARY_BUTTON = `rounded-lg bg-coda-accent px-4 py-2 text-sm font-medium text-coda-onAccent transition-colors hover:bg-coda-accentHover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-coda-accent ${FOCUS_RING}`;
const SECONDARY_BUTTON = `rounded-lg border border-coda-border px-4 py-2 text-sm text-coda-text transition-colors hover:bg-coda-base disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`;

/** Pro Meldung werden höchstens so viele Playlist-Namen aufgelistet, der Rest wird gezählt. */
export const MAX_LISTED_NOTES = 50;

interface NoteGroup {
  message: string;
  names: string[];
}

/** Fasst gleiche Meldungen zusammen; größte Gruppe zuerst, bei Gleichstand in Reihenfolge des Auftretens. */
export function groupNotes(failures: PlaylistSyncFailure[]): NoteGroup[] {
  const groups = new Map<string, NoteGroup>();
  for (const failure of failures) {
    const group = groups.get(failure.message);
    if (group) {
      group.names.push(failure.name);
    } else {
      groups.set(failure.message, { message: failure.message, names: [failure.name] });
    }
  }
  return [...groups.values()].sort((a, b) => b.names.length - a.names.length);
}

/** Aufklappbare Hinweise zum Playlist-Sync: Meldungen einmal ausgeschrieben, darunter die betroffenen Playlists. */
function SyncNotes({ failures }: { failures: PlaylistSyncFailure[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const groups = groupNotes(failures);

  return (
    <div className="text-xs text-coda-textMuted">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={open ? 'spotify-sync-notes' : undefined}
        className={`inline-flex items-center gap-1 rounded text-coda-text hover:text-coda-accentText ${FOCUS_RING}`}
      >
        <ChevronRight
          className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-90' : ''}`}
          aria-hidden="true"
        />
        {t('spotify.notes', { count: failures.length })}
      </button>
      {open ? (
        <div id="spotify-sync-notes" className="mt-2 space-y-3">
          <p>{t('spotify.notesIntro')}</p>
          {groups.map((group) => (
            <section key={group.message} className="space-y-1">
              <h4 className="break-words font-medium text-coda-text">
                {t('spotify.noteGroup', { message: group.message, count: group.names.length })}
              </h4>
              <ul className="space-y-0.5">
                {group.names.slice(0, MAX_LISTED_NOTES).map((name, index) => (
                  <li key={`${name}-${index}`} className="break-words">
                    {name}
                  </li>
                ))}
                {group.names.length > MAX_LISTED_NOTES ? (
                  <li>{t('spotify.failuresMore', { count: group.names.length - MAX_LISTED_NOTES })}</li>
                ) : null}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Status und Aktionen der Spotify-Quelle in der Quellen-Karte. */
export function spotifyStatusText(connected: boolean, clientId: string = getActiveClientId()): string {
  // Eine bestehende Verbindung läuft mit der Client-ID weiter, mit der sie angelegt wurde.
  if (connected) {
    return translateNow('spotify.status.connected');
  }
  return translateNow(clientId ? 'sources.notConnected' : 'spotify.status.noClientId');
}

interface AppModeOptionProps {
  value: SpotifyAppMode;
  checked: boolean;
  disabled: boolean;
  title: string;
  description: string;
  onSelect: (mode: SpotifyAppMode) => void;
}

function AppModeOption({ value, checked, disabled, title, description, onSelect }: AppModeOptionProps) {
  return (
    <label className={`flex items-start gap-2 text-xs ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <input
        type="radio"
        name="spotify-app"
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={() => onSelect(value)}
        className={`mt-0.5 h-3.5 w-3.5 accent-coda-accentText ${FOCUS_RING}`}
      />
      <span className="min-w-0">
        <span className="block font-medium text-coda-text">{title}</span>
        <span className="block text-coda-textMuted">{description}</span>
      </span>
    </label>
  );
}

export function SpotifyPanel() {
  const t = useT();
  const rich = useRich();
  const connected = useSpotifyStore((s) => s.connected);
  const connecting = useSpotifyStore((s) => s.connecting);
  const importing = useSpotifyStore((s) => s.importing);
  const progress = useSpotifyStore((s) => s.progress);
  const message = useSpotifyStore((s) => s.message);
  const syncingPlaylists = useSpotifyStore((s) => s.syncingPlaylists);
  const playlistProgress = useSpotifyStore((s) => s.playlistProgress);
  const lastPlaylistSync = useSpotifyStore((s) => s.lastPlaylistSync);
  const syncPlaylists = useSpotifyStore((s) => s.syncPlaylists);
  const connect = useSpotifyStore((s) => s.connect);
  const disconnect = useSpotifyStore((s) => s.disconnect);
  const importLibrary = useSpotifyStore((s) => s.importLibrary);
  const dismissMessage = useSpotifyStore((s) => s.dismissMessage);
  const appSettings = useSpotifyStore((s) => s.appSettings);
  const setAppMode = useSpotifyStore((s) => s.setAppMode);
  const setOwnClientId = useSpotifyStore((s) => s.setOwnClientId);
  const busy = importing || syncingPlaylists;
  const failures = lastPlaylistSync?.failures ?? [];
  const builtIn = hasBuiltInClientId();
  const activeClientId = getActiveClientId(appSettings);
  const ownIdInvalid =
    appSettings.mode === 'own' && appSettings.ownClientId !== '' && !isValidClientId(appSettings.ownClientId);

  return (
    <div className="mt-3 space-y-3">
      <ServiceNotice saves={t('spotify.notice.saves')} playback={t('spotify.notice.playback')} playsInCoda />
      {/* Die Spotify-App ist immer sichtbar; geändert wird sie nur ohne laufende Verbindung. */}
      <fieldset className="space-y-2" disabled={connected}>
          <legend className="mb-1 text-xs font-medium text-coda-text">{t(builtIn ? 'spotify.mode.legend' : 'spotify.mode.own.title')}</legend>
          {connected ? (
            <p className="text-xs text-coda-textMuted">
              {t(builtIn ? 'spotify.mode.lockedHint' : 'spotify.own.lockedHint')}
            </p>
          ) : null}
          {/* Ohne eingebundene Client-ID (alle veröffentlichten Versionen) gibt es nichts auszuwählen. */}
          {builtIn ? (
            <>
              <AppModeOption
                value="coda"
                checked={appSettings.mode === 'coda'}
                disabled={false}
                title={t('spotify.mode.coda.title')}
                description={t('spotify.mode.coda.desc')}
                onSelect={setAppMode}
              />
              <AppModeOption
                value="own"
                checked={appSettings.mode === 'own'}
                disabled={false}
                title={t('spotify.mode.own.title')}
                description={t('spotify.mode.own.desc')}
                onSelect={setAppMode}
              />
            </>
          ) : null}
          {appSettings.mode === 'own' ? (
            <div className={`space-y-2 ${builtIn ? 'ml-6' : ''}`}>
              {connected ? null : (
                <SetupGuide
                  portalUrl={SPOTIFY_PORTAL_URL}
                  portalLabel={t('spotify.setup.portal')}
                  createStep={t('spotify.setup.create')}
                  redirectUri={suggestedRedirectUri()}
                  permissionsStep={t('spotify.setup.apis')}
                />
              )}
              <label htmlFor="spotify-own-client-id" className="block text-xs text-coda-textMuted">
                {t('spotify.own.label')}
              </label>
              <input
                id="spotify-own-client-id"
                type="text"
                value={appSettings.ownClientId}
                onChange={(event) => setOwnClientId(event.target.value)}
                disabled={connected}
                placeholder={t('spotify.own.placeholder')}
                spellCheck={false}
                autoComplete="off"
                aria-invalid={ownIdInvalid}
                aria-describedby={ownIdInvalid ? 'spotify-own-hint' : undefined}
                className={`w-full max-w-md rounded-lg border bg-coda-base px-3 py-2 font-mono text-xs text-coda-text ${
                  ownIdInvalid ? 'border-coda-danger' : 'border-coda-border'
                } ${FOCUS_RING}`}
              />
              {ownIdInvalid ? (
                <p id="spotify-own-hint" className="text-xs text-coda-danger">
                  {t('spotify.own.invalid')}
                </p>
              ) : null}
            </div>
          ) : null}
      </fieldset>

      {activeClientId && isLocalhostOrigin() ? (
        <p role="alert" className="rounded-lg border border-coda-border bg-coda-base p-3 text-xs text-coda-danger">
          {rich('spotify.localhostWarning', {
            url: <code className="text-coda-text">http://127.0.0.1:{window.location.port}</code>,
          })}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {connected ? (
          <>
            <button type="button" onClick={() => void importLibrary()} disabled={busy} className={SECONDARY_BUTTON}>
              {importing ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {progress ? `${progress.loaded} / ${progress.total}` : t('common.loading')}
                </span>
              ) : (
                t('spotify.import')
              )}
            </button>
            <button
              type="button"
              onClick={() => void syncPlaylists()}
              disabled={busy}
              className={SECONDARY_BUTTON}
            >
              {syncingPlaylists ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {playlistProgress && playlistProgress.total > 0
                    ? `${playlistProgress.done} / ${playlistProgress.total}`
                    : t('common.loading')}
                </span>
              ) : (
                t('spotify.sync')
              )}
            </button>
            <button type="button" onClick={disconnect} disabled={busy} className={SECONDARY_BUTTON}>
              {t('spotify.disconnect')}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void connect()}
            disabled={!activeClientId || isLocalhostOrigin()}
            aria-label={t('spotify.connectAria')}
            className={PRIMARY_BUTTON}
          >
            {t('common.connect')}
          </button>
        )}
      </div>

      {connecting && !connected ? (
        <p role="status" className="text-xs text-coda-textMuted">
          {t('auth.waitingBrowser')}
        </p>
      ) : null}

      {message ? (
        <p
          role={message.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-2 rounded-lg border border-coda-border bg-coda-base px-3 py-2 text-xs ${
            message.kind === 'error' ? 'text-coda-danger' : 'text-coda-text'
          }`}
        >
          <span className="min-w-0 break-words">{message.text}</span>
          <Tooltip label={t('common.closeMessage')} align="end" placement="bottom" className="inline-flex shrink-0">
            <button
              type="button"
              onClick={dismissMessage}
              aria-label={t('common.closeMessage')}
              className={`shrink-0 rounded text-coda-textMuted hover:text-coda-text ${FOCUS_RING}`}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
        </p>
      ) : null}

      {failures.length > 0 ? <SyncNotes failures={failures} /> : null}
    </div>
  );
}
