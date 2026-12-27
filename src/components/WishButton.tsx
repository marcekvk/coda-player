import { useMemo } from 'react';
import { ShoppingBag } from 'lucide-react';
import { useWish } from '../hooks/useWish';
import { useT } from '../i18n/react';
import type { CodaTrack } from '../types/music';
import { trackWish, wishName } from '../utils/wishlist';
import type { WishlistInput } from '../utils/wishlist';
import { ROW_ICON_BUTTON } from './LikeButton';
import { Tooltip } from './Tooltip';

export interface WishButtonProps {
  wish: WishlistInput | null;
  className?: string;
  activeClassName?: string;
  align?: 'start' | 'center' | 'end';
  wrapperClassName?: string;
}

/** Einkaufstasche: gefüllt, wenn der Titel bzw. das Album auf der Wunschliste steht; Klick schaltet um. */
export function WishButton({ wish, className, activeClassName = '', align = 'center', wrapperClassName }: WishButtonProps) {
  const t = useT();
  const { wished, toggle } = useWish(wish);
  if (!wish) {
    return null;
  }
  return (
    <Tooltip label={wished ? t('wishlist.menu.remove') : t('wishlist.menu.add')} align={align} className={wrapperClassName}>
      <button
        type="button"
        aria-pressed={wished}
        aria-label={t(wished ? 'wishlist.removeAria' : 'wishlist.addAria', { name: wishName(wish) })}
        onClick={(event) => {
          event.stopPropagation();
          toggle();
        }}
        className={
          className ? `${className} ${wished ? activeClassName : ''}` : `${ROW_ICON_BUTTON} ${wished ? 'text-coda-accentText' : 'text-coda-textMuted hover:text-coda-text'}`
        }
      >
        <ShoppingBag className={`h-4 w-4 ${wished ? 'fill-current' : ''}`} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

/** Der Knopf in Titelzeilen; auf schmalen Bildschirmen steht der Punkt nur im Menü der Zeile (`TrackMenu`). */
export function TrackWishButton({ track }: { track: CodaTrack }) {
  const wish = useMemo(() => trackWish(track), [track]);
  return <WishButton wish={wish} align="end" wrapperClassName="hidden sm:inline-flex" />;
}
