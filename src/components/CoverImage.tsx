import { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';
import {
  getCachedLocalCoverUrl,
  isLocalCoverRef,
  isLocalFileCoverRef,
  resolveLocalCoverUrl,
  resolveLocalFileCoverUrl,
} from '../adapters/localCovers';

interface CoverImageProps {
  src: string;
  alt: string;
  /** Größe und Rundung des Rahmens, z. B. "h-10 w-10". */
  className?: string;
  /** Stabiler Wert (z. B. Track-ID), aus dem der Platzhalter-Farbverlauf abgeleitet wird. */
  seed?: string;
}

/** Deterministischer, gedämpfter Farbverlauf passend zur Coda-Palette. */
export function coverGradient(seed: string): string {
  // FNV-1a mit abschließender Durchmischung: aufeinanderfolgende IDs ("trk-001", "trk-002" …)
  // sollen deutlich verschiedene Farbtöne ergeben.
  let hash = 2166136261;
  for (const char of seed) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
  const hue = ((hash ^ (hash >>> 16)) >>> 0) % 360;
  return `linear-gradient(135deg, hsl(${hue} 32% 32%), hsl(${(hue + 40) % 360} 30% 19%))`;
}

/**
 * Löst Verweise auf lokale Cover (IndexedDB) in eine Object-URL und Cache-Cover der Ordner-Quellen in eine
 * `coda-media`-URL auf; andere URLs gehen unverändert durch. Bereits aufgelöste Verweise kommen synchron aus dem Cache (kein Flackern, kein zweiter Render).
 */
export function useResolvedCoverSrc(src: string): string {
  const [resolved, setResolved] = useState<{ ref: string; url: string } | null>(null);
  const isLocal = isLocalCoverRef(src);
  const cached = isLocal ? getCachedLocalCoverUrl(src) : null;

  useEffect(() => {
    if (!isLocal || cached) {
      return;
    }
    let cancelled = false;
    void resolveLocalCoverUrl(src).then((url) => {
      if (!cancelled && url) {
        setResolved({ ref: src, url });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [src, isLocal, cached]);

  if (isLocalFileCoverRef(src)) {
    // Cover aus dem App-Cache: synchron über das Protokoll `coda-media`, kein Laden aus IndexedDB.
    return resolveLocalFileCoverUrl(src);
  }
  if (!isLocal) {
    return src;
  }
  if (cached) {
    return cached;
  }
  return resolved?.ref === src ? resolved.url : '';
}

/** Cover mit Platzhalter (Farbverlauf + Disc3), wenn keine URL gesetzt ist oder das Bild nicht lädt. */
export function CoverImage({ src: rawSrc, alt, className = 'h-10 w-10', seed = '' }: CoverImageProps) {
  const src = useResolvedCoverSrc(rawSrc);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = src !== '' && failedSrc !== src;

  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden bg-coda-surface ${/\brounded/.test(className) ? '' : 'rounded'} ${className}`}
      style={!showImage && seed ? { backgroundImage: coverGradient(seed) } : undefined}
    >
      {showImage ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <Disc3
          className={`h-1/2 w-1/2 ${seed ? 'text-white/55' : 'text-coda-textMuted'}`}
          aria-hidden="true"
        />
      )}
    </div>
  );
}
