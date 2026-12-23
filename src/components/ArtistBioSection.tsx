import { useState } from 'react';
import { ExternalLink, Pencil } from 'lucide-react';
import type { ResolvedArtistText } from '../enrich/artistText';
import { useLocale, useT } from '../i18n/react';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { MAX_CUSTOM_TEXT_LENGTH } from '../utils/artistInfo';
import type { ArtistOverrideSource, AutoTextSource } from '../utils/artistInfo';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const LINK = `inline-flex items-center gap-1 rounded text-coda-accentText underline-offset-2 hover:underline ${FOCUS_RING}`;
const BUTTON = `rounded-lg border border-coda-border px-3 py-1.5 text-sm text-coda-text transition-colors hover:border-coda-textMuted disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
const CHOICES: readonly ArtistOverrideSource[] = ['default', 'wikipedia', 'wikidata', 'musicbrainz', 'custom'];
const READ_MORE_KEY = {
  wikipedia: 'artist.bio.readMore',
  wikidata: 'artist.bio.readMoreWikidata',
  musicbrainz: 'artist.bio.readMoreMusicBrainz',
} as const;

export interface ArtistBioSectionProps {
  /** Schlüssel des Künstlers (`normalizeArtistName`), unter dem die eigenen Angaben gespeichert werden. */
  artistKey: string;
  resolved: ResolvedArtistText;
  onRetry: () => void;
  /** Künstlerinfos sind im Profil ausgeschaltet und es gibt keinen eigenen Text: Hinweis statt Status. */
  infoOff?: boolean;
}

/**
 * Künstlertext auf der Künstlerseite: zeigt den aufgelösten Text mit Quelle und Lizenz und bietet "Info
 * bearbeiten" (Quelle für diesen Künstler wählen, eigener Text, eigene Bild-Adresse, Standard wiederherstellen).
 */
export function ArtistBioSection({ artistKey, resolved, onRetry, infoOff = false }: ArtistBioSectionProps) {
  const t = useT();
  const locale = useLocale();
  const [editing, setEditing] = useState(false);
  // Ohne Künstlerinfos (Profil) gilt nur der Hinweis; ein eigener Text bleibt sichtbar (`infoOff` ist dann false).
  const shown = infoOff ? null : resolved;

  const sourceName = (source: 'custom' | AutoTextSource) => t(`artist.bio.source.${source}`);
  const license = (source: AutoTextSource, lang: 'de' | 'en' | undefined) =>
    source === 'musicbrainz'
      ? t('artist.bio.license.musicbrainz')
      : t(source === 'wikipedia' ? 'artist.bio.license' : 'artist.bio.license.wikidata', {
          language: t(`artist.bio.lang.${lang ?? locale}`),
        });

  return (
    <section aria-labelledby="artist-bio-heading" aria-busy={resolved.status === 'loading'} className="max-w-3xl">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <h3 id="artist-bio-heading" className="text-xl font-semibold tracking-tight text-coda-text">
          {t('artist.bio.heading')}
        </h3>
        {editing ? null : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className={`inline-flex items-center gap-1.5 rounded text-sm text-coda-accentText hover:underline ${FOCUS_RING}`}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            {t('artist.bio.edit')}
          </button>
        )}
      </div>

      {editing ? (
        <ArtistInfoEditor artistKey={artistKey} onClose={() => setEditing(false)} />
      ) : (
        <>
          {infoOff ? <p className="mt-2 text-sm text-coda-textMuted">{t('artist.info.off')}</p> : null}
          {shown?.status === 'loading' ? (
            <p role="status" className="mt-2 text-sm text-coda-textMuted">
              {t('artist.bio.loading')}
            </p>
          ) : null}
          {shown?.status === 'error' ? (
            <p className="mt-2 flex flex-wrap items-center gap-x-3 text-sm text-coda-textMuted">
              <span role="status">{t('artist.bio.unavailable')}</span>
              <button type="button" onClick={onRetry} className={`rounded text-coda-accentText hover:underline ${FOCUS_RING}`}>
                {t('artist.bio.retry')}
              </button>
            </p>
          ) : null}
          {shown?.status === 'none' ? <p className="mt-2 text-sm text-coda-textMuted">{t('artist.bio.none')}</p> : null}
          {shown?.status === 'unavailable' ? (
            <div className="mt-2 space-y-1 text-sm text-coda-textMuted">
              <p>{t('artist.bio.none')}</p>
              <p role="status">{t('artist.bio.sourceUnavailable', { source: sourceName(shown.source) })}</p>
            </div>
          ) : null}
          {shown?.status === 'text' ? (
            <div className="mt-2 space-y-3">
              <p
                lang={shown.lang}
                className={`text-sm leading-relaxed text-coda-text ${shown.source === 'custom' ? 'whitespace-pre-line break-words' : ''}`}
              >
                {shown.text}
              </p>
              {shown.fallbackFrom ? (
                <p role="status" className="text-xs text-coda-textMuted">
                  {t('artist.bio.fallback', {
                    from: sourceName(shown.fallbackFrom),
                    source: sourceName(shown.source),
                  })}
                </p>
              ) : null}
              {shown.lang && shown.lang !== locale ? (
                <p className="text-xs text-coda-textMuted">{t('artist.bio.langFallback')}</p>
              ) : null}
              <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-coda-textMuted">
                <span>{t('artist.bio.sourceLabel', { source: sourceName(shown.source) })}</span>
                {shown.source !== 'custom' && shown.attribution ? (
                  <>
                    {shown.attribution.url ? (
                      <a href={shown.attribution.url} target="_blank" rel="noopener noreferrer" className={LINK}>
                        {t(READ_MORE_KEY[shown.source])}
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    ) : null}
                    <span>{license(shown.source, shown.attribution.lang)}</span>
                  </>
                ) : null}
              </p>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

/** Quelle und eigener Text eines Künstlers; Speichern schreibt in den Haupt-Store, Abbrechen verwirft den Entwurf. */
function ArtistInfoEditor({ artistKey, onClose }: { artistKey: string; onClose: () => void }) {
  const t = useT();
  const override = useCodaStore((s) => s.artistInfo[artistKey]);
  const edit = useCodaStore((s) => s.artistEdits[artistKey]);
  const setArtistInfo = useCodaStore((s) => s.setArtistInfo);
  const resetArtistInfo = useCodaStore((s) => s.resetArtistInfo);
  const setArtistEdit = useCodaStore((s) => s.setArtistEdit);
  const defaultSource = useProfileStore((s) => s.artistInfoSource);

  // Eigener Text ohne weitere Wahl (z. B. nach einem Import) gilt als Wahl "Eigener Text".
  const initialChoice: ArtistOverrideSource = override?.source ?? (override?.customText ? 'custom' : 'default');
  const [choice, setChoice] = useState<ArtistOverrideSource>(initialChoice);
  const [draft, setDraft] = useState(override?.customText ?? '');
  // Eigenes Bild (Adresse), unabhängig von der Textquelle; leer = das abgerufene Bild gilt.
  const [imageUrl, setImageUrl] = useState(edit?.imageUrl ?? '');
  const [imageError, setImageError] = useState(false);

  const canSave = choice !== 'custom' || draft.trim().length > 0;

  const choiceLabel = (option: ArtistOverrideSource): string => {
    if (option === 'default') {
      return defaultSource === 'none'
        ? t('artist.edit.defaultNone')
        : t('artist.edit.default', { source: t(`artist.bio.source.${defaultSource}`) });
    }
    return t(`artist.bio.source.${option}`);
  };

  const save = () => {
    if (!canSave) {
      return;
    }
    const url = imageUrl.trim();
    if (url !== '' && !/^https?:\/\//i.test(url)) {
      setImageError(true);
      return;
    }
    setArtistEdit(artistKey, url === '' ? null : { imageUrl: url });
    // Der Text bleibt bei einem Quellenwechsel gespeichert (inaktiv), nur "Standard wiederherstellen" löscht ihn.
    setArtistInfo(artistKey, choice === 'custom' ? { source: 'custom', customText: draft } : { source: choice });
    onClose();
  };

  return (
    <form
      aria-label={t('artist.edit.heading')}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      className="mt-3 space-y-4 rounded-lg border border-coda-border bg-coda-surface p-4"
    >
      <fieldset>
        <legend className="text-sm font-medium text-coda-text">{t('artist.edit.sourceLegend')}</legend>
        <div className="mt-2 flex flex-col gap-1.5">
          {CHOICES.map((option) => (
            <label key={option} className="flex cursor-pointer items-center gap-2 text-sm text-coda-text">
              <input
                type="radio"
                name={`artist-source-${artistKey}`}
                value={option}
                checked={choice === option}
                onChange={() => setChoice(option)}
                className={`h-4 w-4 accent-coda-accentText ${FOCUS_RING}`}
              />
              {choiceLabel(option)}
            </label>
          ))}
        </div>
      </fieldset>

      {choice === 'custom' ? (
        <div>
          <label htmlFor="artist-custom-text" className="mb-1 block text-sm text-coda-textMuted">
            {t('artist.edit.textLabel')}
          </label>
          <textarea
            id="artist-custom-text"
            value={draft}
            onChange={(event) => setDraft(event.target.value.slice(0, MAX_CUSTOM_TEXT_LENGTH))}
            maxLength={MAX_CUSTOM_TEXT_LENGTH}
            rows={6}
            className="w-full resize-y rounded-lg border border-coda-border bg-coda-bg px-3 py-2 text-sm text-coda-text focus:border-coda-accentText focus:outline-none focus-visible:ring-1 focus-visible:ring-coda-accentText"
          />
          <p className="mt-1 flex flex-wrap justify-between gap-x-4 text-xs text-coda-textMuted">
            <span>{t('artist.edit.hint')}</span>
            <span data-testid="artist-custom-counter" aria-live="polite">
              {t('artist.edit.counter', { count: draft.length, max: MAX_CUSTOM_TEXT_LENGTH })}
            </span>
          </p>
        </div>
      ) : null}

      <div>
        <label htmlFor="artist-image-url" className="mb-1 block text-sm text-coda-textMuted">
          {t('artist.edit.image')}
        </label>
        <input
          id="artist-image-url"
          type="url"
          value={imageUrl}
          onChange={(event) => {
            setImageUrl(event.target.value);
            setImageError(false);
          }}
          placeholder="https://…"
          aria-invalid={imageError}
          className="w-full rounded-lg border border-coda-border bg-coda-bg px-3 py-2 text-sm text-coda-text focus:border-coda-accentText focus:outline-none focus-visible:ring-1 focus-visible:ring-coda-accentText"
        />
        {imageError ? (
          <p role="alert" className="mt-1 text-xs text-coda-danger">
            {t('artist.edit.imageInvalid')}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={!canSave} className={`${BUTTON} bg-coda-accent text-coda-onAccent hover:border-coda-accentText`}>
          {t('artist.edit.save')}
        </button>
        <button type="button" onClick={onClose} className={BUTTON}>
          {t('artist.edit.cancel')}
        </button>
        <button
          type="button"
          disabled={!override && !edit}
          onClick={() => {
            // "Standard wiederherstellen": Quelle, eigener Text und eigenes Bild gehen zurück auf den Standard.
            resetArtistInfo(artistKey);
            setArtistEdit(artistKey, null);
            onClose();
          }}
          className={`${BUTTON} ml-auto`}
        >
          {t('artist.edit.reset')}
        </button>
      </div>
    </form>
  );
}
