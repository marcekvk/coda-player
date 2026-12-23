import { useMemo } from 'react';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { commonsFilePageUrl, commonsImageUrl } from '../enrich/artistLookup';
import { artistSourcesOf, pickArtistImage } from '../enrich/artistSources';
import { effectiveFetchSource, resolveArtistText, textResultsFromEnrichment } from '../enrich/artistText';
import { useArtistInfo } from '../enrich/useArtistInfo';
import { useSourceFilter } from '../hooks/useSourceFilter';
import { useLocale, useT } from '../i18n/react';
import { useProfileStore } from '../profile/useProfileStore';
import { useCodaStore } from '../store/useCodaStore';
import { compareAlbumGroups } from '../utils/albums';
import { artistAlbums, groupTracksByArtistCached } from '../utils/artists';
import { artistRecordAlbums, recordArtistName } from '../utils/recordAlbums';
import { shareArtistText } from '../utils/shareText';
import { filterTracksBySource } from '../utils/sourceFilters';
import { AlbumCard } from './AlbumCard';
import { useAlbumDetail } from './AlbumDetail';
import { ArtistAvatar } from './ArtistAvatar';
import { ArtistBioSection } from './ArtistBioSection';
import { ShareButton } from './ShareButton';
import { HorizontalRow, HorizontalRowItem } from './HorizontalRow';
import { SourceFilterChips } from './SourceFilterChips';
import { SourceFilterEmpty } from './SourceFilterNotice';
import { TrackTable } from './TrackTable';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const MAX_GENRES = 6;
const LINK = `inline-flex items-center gap-1 rounded text-coda-accentText underline-offset-2 hover:underline ${FOCUS_RING}`;

export interface ArtistPageProps {
  artistKey: string;
  onBack: () => void;
}

/**
 * Künstlerseite: Kopf (Name, Anzahl, Bild, Genres), Künstlertext (Quelle wählbar, eigener Text), Alben als Kacheln und Titel als
 * Liste. Bild und Genres folgen dem Dienst des Künstlers (siehe enrich/artistSources.ts): bei Spotify-Künstlern
 * mit verbundener Sitzung von Spotify, sonst das Bild aus Wikidata/Commons (wenn die Textquelle Wikipedia
 * oder Wikidata ist). Der Text kommt aus der gewählten Quelle (Profil bzw. je Künstler, siehe enrich/artistText.ts)
 * oder ist ein eigener Text. Ohne Netz oder bei Fehlern bleibt alles außer den Infos nutzbar.
 */
export function ArtistPage({ artistKey, onBack }: ArtistPageProps) {
  const t = useT();
  const locale = useLocale();
  const tracks = useCodaStore((s) => s.tracks);
  const albumDetail = useAlbumDetail();
  const records = useCodaStore((s) => s.records);
  const { effective: sourceFilter } = useSourceFilter();
  // Platten ohne Titel ("Nur Platte") des Künstlers erscheinen wie seine Alben (Platten haben keine Quelle: nur bei "Alle").
  const recordAlbums = useMemo(() => artistRecordAlbums(records, tracks, artistKey), [records, tracks, artistKey]);
  const shownRecordAlbums = useMemo(() => (sourceFilter === 'all' ? recordAlbums : []), [sourceFilter, recordAlbums]);
  const artist = useMemo(() => {
    const fromTracks = groupTracksByArtistCached(tracks).find((group) => group.key === artistKey);
    if (fromTracks) {
      return { ...fromTracks, albumCount: fromTracks.albumCount + recordAlbums.length };
    }
    // Ein Künstler, den nur die Plattensammlung kennt: Seite ohne Titel, mit seinen Platten als Alben.
    const name = recordArtistName(records, artistKey);
    return name === undefined
      ? null
      : { key: artistKey, name, tracks: [], trackCount: 0, albumCount: recordAlbums.length, isUnknown: false };
  }, [tracks, records, artistKey, recordAlbums]);
  // Quellenfilter: Alben und Titel des Künstlers; ein Album zählt, wenn mindestens ein Titel der Quelle passt.
  const visibleTracks = useMemo(
    () => (artist ? filterTracksBySource(artist.tracks, sourceFilter) : []),
    [artist, sourceFilter],
  );
  const albums = useMemo(
    () =>
      shownRecordAlbums.length === 0
        ? artistAlbums({ tracks: visibleTracks })
        : [...artistAlbums({ tracks: visibleTracks }), ...shownRecordAlbums].sort(compareAlbumGroups),
    [visibleTracks, shownRecordAlbums],
  );
  // Der unbekannte Künstler wird nicht nachgeschlagen.
  const artistSources = useMemo(() => artistSourcesOf(artist?.tracks ?? []), [artist]);
  const override = useCodaStore((s) => s.artistInfo[artistKey]);
  // Eigenes Bild (Adresse) hat Vorrang vor dem abgerufenen Bild.
  const edit = useCodaStore((s) => s.artistEdits[artistKey]);
  const infoEnabled = useProfileStore((s) => s.artistInfo);
  const defaultSource = useProfileStore((s) => s.artistInfoSource);
  // Welche Quelle abgefragt wird, folgt der Wahl für diesen Künstler, sonst dem Profil; bei eigenem Text oder
  // "keine" läuft keine Textabfrage (nur Spotify für Bild und Genres, falls verbunden).
  const fetchSource = effectiveFetchSource(override, defaultSource);
  const info = useArtistInfo(artist && !artist.isUnknown ? artist.name : null, artistSources, fetchSource);
  const resolved = resolveArtistText(override, defaultSource, textResultsFromEnrichment(info, fetchSource, locale));

  const backButton = (
    <button
      type="button"
      onClick={onBack}
      className={`inline-flex items-center gap-1.5 rounded text-sm text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {t('common.back')}
    </button>
  );

  if (!artist) {
    return (
      <section className="space-y-6">
        {backButton}
        <p className="text-center text-sm text-coda-textMuted">{t('artists.none')}</p>
      </section>
    );
  }

  const found = info.status === 'found' ? info.info : null;
  const image = found
    ? pickArtistImage(info.plan.image, {
        spotifyUrl: found.spotify?.imageUrl,
        commonsUrl: found.imageFile ? commonsImageUrl(found.imageFile) : undefined,
      })
    : null;
  const genres = found?.spotify?.genres ?? [];
  const avatarUrl = edit?.imageUrl ?? image?.url;

  return (
    <section aria-label={t('artist.page', { name: artist.name })} className="space-y-10">
      <div className="space-y-5">
        {backButton}
        <header className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <ArtistAvatar name={artist.isUnknown ? '' : artist.name} imageUrl={avatarUrl} className="h-28 w-28 text-3xl sm:h-36 sm:w-36" />
          <div className="min-w-0">
            <div className="flex items-start gap-2">
              <h2 className="min-w-0 break-words text-3xl font-semibold tracking-tight text-coda-text">{artist.name}</h2>
              {artist.isUnknown ? null : (
                <ShareButton
                  text={shareArtistText(artist.name)}
                  ariaKey="share.artistAria"
                  params={{ name: artist.name }}
                  align="start"
                  className={`mt-1.5 rounded p-1.5 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
                />
              )}
            </div>
            <p className="mt-1.5 text-sm text-coda-textMuted">
              {t('artist.meta', {
                albums: t('count.albums', { count: artist.albumCount }),
                tracks: t('count.tracks', { count: artist.trackCount }),
              })}
            </p>
            {genres.length > 0 ? (
              <ul aria-label={t('artist.genres')} className="mt-2 flex flex-wrap gap-1.5">
                {genres.slice(0, MAX_GENRES).map((genre) => (
                  <li
                    key={genre}
                    className="max-w-full break-words rounded-full border border-coda-border px-2.5 py-0.5 text-xs text-coda-textMuted"
                  >
                    {genre}
                  </li>
                ))}
              </ul>
            ) : null}
            {image?.provider === 'wikipedia' && found?.imageFile && !edit?.imageUrl ? (
              <p className="mt-2 text-xs text-coda-textMuted">
                <a
                  href={commonsFilePageUrl(found.imageFile)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={LINK}
                >
                  {t('artist.bio.image')}
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </p>
            ) : null}
            {image?.provider === 'spotify' && !edit?.imageUrl ? (
              <p className="mt-2 text-xs text-coda-textMuted">{t('artist.bio.imageSpotify')}</p>
            ) : null}
          </div>
        </header>

        {artist.isUnknown ? null : (
          <ArtistBioSection
            artistKey={artist.key}
            resolved={resolved}
            onRetry={info.retry}
            infoOff={!infoEnabled && resolved.status !== 'text'}
          />
        )}
      </div>

      <SourceFilterChips className="" />

      {sourceFilter !== 'all' && visibleTracks.length === 0 ? (
        <SourceFilterEmpty filter={sourceFilter} className="mt-0" />
      ) : (
        <>
          <HorizontalRow
            title={t('artist.albums')}
            listLabel={t('artist.albums')}
            empty={albums.length === 0 ? <p className="text-sm text-coda-textMuted">{t('artist.noAlbums')}</p> : undefined}
          >
            {albums.map((group) => (
              <HorizontalRowItem key={group.key}>
                <AlbumCard group={group} onOpen={(trigger) => albumDetail.open(group.key, trigger)} />
              </HorizontalRowItem>
            ))}
          </HorizontalRow>

          {artist.tracks.length > 0 ? (
            <TrackTable tracks={visibleTracks} title={t('artist.tracks')} section hideFilter />
          ) : null}
        </>
      )}
    </section>
  );
}
