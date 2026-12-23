import { Monitor, Moon, Sun } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useT } from '../i18n/react';
import type { TranslationKey } from '../i18n';
import { nextThemeChoice } from '../theme/theme';
import type { ThemeChoice } from '../theme/theme';
import { useTheme } from '../theme/useTheme';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

const OPTIONS: Record<ThemeChoice, { icon: LucideIcon; label: TranslationKey }> = {
  system: { icon: Monitor, label: 'theme.system' },
  light: { icon: Sun, label: 'theme.light' },
  dark: { icon: Moon, label: 'theme.dark' },
};

/**
 * Ein Icon-Knopf für das Erscheinungsbild: zeigt das Symbol des aktuellen Zustands (Mond = Dunkel,
 * Sonne = Hell, Monitor = System); ein Klick schaltet weiter: Dunkel → Hell → System → Dunkel.
 * Die Wahl wird im Profil gespeichert.
 */
export function ThemeToggle() {
  const t = useT();
  const { choice, setChoice } = useTheme();
  const { icon: Icon, label } = OPTIONS[choice];
  const current = t(label);

  return (
    <Tooltip label={t('theme.tooltip', { current })} placement="bottom" align="end">
      <button
        type="button"
        aria-label={t('theme.aria', { current })}
        onClick={() => setChoice(nextThemeChoice(choice))}
        className={`flex h-9 w-9 items-center justify-center rounded-full border border-coda-border text-coda-textMuted transition-colors duration-150 hover:text-coda-text ${FOCUS_RING}`}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </button>
    </Tooltip>
  );
}
