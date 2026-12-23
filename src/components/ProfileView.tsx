import { UserRound } from 'lucide-react';
import { LOCALES } from '../i18n';
import type { Locale } from '../i18n';
import { useT } from '../i18n/react';
import { MAX_DISPLAY_NAME_LENGTH, profileInitials } from '../profile/profile';
import { selectDisplayName, useProfileStore } from '../profile/useProfileStore';
import { START_VIEWS } from '../profile/profile';
import type { StartView } from '../profile/profile';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const START_VIEW_LABEL_KEYS = {
  discover: 'nav.discover',
  library: 'nav.library',
  artists: 'nav.artists',
  playlists: 'nav.playlists',
} as const satisfies Record<StartView, string>;
const LANGUAGE_LABEL_KEYS = { de: 'profile.language.de', en: 'profile.language.en' } as const satisfies Record<
  Locale,
  string
>;

/** Avatar-Kreis in der Akzentfarbe: Initialen des Anzeigenamens, ohne Namen ein Personen-Symbol. */
export function ProfileAvatar({
  name,
  className = 'h-16 w-16 text-xl',
  testId = 'profile-avatar',
  decorative = false,
}: {
  name: string;
  className?: string;
  testId?: string;
  /** Nur zur Zierde (der Name steht daneben): für Hilfstechnik verborgen. */
  decorative?: boolean;
}) {
  const initials = profileInitials(name);
  return (
    <span
      data-testid={testId}
      aria-hidden={decorative ? true : undefined}
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-coda-accent font-semibold text-coda-onAccent ${className}`}
    >
      {initials ? initials : <UserRound className="h-1/2 w-1/2" aria-hidden="true" />}
    </span>
  );
}

/**
 * Profil im Einstellungs-Overlay: Anzeigename und Sprache. Die übrigen Bereiche (Darstellung, Musikquellen, Daten)
 * stehen in eigenen Seiten des Overlays (`SettingsOverlay`).
 */
export function ProfilePane() {
  const t = useT();
  const rawName = useProfileStore((s) => s.displayName);
  const displayName = useProfileStore(selectDisplayName);
  const locale = useProfileStore((s) => s.locale);
  const setDisplayName = useProfileStore((s) => s.setDisplayName);
  const setLocale = useProfileStore((s) => s.setLocale);
  const startView = useProfileStore((s) => s.startView);
  const setStartView = useProfileStore((s) => s.setStartView);

  return (
    <div className="space-y-8">
      <section aria-labelledby="profile-name-heading" className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <ProfileAvatar name={displayName} />
        <div className="min-w-0 flex-1">
          <h3 id="profile-name-heading" className="text-lg font-semibold tracking-tight text-coda-text">
            {t('profile.section.profile')}
          </h3>
          <label htmlFor="profile-display-name" className="mb-1 mt-2 block text-sm text-coda-textMuted">
            {t('profile.name.label')}
          </label>
          <input
            id="profile-display-name"
            type="text"
            value={rawName}
            onChange={(event) => setDisplayName(event.target.value)}
            onBlur={() => setDisplayName(displayName)}
            placeholder={t('profile.name.placeholder')}
            maxLength={MAX_DISPLAY_NAME_LENGTH}
            autoComplete="off"
            className="w-full rounded-lg border border-coda-border bg-coda-surface px-3 py-2 text-sm text-coda-text placeholder:text-coda-textMuted focus:border-coda-accentText focus:outline-none focus-visible:ring-1 focus-visible:ring-coda-accentText sm:max-w-xs"
          />
          <p className="mt-1 text-xs text-coda-textMuted">{t('profile.name.hint')}</p>
        </div>
      </section>

      <section aria-labelledby="profile-language-heading" className="space-y-2">
        <h3 id="profile-language-heading" className="text-lg font-semibold tracking-tight text-coda-text">
          {t('profile.section.language')}
        </h3>
        <div role="group" aria-label={t('profile.language.label')} className="flex flex-wrap gap-2">
          {LOCALES.map((code) => {
            const active = code === locale;
            return (
              <button
                key={code}
                type="button"
                lang={code}
                aria-pressed={active}
                onClick={() => setLocale(code)}
                className={`rounded-full border px-3 py-1 text-sm transition-colors ${FOCUS_RING} ${
                  active
                    ? 'border-coda-accentText bg-coda-accent font-medium text-coda-onAccent'
                    : 'border-coda-border text-coda-textMuted hover:text-coda-text'
                }`}
              >
                {t(LANGUAGE_LABEL_KEYS[code])}
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="profile-start-heading" className="space-y-2">
        <h3 id="profile-start-heading" className="text-lg font-semibold tracking-tight text-coda-text">
          {t('profile.startView')}
        </h3>
        <p className="text-sm text-coda-textMuted">{t('profile.startView.hint')}</p>
        <div role="group" aria-label={t('profile.startView')} className="flex flex-wrap gap-2">
          {START_VIEWS.map((view) => {
            const active = view === startView;
            return (
              <button
                key={view}
                type="button"
                aria-pressed={active}
                onClick={() => setStartView(view)}
                className={`rounded-full border px-3 py-1 text-sm transition-colors ${FOCUS_RING} ${
                  active
                    ? 'border-coda-accentText bg-coda-accent font-medium text-coda-onAccent'
                    : 'border-coda-border text-coda-textMuted hover:text-coda-text'
                }`}
              >
                {t(START_VIEW_LABEL_KEYS[view])}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
