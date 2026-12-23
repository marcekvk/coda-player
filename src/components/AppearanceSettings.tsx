import { Monitor, Moon, Sun } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useT } from '../i18n/react';
import type { TranslationKey } from '../i18n';
import { useProfileStore } from '../profile/useProfileStore';
import { APP_ICON_CHOICES, LOGO_SRC } from '../theme/appIcon';
import type { AppIconChoice } from '../theme/appIcon';
import { THEME_CHOICES } from '../theme/theme';
import type { ThemeChoice } from '../theme/theme';
import { useTheme } from '../theme/useTheme';
import { CollapsibleSection } from './CollapsibleSection';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

const THEME_OPTIONS: Record<ThemeChoice, { icon: LucideIcon; label: TranslationKey }> = {
  system: { icon: Monitor, label: 'theme.system' },
  light: { icon: Sun, label: 'theme.light' },
  dark: { icon: Moon, label: 'theme.dark' },
};

const ICON_LABELS: Record<AppIconChoice, { label: TranslationKey; desc: TranslationKey }> = {
  auto: { label: 'appearance.icon.auto', desc: 'appearance.icon.auto.desc' },
  dark: { label: 'appearance.icon.dark', desc: 'appearance.icon.dark.desc' },
  light: { label: 'appearance.icon.light', desc: 'appearance.icon.light.desc' },
};

/** Kleine Vorschau einer Logo-Variante (dekorativ: der Name steht daneben). */
function LogoPreview({ variant }: { variant: 'dark' | 'light' }) {
  return (
    <img
      src={LOGO_SRC[variant]}
      alt=""
      aria-hidden="true"
      data-testid={`app-icon-preview-${variant}`}
      width={32}
      height={32}
      className="h-8 w-8 shrink-0 rounded-md ring-1 ring-coda-text/10"
    />
  );
}

/**
 * Profil, Bereich "Erscheinungsbild" (zugeklappt: Kurzstatus, z. B. "Dunkel · App-Icon: Automatisch"): Farbschema
 * (Systemfarben, Hell, Dunkel; dieselbe Wahl wie der Schalter in der Kopfzeile) und App-Icon (Automatisch = folgt dem
 * Erscheinungsbild, Dunkel, Hell) mit kleinen Vorschauen beider Logos. Die Icon-Wahl liegt im Profil-Store (`appIcon`) und
 * gilt für das Logo in der Oberfläche und, in der Mac-App, für das Dock-Symbol (`useApplyAppIcon`).
 */
export function AppearanceSettings({ flat = false }: { flat?: boolean } = {}) {
  const t = useT();
  const { choice: theme, setChoice: setTheme } = useTheme();
  const appIcon = useProfileStore((s) => s.appIcon);
  const setAppIcon = useProfileStore((s) => s.setAppIcon);

  return (
    <CollapsibleSection flat={flat}
      id="appearance"
      title={t('appearance.heading')}
      summary={t('appearance.summary', { theme: t(THEME_OPTIONS[theme].label), icon: t(ICON_LABELS[appIcon].label) })}
      description={t('appearance.description')}
    >
      <div role="group" aria-label={t('appearance.theme.legend')} className="flex flex-wrap gap-2">
        {THEME_CHOICES.map((option) => {
          const { icon: Icon, label } = THEME_OPTIONS[option];
          const active = option === theme;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              onClick={() => setTheme(option)}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm transition-colors ${FOCUS_RING} ${
                active
                  ? 'border-coda-accentText bg-coda-accent font-medium text-coda-onAccent'
                  : 'border-coda-border text-coda-textMuted hover:text-coda-text'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {t(label)}
            </button>
          );
        })}
      </div>

      <fieldset className="min-w-0 max-w-2xl border-0 p-0">
        <legend className="text-sm font-medium text-coda-text">{t('appearance.icon.legend')}</legend>
        <p className="mt-1 text-xs text-coda-textMuted">{t('appearance.icon.hint')}</p>
        <div className="mt-2 space-y-2">
          {APP_ICON_CHOICES.map((option) => (
            <label
              key={option}
              className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors ${
                appIcon === option ? 'border-coda-accentText bg-coda-surface' : 'border-coda-border hover:border-coda-textMuted'
              }`}
            >
              <input
                type="radio"
                name="app-icon"
                value={option}
                checked={appIcon === option}
                onChange={() => setAppIcon(option)}
                className={`h-4 w-4 shrink-0 accent-coda-accentText ${FOCUS_RING}`}
              />
              <span className="flex shrink-0 gap-1">
                {option !== 'light' ? <LogoPreview variant="dark" /> : null}
                {option !== 'dark' ? <LogoPreview variant="light" /> : null}
              </span>
              <span className="min-w-0 text-sm">
                <span className="block font-medium text-coda-text">{t(ICON_LABELS[option].label)}</span>
                <span className="block text-coda-textMuted">{t(ICON_LABELS[option].desc)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </CollapsibleSection>
  );
}
