/**
 * Eigene Einstellungen zur Künstlerinfo: Quelle und eigener Text je Künstler (im Haupt-Store als
 * `artistInfo`) sowie die Standardquelle (im Profil). Alles hier ist rein und ohne Abhängigkeit zu
 * Store oder Netz, damit Store, Backup-Import und Profil dieselbe Validierung nutzen.
 */

/** Quellen, die Coda automatisch abfragen kann. Spotify liefert keinen Text und fehlt deshalb hier. */
export const AUTO_TEXT_SOURCES = ['wikipedia', 'wikidata', 'musicbrainz'] as const;
export type AutoTextSource = (typeof AUTO_TEXT_SOURCES)[number];

/** Standardquelle im Profil: eine automatische Quelle oder keine. */
export const DEFAULT_TEXT_SOURCES = [...AUTO_TEXT_SOURCES, 'none'] as const;
export type DefaultTextSource = (typeof DEFAULT_TEXT_SOURCES)[number];
export const DEFAULT_ARTIST_TEXT_SOURCE: DefaultTextSource = 'wikipedia';

/** Wahl pro Künstler: Standard, eine automatische Quelle oder eigener Text. */
export const ARTIST_OVERRIDE_SOURCES = ['default', ...AUTO_TEXT_SOURCES, 'custom'] as const;
export type ArtistOverrideSource = (typeof ARTIST_OVERRIDE_SOURCES)[number];

export const MAX_CUSTOM_TEXT_LENGTH = 2000;
const MAX_KEY_LENGTH = 300;

/** Überschreibung eines Künstlers. `customText` bleibt bei einem Quellenwechsel erhalten, wirkt aber nur bei `custom`. */
export interface ArtistInfoOverride {
  source?: ArtistOverrideSource;
  customText?: string;
  /** ISO-8601-Zeitpunkt der letzten Änderung. */
  updatedAt: string;
}

/** Je normalisiertem Künstlernamen (`normalizeArtistName`). */
export type ArtistInfoMap = Record<string, ArtistInfoOverride>;

export const isAutoTextSource = (value: unknown): value is AutoTextSource =>
  typeof value === 'string' && (AUTO_TEXT_SOURCES as readonly string[]).includes(value);

export const isDefaultTextSource = (value: unknown): value is DefaultTextSource =>
  typeof value === 'string' && (DEFAULT_TEXT_SOURCES as readonly string[]).includes(value);

export const isArtistOverrideSource = (value: unknown): value is ArtistOverrideSource =>
  typeof value === 'string' && (ARTIST_OVERRIDE_SOURCES as readonly string[]).includes(value);

/**
 * Eigener Text: Zeilenenden vereinheitlicht, Leerraum an den Enden entfernt, auf `MAX_CUSTOM_TEXT_LENGTH`
 * begrenzt (ohne ein halbes Surrogatpaar zu hinterlassen). Kein Text -> ''.
 */
export function sanitizeCustomText(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  let text = value.replace(/\r\n?/g, '\n').trim();
  if (text.length > MAX_CUSTOM_TEXT_LENGTH) {
    text = text.slice(0, MAX_CUSTOM_TEXT_LENGTH);
    const last = text.charCodeAt(text.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) {
      text = text.slice(0, -1);
    }
  }
  return text.trim();
}

const validIso = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value));

/**
 * Bereinigt eine Überschreibung: unbekannte Quellen entfallen, `custom` braucht einen Text, ein Eintrag
 * ohne Quelle und ohne Text ist leer (`null`). Fehlt der Zeitstempel, gilt `fallbackUpdatedAt`.
 */
export function sanitizeArtistOverride(value: unknown, fallbackUpdatedAt: string): ArtistInfoOverride | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  const customText = sanitizeCustomText(raw.customText);
  let source = isArtistOverrideSource(raw.source) ? raw.source : undefined;
  if (source === 'custom' && !customText) {
    source = undefined;
  }
  if (!source && !customText) {
    return null;
  }
  return {
    ...(source ? { source } : {}),
    ...(customText ? { customText } : {}),
    updatedAt: validIso(raw.updatedAt) ? raw.updatedAt : fallbackUpdatedAt,
  };
}

/** Bereinigt die gesamte Zuordnung (Import, Laden): kaputte Einträge und Schlüssel entfallen. */
export function sanitizeArtistInfoMap(value: unknown): ArtistInfoMap {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }
  const epoch = new Date(0).toISOString();
  const entries: [string, ArtistInfoOverride][] = [];
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!key || key.length > MAX_KEY_LENGTH) {
      continue;
    }
    const clean = sanitizeArtistOverride(entry, epoch);
    if (clean) {
      entries.push([key, clean]);
    }
  }
  // fromEntries legt eigene Eigenschaften an (auch bei Schlüsseln wie "__proto__").
  return Object.fromEntries(entries);
}

/** Änderung einer Überschreibung: `undefined` lässt ein Feld unverändert, `null` entfernt es. */
export interface ArtistOverridePatch {
  source?: ArtistOverrideSource | null;
  customText?: string | null;
}

/**
 * Wendet eine Änderung an und bereinigt das Ergebnis. Ergebnis `null` = der Künstler hat keine
 * Überschreibung mehr (Eintrag entfernen).
 */
export function applyArtistOverridePatch(
  current: ArtistInfoOverride | undefined,
  patch: ArtistOverridePatch,
  now: string,
): ArtistInfoOverride | null {
  const source = patch.source === undefined ? current?.source : (patch.source ?? undefined);
  const customText = patch.customText === undefined ? current?.customText : (patch.customText ?? undefined);
  // Ein gewählter Standard ohne verborgenen eigenen Text ist kein Eintrag.
  const next = sanitizeArtistOverride({ source, customText, updatedAt: now }, now);
  return next && next.source === 'default' && !next.customText ? null : next;
}

/**
 * Übernimmt den eigenen Text der Basis (`artistEdits[key].bio`, früher "Künstlerinfos bearbeiten") als eigenen
 * Text der Künstlerinfo (`source: 'custom'`) und lässt in `artistEdits` nur das Bild stehen. Eine vorhandene
 * Wahl für den Künstler hat Vorrang und bleibt unverändert (der alte Text geht dann nicht in sie ein, ist aber
 * in der Sicherung der Basis noch zu finden). Beschädigte Einträge entfallen. Rein; verändert die Eingaben nicht.
 */
export function migrateArtistEditBios(
  edits: unknown,
  info: ArtistInfoMap,
): { artistEdits: Record<string, { imageUrl?: string }>; artistInfo: ArtistInfoMap } {
  if (typeof edits !== 'object' || edits === null || Array.isArray(edits)) {
    return { artistEdits: {}, artistInfo: info };
  }
  const artistEdits: [string, { imageUrl?: string }][] = [];
  const artistInfo: ArtistInfoMap = { ...info };
  const epoch = new Date(0).toISOString();
  for (const [key, entry] of Object.entries(edits as Record<string, unknown>)) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }
    const raw = entry as Record<string, unknown>;
    const imageUrl = typeof raw.imageUrl === 'string' && raw.imageUrl.trim() !== '' ? raw.imageUrl.trim() : '';
    if (imageUrl) {
      artistEdits.push([key, { imageUrl }]);
    }
    const text = sanitizeCustomText(raw.bio);
    if (text && !(key in artistInfo) && key.length <= MAX_KEY_LENGTH) {
      const clean = sanitizeArtistOverride({ source: 'custom', customText: text, updatedAt: epoch }, epoch);
      if (clean) {
        artistInfo[key] = clean;
      }
    }
  }
  return { artistEdits: Object.fromEntries(artistEdits), artistInfo };
}
