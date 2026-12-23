import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, ImageDown, Loader2, Square } from 'lucide-react';
import { enrichArtist } from '../enrich/artistEnrichment';
import { artistSourcesOf } from '../enrich/artistSources';
import { effectiveFetchSource } from '../enrich/artistText';
import { loadArtistImages } from '../enrich/loadArtistImages';
import type { ArtistImageJob, LoadArtistImagesResult } from '../enrich/loadArtistImages';
import { rememberArtistInfo, useArtistImageLookup } from '../enrich/useArtistImages';
import { useSourceFilter } from '../hooks/useSourceFilter';
import { useLocale, useT } from '../i18n/react';
import { selectArtistLayout, useProfileStore } from '../profile/useProfileStore';
import type { ArtistLayout } from '../profile/profile';
import { useCodaStore } from '../store/useCodaStore';
import { filterArtists, groupTracksByArtistCached, normalizeArtistName, topArtists } from '../utils/artists';
import type { ArtistGroup } from '../utils/artists';
import { filterTracksBySource } from '../utils/sourceFilters';
import { ArtistAvatar } from './ArtistAvatar';
import { ArtistCard } from './ArtistCard';
import { HorizontalRow, HorizontalRowItem } from './HorizontalRow';
import { PageHeader, PageToolbar, SegmentedToggle } from './PageHeader';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const LAYOUTS: readonly ArtistLayout[] = ['grid', 'list'];

/** Umschalter Kacheln | Liste der Künstlerübersicht (wird gespeichert). */
function ArtistLayoutToggle() {
  const t = useT();
  const layout = useProfileStore(selectArtistLayout);
  const setLayout = useProfileStore((s) => s.setArtistLayout);
  return (
    <SegmentedToggle
      label={t('artists.layout.group')}
      value={layout}
      options={LAYOUTS.map((id) => ({ id, label: t(id === 'grid' ? 'artists.layout.grid' : 'artists.layout.list') }))}
      onChange={setLayout}
    />
  );
}

type ImageLoad =
  | { state: 'idle' }
  | { state: 'running'; done: number; total: number }
  | { state: 'finished'; result: LoadArtistImagesResult };

/**
 * "Bilder laden": holt die Bilder der Künstler ohne Bild, einer nach dem anderen (gedrosselt, siehe
 * `loadArtistImages`). Nur auf Knopfdruck; die Übersicht selbst ruft nie etwas ab. Das Stoppen und Verlassen der Ansicht
 * bricht den Lauf ab; was bis dahin geladen wurde, bleibt im Cache.
 */
function ArtistImagesButton({ pending }: { pending: ArtistGroup[] }) {
  const t = useT();
  const locale = useLocale();
  const infoEnabled = useProfileStore((s) => s.artistInfo);
  const defaultSource = useProfileStore((s) => s.artistInfoSource);
  const allowSpotify = useProfileStore((s) => s.artistInfoSpotify);
  const [load, setLoad] = useState<ImageLoad>({ state: 'idle' });
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  if (!infoEnabled) {
    return null;
  }
  const running = load.state === 'running';

  const start = () => {
    const abort = new AbortController();
    controller.current = abort;
    const byName = new Map(pending.map((artist) => [artist.name, artist] as const));
    const jobs: ArtistImageJob[] = pending.map((artist) => ({ name: artist.name }));
    setLoad({ state: 'running', done: 0, total: jobs.length });
    void loadArtistImages(jobs, {
      signal: abort.signal,
      enrich: ({ name }) => {
        const artist = byName.get(name);
        const { artistInfo: overrides } = useCodaStore.getState();
        const chosen = effectiveFetchSource(overrides[normalizeArtistName(name)], defaultSource);
        return enrichArtist(name, locale, {
          signal: abort.signal,
          sources: artistSourcesOf(artist?.tracks ?? []),
          // Das Bild kommt aus Wikidata (und Spotify); ohne eigene Textquelle genügt der kürzeste Weg dorthin.
          textSource: chosen === 'wikipedia' || chosen === 'wikidata' ? chosen : 'wikidata',
          allow: { spotify: allowSpotify },
        });
      },
      onResult: ({ name }, result) => {
        if (result.status === 'found') {
          rememberArtistInfo(name, result.info);
        }
      },
      onProgress: (done, total) => setLoad({ state: 'running', done, total }),
    }).then((result) => {
      if (controller.current === abort) {
        controller.current = null;
        setLoad({ state: 'finished', result });
      }
    });
  };

  const stop = () => {
    controller.current?.abort();
  };

  const message =
    load.state === 'running'
      ? t('artists.images.progress', { done: load.done, total: load.total })
      : load.state === 'finished'
        ? load.result.stopped === 'busy'
          ? t('artists.images.busy')
          : load.result.stopped === 'offline'
            ? t('artists.images.offline')
            : t(load.result.stopped === 'aborted' ? 'artists.images.stopped' : 'artists.images.done', {
                found: load.result.found,
                missing: load.result.missing,
              })
        : '';

  return (
    <div className="flex items-center gap-3">
      {message ? (
        <p role="status" className="text-xs text-coda-textMuted">
          {message}
        </p>
      ) : null}
      {running ? (
        <button
          type="button"
          onClick={stop}
          className={`inline-flex items-center gap-1.5 rounded-full border border-coda-border px-3 py-1 text-sm text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
        >
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          {t('artists.images.stop')}
          <Square className="h-3 w-3 fill-current" aria-hidden="true" />
        </button>
      ) : (
        <Tooltip label={t('artists.images.hint')} align="end">
          <button
            type="button"
            onClick={start}
            disabled={pending.length === 0}
            className={`inline-flex items-center gap-1.5 rounded-full border border-coda-border px-3 py-1 text-sm text-coda-textMuted transition-colors hover:text-coda-text disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING}`}
          >
            <ImageDown className="h-4 w-4" aria-hidden="true" />
            {t('artists.images.load')}
          </button>
        </Tooltip>
      )}
    </div>
  );
}

function ArtistMeta({ artist }: { artist: ArtistGroup }) {
  const t = useT();
  return (
    <>
      {t('artist.meta', {
        albums: t('count.albums', { count: artist.albumCount }),
        tracks: t('count.tracks', { count: artist.trackCount }),
      })}
    </>
  );
}

/** Künstler in der Reihe über der vollständigen Liste. */
export const ARTIST_ROW_COUNT = 12;

/**
 * Künstler der Kollektion: oben eine Reihe der Künstler mit den meisten Titeln (Avatar), darunter alle Künstler
 * alphabetisch als Kacheln (Standard) oder Liste (Umschalter, wird gespeichert). Die globale Suche (Vorfilter "Künstler") filtert die Liste nach Namen
 * (die Reihe entfällt dann); der Quellenfilter lässt nur Künstler mit mindestens einem Titel dieser Quelle zu.
 */
export function ArtistsView({ onOpenArtist }: { onOpenArtist: (artistKey: string) => void }) {
  const t = useT();
  const tracks = useCodaStore((s) => s.tracks);
  const searchQuery = useCodaStore((s) => s.searchQuery);
  const layout = useProfileStore(selectArtistLayout);
  const { effective: sourceFilter } = useSourceFilter();
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  // Albenzahl und Titelzahl eines Künstlers zählen nur die Titel der gewählten Quelle.
  const sourceTracks = useMemo(() => filterTracksBySource(tracks, sourceFilter), [tracks, sourceFilter]);
  const groups = useMemo(() => groupTracksByArtistCached(sourceTracks), [sourceTracks]);
  const visible = useMemo(() => filterArtists(groups, searchQuery), [groups, searchQuery]);
  const top = useMemo(() => topArtists(groups, ARTIST_ROW_COUNT), [groups]);
  const searching = searchQuery.trim() !== '';
  // Nur gecachte Bilder (kein Netzabruf beim Rendern); Künstler ohne Bild sind die Kandidaten für "Bilder laden".
  const imageFor = useArtistImageLookup();
  const withoutImage = useMemo(
    () => groups.filter((artist) => !artist.isUnknown && imageFor(artist.name) === null),
    [groups, imageFor],
  );

  const showFullList = () => {
    const heading = listHeadingRef.current;
    heading?.scrollIntoView?.({ block: 'start' });
    heading?.focus({ preventScroll: true });
  };

  return (
    <section aria-labelledby="artists-heading">
      <PageHeader headingId="artists-heading" title={t('artists.heading')} subtitle={t('artists.subtitle')} />
      <PageToolbar
        actions={
          <>
            <ArtistImagesButton pending={withoutImage} />
            <ArtistLayoutToggle />
          </>
        }
      />
      {top.length > 0 && !searching ? (
        <HorizontalRow
          className="mt-8"
          title={t('artists.top.title')}
          listLabel={t('artists.top.list')}
          showAll={{ label: t('home.showAll.artists'), onClick: showFullList }}
        >
          {top.map((artist) => (
            <HorizontalRowItem key={artist.key} size="avatar">
              <ArtistCard artist={artist} onOpen={onOpenArtist} imageUrl={artist.isUnknown ? null : imageFor(artist.name)} />
            </HorizontalRowItem>
          ))}
        </HorizontalRow>
      ) : null}
      {visible.length === 0 ? (
        <p className="mt-10 text-center text-sm text-coda-textMuted">
          {tracks.length === 0 ? t('artists.empty') : t('artists.none')}
        </p>
      ) : (
        <>
          <h3
            ref={listHeadingRef}
            tabIndex={-1}
            className="mt-10 text-xl font-semibold tracking-tight text-coda-text outline-none"
          >
            {t('artists.all')}
          </h3>
          {layout === 'grid' ? (
            <ul
              aria-label={t('artists.list')}
              className="mt-3 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
            >
              {visible.map((artist) => (
                <li key={artist.key}>
                  <button
                    type="button"
                    aria-label={t('artists.open', { name: artist.name })}
                    onClick={() => onOpenArtist(artist.key)}
                    className={`group flex w-full flex-col items-center gap-3 rounded-card p-2.5 text-center transition-colors duration-coda hover:bg-coda-surface ${FOCUS_RING}`}
                  >
                    <ArtistAvatar
                      name={artist.isUnknown ? '' : artist.name}
                      imageUrl={(!artist.isUnknown && imageFor(artist.name)) || undefined}
                      className="aspect-square w-full text-4xl transition-[filter] duration-coda group-hover:brightness-110"
                    />
                    <span className="min-w-0 max-w-full">
                      <span className="block truncate text-sm font-semibold text-coda-text">{artist.name}</span>
                      <span className="mt-0.5 block truncate text-xs text-coda-textMuted">
                        <ArtistMeta artist={artist} />
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <ul
              aria-label={t('artists.list')}
              className="mt-3 divide-y divide-coda-border border-y border-coda-border"
            >
              {visible.map((artist) => (
                <li key={artist.key}>
                  <button
                    type="button"
                    aria-label={t('artists.open', { name: artist.name })}
                    onClick={() => onOpenArtist(artist.key)}
                    className={`flex w-full items-center gap-4 px-2 py-3 text-left transition-colors hover:bg-coda-surface ${FOCUS_RING}`}
                  >
                    <ArtistAvatar
                      name={artist.isUnknown ? '' : artist.name}
                      imageUrl={(!artist.isUnknown && imageFor(artist.name)) || undefined}
                      className="h-11 w-11 text-sm"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-coda-text">{artist.name}</span>
                      <span className="mt-0.5 block text-xs text-coda-textMuted">
                        <ArtistMeta artist={artist} />
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-coda-textMuted" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
