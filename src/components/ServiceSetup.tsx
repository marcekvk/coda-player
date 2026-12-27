import { useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { useT } from '../i18n/react';
import { announce } from '../store/useNoticeStore';
import { copyToClipboard } from '../utils/share';

/** Bausteine der Seiten für Streaming-Dienste: was die Anbindung kann und wie man die eigene Entwickler-App anlegt. */

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

export interface ServiceNoticeProps {
  /** Was Coda von dem Dienst übernimmt. */
  saves: string;
  /** Wo und unter welcher Bedingung die Titel laufen. */
  playback: string;
  /** Coda spielt die Titel selbst ab; sonst öffnen sie sich beim Dienst. */
  playsInCoda: boolean;
}

/** Steht vor und nach dem Verbinden auf der Seite, damit klar ist, was man von der Anbindung erwarten kann. */
export function ServiceNotice({ saves, playback, playsInCoda }: ServiceNoticeProps) {
  const t = useT();
  const PlaybackIcon = playsInCoda ? Check : ExternalLink;
  return (
    <dl data-testid="service-notice" className="max-w-prose space-y-3 rounded-lg border border-coda-border bg-coda-base p-3 text-xs">
      <div className="flex items-start gap-2">
        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-coda-accentText" aria-hidden="true" />
        <div>
          <dt className="font-medium text-coda-text">{t('service.saves')}</dt>
          <dd className="text-coda-textMuted">{saves}</dd>
        </div>
      </div>
      <div className="flex items-start gap-2">
        <PlaybackIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-coda-accentText" aria-hidden="true" />
        <div>
          <dt className="font-medium text-coda-text">{t('service.playback')}</dt>
          <dd className="text-coda-textMuted">{playback}</dd>
        </div>
      </div>
    </dl>
  );
}

/** Wert zum Übernehmen ins Portal des Dienstes, mit Kopieren-Knopf. */
function CopyValue({ value, label }: { value: string; label: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const ok = await copyToClipboard(value);
    setCopied(ok);
    announce(t(ok ? 'share.copied' : 'service.copyFailed'));
  };
  const Icon = copied ? Check : Copy;
  return (
    <span className="mt-1 flex w-fit max-w-full items-center gap-2 rounded-lg border border-coda-border bg-coda-base px-2 py-1">
      <code className="min-w-0 select-all break-all text-coda-text">{value}</code>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={label}
        title={label}
        className={`shrink-0 rounded p-1 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </span>
  );
}

export interface SetupGuideProps {
  /** Adresse des Entwicklerportals. */
  portalUrl: string;
  portalLabel: string;
  createStep: string;
  redirectUri: string;
  permissionsStep: ReactNode;
}

/** Anleitung für die eigene Entwickler-App: Portal öffnen, Redirect-URI eintragen, Rechte setzen, Client-ID übernehmen. */
export function SetupGuide({ portalUrl, portalLabel, createStep, redirectUri, permissionsStep }: SetupGuideProps) {
  const t = useT();
  return (
    <div data-testid="setup-guide" className="max-w-prose space-y-2 text-xs text-coda-textMuted">
      <p>{t('service.setup.intro')}</p>
      <ol className="list-decimal space-y-2 pl-5">
        <li>
          {createStep}{' '}
          <a
            href={portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1 rounded text-coda-accentText underline-offset-2 hover:underline ${FOCUS_RING}`}
          >
            {portalLabel}
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </li>
        <li>
          {t('service.setup.redirect')}
          <CopyValue value={redirectUri} label={t('service.setup.copyRedirect')} />
        </li>
        <li>{permissionsStep}</li>
        <li>{t('service.setup.clientId')}</li>
      </ol>
    </div>
  );
}
