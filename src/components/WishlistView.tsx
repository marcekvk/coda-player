import { useId, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { ExternalLink, FileDown, Plus, X } from 'lucide-react';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { announce } from '../store/useNoticeStore';
import type { WishlistEntry } from '../types/music';
import { saveTextFile } from '../utils/saveTextFile';
import { MAX_WISHLIST_TEXT, WISHLIST_CSV_FILE, WISHLIST_SHOPS, ownedMusic, wishKey, wishName, wishQuery, wishlistToCsv } from '../utils/wishlist';
import type { OwnedMusic } from '../utils/wishlist';
import { CoverImage } from './CoverImage';
import { INPUT_CLASS, LABEL_CLASS } from './CreateDialogs';
import { PageHeader } from './PageHeader';
import { Tooltip } from './Tooltip';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
const BUTTON = `inline-flex items-center gap-2 rounded-lg border border-coda-border px-4 py-2 text-sm text-coda-text transition-colors hover:bg-coda-raised disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

/** Von Hand hinzufügen: für Alben, die es in Coda (noch) nicht gibt. */
function AddWishForm() {
  const t = useT();
  const id = useId();
  const addWish = useCodaStore((s) => s.addWish);
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const result = addWish({ artist, album });
    if (result === 'invalid') {
      return;
    }
    announce(t(result === 'added' ? 'wishlist.added' : 'wishlist.exists', { name: album.trim() }));
    if (result === 'added') {
      setArtist('');
      setAlbum('');
    }
  };

  return (
    <form onSubmit={handleSubmit} aria-label={t('wishlist.form')} className="mt-6 flex flex-wrap items-end gap-3">
      <div className="min-w-40 flex-1">
        <label htmlFor={`${id}-artist`} className={LABEL_CLASS}>
          {t('recordsCsv.col.artist')}
        </label>
        <input id={`${id}-artist`} value={artist} maxLength={MAX_WISHLIST_TEXT} onChange={(event) => setArtist(event.target.value)} className={INPUT_CLASS} />
      </div>
      <div className="min-w-40 flex-1">
        <label htmlFor={`${id}-album`} className={LABEL_CLASS}>
          {t('playlistsCsv.album')}
        </label>
        <input id={`${id}-album`} value={album} maxLength={MAX_WISHLIST_TEXT} onChange={(event) => setAlbum(event.target.value)} className={INPUT_CLASS} />
      </div>
      <button type="submit" disabled={artist.trim() === '' || album.trim() === ''} className={BUTTON}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        {t('wishlist.add')}
      </button>
    </form>
  );
}

function WishRow({ wish, hasFiles, hasRecord }: { wish: WishlistEntry; hasFiles: boolean; hasRecord: boolean }) {
  const t = useT();
  const removeWish = useCodaStore((s) => s.removeWish);
  const name = wishName(wish);
  const removeLabel = t('wishlist.removeAria', { name });
  const owned = [hasFiles ? t('wishlist.ownedFile') : '', hasRecord ? t('wishlist.ownedRecord') : ''].filter(Boolean);
  const query = wishQuery(wish);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3">
      <CoverImage src={wish.coverUrl ?? ''} alt="" className="h-14 w-14 shrink-0 rounded-lg" seed={wishKey(wish)} />
      <div className="min-w-40 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-coda-text">
          <span className="min-w-0 break-words">{name}</span>
          {owned.map((label) => (
            <span key={label} className="rounded-full border border-coda-border px-2 py-0.5 text-xs font-normal text-coda-textMuted">
              {label}
            </span>
          ))}
        </p>
        <p className="mt-0.5 break-words text-xs text-coda-textMuted">{[wish.artist, wish.title ? wish.album : '', wish.year].filter(Boolean).join(' · ')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {WISHLIST_SHOPS.map((shop) => (
          <a
            key={shop.name}
            href={shop.url(query, wish.title !== undefined)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('wishlist.searchAria', { name, shop: shop.name })}
            className={`inline-flex items-center gap-1.5 rounded-full border border-coda-border px-3 py-1 text-xs text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
          >
            {shop.name}
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        ))}
        <Tooltip label={removeLabel} align="end" className="inline-flex">
          <button
            type="button"
            aria-label={removeLabel}
            onClick={() => {
              removeWish(wish.id);
              announce(t('wishlist.removed', { name }));
            }}
            className={`rounded-full p-2 text-coda-textMuted transition-colors hover:text-coda-text ${FOCUS_RING}`}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </Tooltip>
      </div>
    </li>
  );
}

function WishSection({ heading, wishes, owned }: { heading: string; wishes: WishlistEntry[]; owned: OwnedMusic }) {
  const t = useT();
  const id = useId();
  const removeWishes = useCodaStore((s) => s.removeWishes);
  if (wishes.length === 0) {
    return null;
  }
  const handleClear = () => {
    if (window.confirm(t('wishlist.confirmClear', { count: wishes.length }))) {
      removeWishes(wishes.map((wish) => wish.id));
    }
  };
  return (
    <section aria-labelledby={id} className="mt-8">
      <div className="flex items-center justify-between gap-3">
        <h3 id={id} className="text-xl font-semibold tracking-tight text-coda-text">
          {heading} <span className="text-sm font-normal tabular-nums text-coda-textMuted">{wishes.length}</span>
        </h3>
        <button type="button" onClick={handleClear} className={`rounded text-xs text-coda-textMuted hover:text-coda-text ${FOCUS_RING}`}>
          {t('wishlist.clear')}
        </button>
      </div>
      <ul aria-labelledby={id} className="mt-2 divide-y divide-coda-borderSoft">
        {wishes.map((wish) => (
          <WishRow key={wish.id} wish={wish} hasFiles={owned.files.has(wishKey(wish))} hasRecord={owned.records.has(wishKey(wish))} />
        ))}
      </ul>
    </section>
  );
}

/** Wunschliste: Alben und Titel, die man kaufen möchte, mit Shopsuche und Hinweis, sobald es sie als Datei oder Platte gibt. */
export function WishlistView() {
  const t = useT();
  const wishlist = useCodaStore((s) => s.wishlist);
  const tracks = useCodaStore((s) => s.tracks);
  const records = useCodaStore((s) => s.records);
  const owned = useMemo(() => ownedMusic(tracks, records), [tracks, records]);

  const handleExport = async () => {
    try {
      if (await saveTextFile(WISHLIST_CSV_FILE, wishlistToCsv(wishlist), 'text/csv;charset=utf-8')) {
        announce(t('playlistsCsv.done'));
      }
    } catch {
      announce(t('playlistsCsv.failed'));
    }
  };

  return (
    <section aria-labelledby="wishlist-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader headingId="wishlist-heading" title={t('nav.wishlist')} subtitle={t('wishlist.subtitle')} />
        <button type="button" onClick={() => void handleExport()} disabled={wishlist.length === 0} className={BUTTON}>
          <FileDown className="h-4 w-4" aria-hidden="true" />
          {t('playlistsCsv.export')}
        </button>
      </div>
      <AddWishForm />
      {wishlist.length === 0 ? (
        <p className="mt-10 text-center text-sm text-coda-textMuted">{t('wishlist.empty')}</p>
      ) : (
        <>
          <WishSection heading={t('wishlist.albums')} wishes={wishlist.filter((wish) => !wish.title)} owned={owned} />
          <WishSection heading={t('wishlist.tracks')} wishes={wishlist.filter((wish) => wish.title)} owned={owned} />
        </>
      )}
    </section>
  );
}
