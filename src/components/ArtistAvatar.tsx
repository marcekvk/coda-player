import { useEffect, useState } from 'react';
import { profileInitials } from '../profile/profile';
import { coverGradient } from './CoverImage';

export interface ArtistAvatarProps {
  name: string;
  /** Bild (z. B. von Wikimedia Commons); ohne Bild oder bei Ladefehler erscheinen die Initialen. */
  imageUrl?: string;
  className?: string;
}

/** Runder Künstler-Avatar: Bild, sonst Initialen auf einem aus dem Namen abgeleiteten Farbverlauf. */
export function ArtistAvatar({ name, imageUrl, className = 'h-12 w-12 text-sm' }: ArtistAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  useEffect(() => setFailedUrl(null), [imageUrl]);
  const showImage = Boolean(imageUrl) && failedUrl !== imageUrl;
  return (
    <span
      data-testid="artist-avatar"
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-coda-text ${className}`}
      style={{ backgroundImage: coverGradient(name) }}
    >
      {showImage ? (
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setFailedUrl(imageUrl ?? null)}
        />
      ) : (
        profileInitials(name)
      )}
    </span>
  );
}
