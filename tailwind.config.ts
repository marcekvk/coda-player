import type { Config } from 'tailwindcss';
import defaultTheme from 'tailwindcss/defaultTheme';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // Farben sind CSS-Variablen (RGB-Tripel in src/index.css, je Erscheinungsbild), damit
      // Deckkraft-Varianten wie bg-coda-accent/40 weiter funktionieren. Dunkel = bisherige Palette.
      colors: {
        coda: {
          base: 'rgb(var(--coda-base) / <alpha-value>)',
          surface: 'rgb(var(--coda-surface) / <alpha-value>)',
          border: 'rgb(var(--coda-border) / <alpha-value>)',
          accent: 'rgb(var(--coda-accent) / <alpha-value>)',
          accentHover: 'rgb(var(--coda-accentHover) / <alpha-value>)',
          // Akzent als Text, Icon, Rahmen und Fokusring (im Hellmodus dunkles Olivgrün, im Dunkeln = accent).
          accentText: 'rgb(var(--coda-accentText) / <alpha-value>)',
          text: 'rgb(var(--coda-text) / <alpha-value>)',
          textMuted: 'rgb(var(--coda-textMuted) / <alpha-value>)',
          // Abstufungen derselben Töne für Tiefe: von tief (Seitenleiste) bis erhöht (Hover, Auswahl).
          sunken: 'rgb(var(--coda-sunken) / <alpha-value>)',
          raised: 'rgb(var(--coda-raised) / <alpha-value>)',
          borderSoft: 'rgb(var(--coda-borderSoft) / <alpha-value>)',
          // Text auf Akzentflächen, Fehlertext und Abdunklung hinter Dialogen.
          onAccent: 'rgb(var(--coda-onAccent) / <alpha-value>)',
          danger: 'rgb(var(--coda-danger) / <alpha-value>)',
          scrim: 'rgb(var(--coda-scrim) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['Inter', ...defaultTheme.fontFamily.sans],
      },
      borderRadius: {
        card: '0.875rem',
        sheet: '1.25rem',
      },
      boxShadow: {
        card: 'var(--coda-shadow-card)',
        cover: 'var(--coda-shadow-cover)',
        pop: 'var(--coda-shadow-pop)',
      },
      transitionDuration: {
        coda: '200ms',
      },
      transitionTimingFunction: {
        coda: 'cubic-bezier(0.2, 0.7, 0.2, 1)',
      },
    },
  },
  plugins: [],
} satisfies Config;
