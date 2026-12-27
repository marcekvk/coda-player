import { ExternalLink, Loader2, X } from 'lucide-react';
import { t as translateNow } from '../i18n';
import { useT } from '../i18n/react';
import { getActiveTidalClientId, isValidTidalClientId } from '../tidal/clientId';
import { TIDAL_PORTAL_URL, TIDAL_RULES_URL, suggestedTidalRedirectUri } from '../tidal/config';
import { useTidalStore } from '../tidal/useTidalStore';
import { ServiceNotice, SetupGuide } from './ServiceSetup';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const PRIMARY_BUTTON = `rounded-lg bg-coda-accent px-4 py-2 text-sm font-medium text-coda-onAccent transition-colors hover:bg-coda-accentHover disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-coda-accent ${FOCUS_RING}`;
const SECONDARY_BUTTON = `rounded-lg border border-coda-border px-4 py-2 text-sm text-coda-text transition-colors hover:bg-coda-base disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`;

/** Status der Tidal-Quelle. Eine bestehende Verbindung läuft mit der Client-ID weiter, mit der sie angelegt wurde. */
export function tidalStatusText(connected: boolean, clientId: string = getActiveTidalClientId()): string {
  if (connected) {
    return translateNow('tidal.status.connected');
  }
  return translateNow(clientId ? 'sources.notConnected' : 'tidal.status.notSetUp');
}

/** Tidal: eigene Client-ID eintragen, verbinden bzw. trennen, Titel und Alben importieren, Playlists synchronisieren. */
export function TidalPanel() {
  const t = useT();
  const connected = useTidalStore((s) => s.connected);
  const connecting = useTidalStore((s) => s.connecting);
  const importing = useTidalStore((s) => s.importing);
  const progress = useTidalStore((s) => s.progress);
  const message = useTidalStore((s) => s.message);
  const syncingPlaylists = useTidalStore((s) => s.syncingPlaylists);
  const playlistProgress = useTidalStore((s) => s.playlistProgress);
  const connect = useTidalStore((s) => s.connect);
  const disconnect = useTidalStore((s) => s.disconnect);
  const importLibrary = useTidalStore((s) => s.importLibrary);
  const syncPlaylists = useTidalStore((s) => s.syncPlaylists);
  const dismissMessage = useTidalStore((s) => s.dismissMessage);
  const busy = importing || syncingPlaylists;
  const ownClientId = useTidalStore((s) => s.ownClientId);
  const setOwnClientId = useTidalStore((s) => s.setOwnClientId);
  const configured = getActiveTidalClientId(ownClientId) !== '';
  const ownIdInvalid = ownClientId !== '' && !isValidTidalClientId(ownClientId);

  return (
    <div className="mt-3 space-y-3">
      <ServiceNotice saves={t('tidal.notice.saves')} playback={t('tidal.notice.playback')} playsInCoda={false} />
      <fieldset className="space-y-2" disabled={connected}>
        <legend className="mb-1 text-xs font-medium text-coda-text">{t('tidal.own.title')}</legend>
        {connected ? (
          <p className="text-xs text-coda-textMuted">{t('tidal.own.lockedHint')}</p>
        ) : (
          <SetupGuide
            portalUrl={TIDAL_PORTAL_URL}
            portalLabel={t('tidal.setup.portal')}
            createStep={t('tidal.setup.create')}
            redirectUri={suggestedTidalRedirectUri()}
            permissionsStep={t('tidal.setup.scopes')}
          />
        )}
        <label htmlFor="tidal-own-client-id" className="block text-xs text-coda-textMuted">
          {t('tidal.own.label')}
        </label>
        <input
          id="tidal-own-client-id"
          type="text"
          value={ownClientId}
          onChange={(event) => setOwnClientId(event.target.value)}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={ownIdInvalid}
          aria-describedby={ownIdInvalid ? 'tidal-own-hint' : undefined}
          className={`w-full max-w-md rounded-lg border bg-coda-base px-3 py-2 font-mono text-xs text-coda-text ${
            ownIdInvalid ? 'border-coda-danger' : 'border-coda-border'
          } ${FOCUS_RING}`}
        />
        {ownIdInvalid ? (
          <p id="tidal-own-hint" className="text-xs text-coda-danger">
            {t('tidal.own.invalid')}
          </p>
        ) : null}
      </fieldset>

      {/* Vor dem Verbinden lesbar und danach weiter zu finden: Die Regeln treffen den Nutzer, dem die Tidal-App gehört. */}
      <div role="note" data-testid="tidal-rules" className="max-w-prose space-y-1 rounded-lg border border-coda-border bg-coda-base p-3 text-xs text-coda-textMuted">
        <p className="font-medium text-coda-text">{t('tidal.rules.title')}</p>
        <p>{t('tidal.rules.body')}</p>
        <a
          href={TIDAL_RULES_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center gap-1 rounded text-coda-accentText underline-offset-2 hover:underline ${FOCUS_RING}`}
        >
          {t('tidal.rules.link')}
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      </div>

      <div className="flex flex-wrap gap-2">
        {connected ? (
          <>
            <button type="button" onClick={() => void importLibrary()} disabled={busy} className={SECONDARY_BUTTON}>
              {importing ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {progress ? `${progress.loaded}` : t('tidal.importing')}
                </span>
              ) : (
                t('tidal.importLibrary')
              )}
            </button>
            <button type="button" onClick={() => void syncPlaylists()} disabled={busy} className={SECONDARY_BUTTON}>
              {syncingPlaylists ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {playlistProgress && playlistProgress.total > 0
                    ? `${playlistProgress.done} / ${playlistProgress.total}`
                    : t('tidal.syncing')}
                </span>
              ) : (
                t('tidal.syncPlaylists')
              )}
            </button>
            <button type="button" onClick={disconnect} disabled={busy} className={SECONDARY_BUTTON}>
              {t('tidal.disconnect')}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void connect()}
            disabled={!configured}
            aria-label={t('tidal.connect')}
            className={PRIMARY_BUTTON}
          >
            {t('tidal.connect')}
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
    </div>
  );
}
