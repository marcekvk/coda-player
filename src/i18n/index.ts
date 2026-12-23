import { de } from './de';
import type { MessageKey } from './de';
import { en } from './en';

export type { MessageKey } from './de';

export type Locale = 'de' | 'en';

export const LOCALES: readonly Locale[] = ['de', 'en'];
export const DEFAULT_LOCALE: Locale = 'de';

const DICTIONARIES: Record<Locale, Record<MessageKey, string>> = { de, en };

type StripPluralSuffix<K> = K extends `${infer Base}.other` ? Base : never;
type PluralKey = StripPluralSuffix<MessageKey>;
type SimpleKey = Exclude<MessageKey, `${string}.one` | `${string}.other`>;

/** Schlüssel für `t()`: einfache Schlüssel und die Basis der Plural-Schlüssel (`…one`/`…other`). */
export type TranslationKey = SimpleKey | PluralKey;

export type TranslationParams = Record<string, string | number>;

export function isLocale(value: unknown): value is Locale {
  return value === 'de' || value === 'en';
}

/** Sprache aus der Browsersprache: beginnt sie mit "en", gilt Englisch, sonst Deutsch. */
export function detectBrowserLocale(): Locale {
  const language = typeof navigator !== 'undefined' ? navigator.language : '';
  return typeof language === 'string' && language.toLowerCase().startsWith('en') ? 'en' : DEFAULT_LOCALE;
}

// ---------------------------------------------------------------------------
// Aktive Sprache (Modulzustand, damit auch Nicht-React-Code übersetzen kann)
// ---------------------------------------------------------------------------

let activeLocale: Locale = DEFAULT_LOCALE;
const listeners = new Set<() => void>();

export function getLocale(): Locale {
  return activeLocale;
}

/** Setzt die aktive Sprache und benachrichtigt React-Hooks. Die Persistenz liegt im Profil. */
export function setActiveLocale(locale: Locale): void {
  if (locale === activeLocale) {
    return;
  }
  activeLocale = locale;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
  listeners.forEach((listener) => listener());
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ---------------------------------------------------------------------------
// Übersetzen
// ---------------------------------------------------------------------------

const numberFormats = new Map<Locale, Intl.NumberFormat>();
const pluralRules = new Map<Locale, Intl.PluralRules>();

/** Zahl nach den Regeln der Sprache (z. B. 1.234 vs. 1,234). */
export function formatNumber(value: number, locale: Locale = activeLocale): string {
  let format = numberFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale);
    numberFormats.set(locale, format);
  }
  return format.format(value);
}

/** Datum nach den Regeln der Sprache; `value` als Date oder ISO-8601-Text. */
export function formatDate(
  value: Date | string,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
  locale: Locale = activeLocale,
): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat(locale, options).format(date);
}

function pluralCategory(locale: Locale, count: number): 'one' | 'other' {
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRules.set(locale, rules);
  }
  return rules.select(count) === 'one' ? 'one' : 'other';
}

function interpolate(template: string, params: TranslationParams | undefined, locale: Locale): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = params[name];
    if (value === undefined) {
      return placeholder;
    }
    return typeof value === 'number' ? formatNumber(value, locale) : value;
  });
}

/**
 * Übersetzt `key` für `locale`. Platzhalter `{name}` werden ersetzt (Zahlen sprachabhängig
 * formatiert, Texte unverändert). Gibt es zu `key` Plural-Varianten (`key.one`/`key.other`),
 * wählt `params.count` die Form.
 */
export function translate(locale: Locale, key: TranslationKey, params?: TranslationParams): string {
  const dictionary = DICTIONARIES[locale];
  const count = params?.count;
  let template: string | undefined;
  if (typeof count === 'number') {
    template = dictionary[`${key}.${pluralCategory(locale, count)}` as MessageKey];
  }
  template ??= dictionary[key as MessageKey];
  return interpolate(template ?? key, params, locale);
}

/** Übersetzt in der aktiven Sprache (für Code außerhalb von React). */
export function t(key: TranslationKey, params?: TranslationParams): string {
  return translate(activeLocale, key, params);
}

/** Alle Wörterbuch-Schlüssel (für Tests). */
export function dictionaryEntries(locale: Locale): Record<string, string> {
  return DICTIONARIES[locale];
}
