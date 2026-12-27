import { useMemo } from 'react';
import { ShoppingBag } from 'lucide-react';
import type { PopupMenuItem } from '../components/PopupMenu';
import { t as translate } from '../i18n';
import { useT } from '../i18n/react';
import { useCodaStore } from '../store/useCodaStore';
import { announce } from '../store/useNoticeStore';
import type { CodaTrack } from '../types/music';
import type { AlbumGroup } from '../utils/albums';
import { normalizeWish, ownedMusic, trackWish, wishIndex, wishKey, wishName } from '../utils/wishlist';
import type { WishlistInput } from '../utils/wishlist';

/** Ein Album als Wunsch; `null` bei „Ohne Album“ und ohne Künstler. */
export const albumWish = (group: Pick<AlbumGroup, 'title' | 'artist' | 'year' | 'coverUrl' | 'isNoAlbum'>): WishlistInput | null =>
  group.isNoAlbum ? null : normalizeWish({ artist: group.artist, album: group.title, year: group.year, coverUrl: group.coverUrl });

/** Ob der Wunsch auf der Liste steht, und das Umschalten mit Meldung. */
export function useWish(wish: WishlistInput | null): { wished: boolean; toggle: () => void } {
  const key = useMemo(() => (wish ? wishKey(wish) : ''), [wish]);
  const wishId = useCodaStore((s) => wishIndex(s.wishlist).get(key));
  const toggle = () => {
    if (!wish) {
      return;
    }
    const { addWish, removeWish } = useCodaStore.getState();
    if (wishId) {
      removeWish(wishId);
    } else {
      addWish(wish);
    }
    announce(translate(wishId ? 'wishlist.removed' : 'wishlist.added', { name: wishName(wish) }));
  };
  return { wished: wishId !== undefined, toggle };
}

/** Menüpunkt „Auf die Wunschliste“ bzw. „Von der Wunschliste nehmen“; leer, wenn es nichts zu wünschen gibt. */
export function useWishMenuItem(wish: WishlistInput | null): PopupMenuItem[] {
  const t = useT();
  const { wished, toggle } = useWish(wish);
  return wish
    ? [
        {
          id: 'wish',
          label: wished ? t('wishlist.menu.remove') : t('wishlist.menu.add'),
          icon: <ShoppingBag className="h-4 w-4" aria-hidden="true" />,
          onSelect: toggle,
        },
      ]
    : [];
}

/** Ab so vielen neuen Einträgen fragt `wishTracks` vorher nach. */
export const WISH_CONFIRM_FROM = 10;

/** Setzt alle Titel, die es nicht schon als Datei gibt, auf die Wunschliste und meldet das Ergebnis. */
export function wishTracks(tracks: readonly CodaTrack[]): void {
  const state = useCodaStore.getState();
  const { files } = ownedMusic(state.tracks, []);
  const known = wishIndex(state.wishlist);
  const wishes = new Map<string, WishlistInput>();
  for (const track of tracks) {
    const wish = trackWish(track);
    const key = wish ? wishKey(wish) : '';
    if (wish && !files.has(key) && !known.has(key)) {
      wishes.set(key, wish);
    }
  }
  if (wishes.size === 0) {
    announce(translate('wishlist.nothingToAdd'));
    return;
  }
  if (wishes.size >= WISH_CONFIRM_FROM && !window.confirm(translate('wishlist.confirmTracks', { count: wishes.size }))) {
    return;
  }
  announce(translate('wishlist.tracksAdded', { count: state.addWishes([...wishes.values()]) }));
}
