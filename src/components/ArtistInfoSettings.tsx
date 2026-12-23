import { DEFAULT_TEXT_SOURCES } from '../utils/artistInfo';
import type { DefaultTextSource } from '../utils/artistInfo';
import { useT } from '../i18n/react';
import { useProfileStore } from '../profile/useProfileStore';
import { CollapsibleSection } from './CollapsibleSection';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';

/**
 * Profil, Bereich "Künstlerinfos" als aufklappbarer Abschnitt (zugeklappt: Titel und Kurzstatus, z. B. "Standardquelle:
 * Wikipedia"). Inhalt: Künstlerinfos an/aus, Standardquelle für den Text auf Künstlerseiten (Wikipedia, Wikidata,
 * MusicBrainz oder keine; mit Lizenz und den Diensten, die bei der Wahl angefragt werden) und Spotify als Quelle für Bild
 * und Genres. Spotify ist keine Textquelle: Es liefert keine Biografie.
 */
export function ArtistInfoSettings({ flat = false }: { flat?: boolean } = {}) {
  const t = useT();
  const enabled = useProfileStore((s) => s.artistInfo);
  const spotify = useProfileStore((s) => s.artistInfoSpotify);
  const source = useProfileStore((s) => s.artistInfoSource);
  const setEnabled = useProfileStore((s) => s.setArtistInfo);
  const setSpotify = useProfileStore((s) => s.setArtistInfoSpotify);
  const setSource = useProfileStore((s) => s.setArtistInfoSource);
  const checkbox = `h-4 w-4 shrink-0 cursor-pointer accent-coda-accentText ${FOCUS_RING}`;

  return (
    <CollapsibleSection flat={flat}
      id="profile-enrich"
      title={t('profile.enrich.heading')}
      summary={
        enabled ? t('profile.enrich.summaryOn', { source: t(`profile.enrich.source.${source}`) }) : t('profile.enrich.summaryOff')
      }
      description={t('profile.enrich.note')}
    >
      <label className="flex cursor-pointer items-center gap-3">
        <input type="checkbox" className={checkbox} checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        <span className="text-sm text-coda-text">{t('profile.enrich.toggle')}</span>
      </label>

      <fieldset disabled={!enabled} className="max-w-2xl min-w-0 border-0 p-0 disabled:opacity-50">
        <legend className="text-sm font-medium text-coda-text">{t('profile.enrich.sourceLegend')}</legend>
        <div className="mt-2 space-y-2">
          {DEFAULT_TEXT_SOURCES.map((option: DefaultTextSource) => (
            <label
              key={option}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
                source === option ? 'border-coda-accentText bg-coda-surface' : 'border-coda-border hover:border-coda-textMuted'
              }`}
            >
              <input
                type="radio"
                name="artist-info-source"
                value={option}
                checked={source === option}
                onChange={() => setSource(option)}
                className={`mt-1 h-4 w-4 shrink-0 accent-coda-accentText ${FOCUS_RING}`}
              />
              <span className="min-w-0 text-sm">
                <span className="block font-medium text-coda-text">
                  {t(`profile.enrich.source.${option}`)}
                </span>
                <span className="block text-coda-textMuted">{t(`profile.enrich.source.${option}.desc`)}</span>
                <span className="block text-xs text-coda-textMuted">{t(`profile.enrich.license.${option}`)}</span>
                <span className="block text-xs text-coda-textMuted">{t(`profile.enrich.requests.${option}`)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset disabled={!enabled} className="max-w-2xl min-w-0 border-0 p-0 disabled:opacity-50">
        <legend className="text-sm font-medium text-coda-text">{t('profile.enrich.imageLegend')}</legend>
        <label className="mt-2 flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            className={`mt-1 ${checkbox}`}
            checked={spotify}
            onChange={(event) => setSpotify(event.target.checked)}
          />
          <span>
            <span className="block text-sm text-coda-text">{t('profile.enrich.spotify')}</span>
            <span className="block text-xs text-coda-textMuted">{t('profile.enrich.spotifyHint')}</span>
          </span>
        </label>
      </fieldset>
      <p className="max-w-2xl text-sm text-coda-textMuted">{t('profile.enrich.spotifyNote')}</p>
    </CollapsibleSection>
  );
}
