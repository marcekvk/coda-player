import { useEffect } from 'react';
import { LOGO_SRC } from '../theme/appIcon';
import { useAppIconVariant } from '../theme/useAppIcon';
import { useTheme } from '../theme/useTheme';

export { LOGO_SRC };

/**
 * Logo in der Oberfläche: Variante laut App-Icon-Wahl im Profil (Automatisch = folgt dem wirksamen
 * Erscheinungsbild: Dunkel → dunkles Logo, Hell → helles Logo). Favicon und apple-touch-icon bleiben bewusst Gold.
 */
interface AppLogoProps {
  className?: string;
}

export function AppLogo({ className = '' }: AppLogoProps) {
  const { effective } = useTheme();
  const variant = useAppIconVariant();

  // Die andere Variante vorladen, damit der Wechsel ohne Nachladen/Flackern passiert.
  useEffect(() => {
    const other = variant === 'light' ? LOGO_SRC.dark : LOGO_SRC.light;
    if (typeof Image === 'function') {
      new Image().src = other;
    }
  }, [variant]);

  // Auf hellem Grund bekommt das Logo eine feine Kontur (über Klassen, nicht im Bild); im Dunkelmodus bleibt alles wie bisher.
  const outline = effective === 'light' ? ' ring-1 ring-coda-text/10' : '';

  return (
    <img
      src={LOGO_SRC[variant]}
      alt=""
      aria-hidden="true"
      data-logo={variant}
      className={`${className}${outline}`}
    />
  );
}
