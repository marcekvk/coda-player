import { Fragment, useCallback, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { formatDate, formatNumber, getLocale, subscribeLocale, translate } from './index';
import type { Locale, TranslationKey, TranslationParams } from './index';

/** Aktive Sprache; Komponenten rendern bei einem Wechsel neu. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale);
}

export type TFunction = (key: TranslationKey, params?: TranslationParams) => string;

/** `t` für die aktive Sprache; die Funktion ändert sich mit der Sprache (sicher für Abhängigkeitslisten). */
export function useT(): TFunction {
  const locale = useLocale();
  return useCallback<TFunction>((key, params) => translate(locale, key, params), [locale]);
}

/** Teilt einen übersetzten Text an `{name}`-Platzhaltern und setzt dafür React-Knoten ein. */
export function renderRich(text: string, nodes: Record<string, ReactNode>): ReactNode[] {
  return text.split(/(\{\w+\})/).map((part, index) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    const node = name === undefined ? undefined : nodes[name];
    return <Fragment key={index}>{node !== undefined ? node : part}</Fragment>;
  });
}

/** Übersetzt mit eingebetteten React-Knoten (z. B. `<code>`) anstelle einfacher Texte. */
export function useRich() {
  const t = useT();
  return useCallback(
    (key: TranslationKey, nodes: Record<string, ReactNode>) => renderRich(t(key), nodes),
    [t],
  );
}

/** Zahlen- und Datumsformatierung in der aktiven Sprache. */
export function useFormat() {
  const locale = useLocale();
  return {
    locale,
    number: (value: number) => formatNumber(value, locale),
    date: (value: Date | string, options?: Intl.DateTimeFormatOptions) => formatDate(value, options, locale),
  };
}
