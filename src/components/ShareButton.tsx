import { Share } from 'lucide-react';
import { useT } from '../i18n/react';
import type { TranslationKey } from '../i18n';
import { t as translate } from '../i18n';
import { announce } from '../store/useNoticeStore';
import { anchorOf, shareText } from '../utils/share';
import { ROW_ICON_BUTTON } from './LikeButton';
import { Tooltip } from './Tooltip';

/**
 * Teilt `text` am Element `anchor` und meldet das Ergebnis: Zwischenablage -> "In die Zwischenablage kopiert",
 * Fehlschlag -> "Teilen ist nicht möglich." Das Menü des Systems braucht keine Meldung.
 */
export async function shareWithNotice(text: string, anchor: Element | null | undefined): Promise<void> {
  const outcome = await shareText(text, anchorOf(anchor));
  if (outcome === 'copied') {
    announce(translate('share.copied'));
  } else if (outcome === 'failed') {
    announce(translate('share.failed'));
  }
}

export interface ShareButtonProps {
  text: string;
  /** Schlüssel des zugänglichen Namens (mit `params`), z. B. `share.trackAria`. */
  ariaKey: Extract<TranslationKey, 'share.trackAria' | 'share.albumAria' | 'share.artistAria' | 'share.playlistAria' | 'share.label'>;
  params?: Record<string, string>;
  className?: string;
  align?: 'start' | 'center' | 'end';
}

/** Symbolknopf "Teilen". */
export function ShareButton({ text, ariaKey, params, className, align = 'end' }: ShareButtonProps) {
  const t = useT();
  return (
    <Tooltip label={t('share.label')} align={align}>
      <button
        type="button"
        aria-label={t(ariaKey, params)}
        onClick={(event) => {
          event.stopPropagation();
          void shareWithNotice(text, event.currentTarget);
        }}
        className={className ?? `${ROW_ICON_BUTTON} text-coda-textMuted hover:text-coda-text`}
      >
        <Share className="h-4 w-4" aria-hidden="true" />
      </button>
    </Tooltip>
  );
}
