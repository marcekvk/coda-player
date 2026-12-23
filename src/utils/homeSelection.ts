import type { AlbumGroup } from './albums';

/**
 * Reihenfolge des Regals ("Im Regal" auf Home): vom Nutzer kuratierte, geordnete Liste von Albumschlüsseln
 * (`AlbumGroup.key`, gespeichert als `shelfAlbumKeys` im Haupt-Store). Der Dateiname stammt aus der Zeit, als
 * die Liste "Meine Auswahl" hieß (`homeAlbumIds`); dieses Feld wird beim Laden in das Regal übernommen
 * (`mergeLegacyHomeSelection`). Alle Funktionen sind rein und geben bei keiner Änderung dasselbe Array zurück.
 */

/** Übernimmt nur Zeichenketten, ohne Dubletten und leere Einträge (beschädigte Sicherungen). */
export function sanitizeHomeAlbumIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry === 'string' && entry !== '') {
      seen.add(entry);
    }
  }
  return [...seen];
}

/**
 * Übernimmt das alte Feld `homeAlbumIds` ("Meine Auswahl") in das Regal: Die Alben des Regals bleiben vorn,
 * die der Auswahl kommen in ihrer Reihenfolge dahinter (ohne Dubletten). Ist `legacy` nichts Brauchbares,
 * bleibt das Regal gleich (selbe Array-Instanz).
 */
export function mergeLegacyHomeSelection(shelf: readonly string[], legacy: unknown): string[] {
  const extra = sanitizeHomeAlbumIds(legacy).filter((key) => !shelf.includes(key));
  return extra.length === 0 ? [...shelf] : [...shelf, ...extra];
}

/** Hängt das Album hinten an; bereits enthalten oder leer = unverändert. */
export function addHomeAlbumId(ids: readonly string[], key: string): readonly string[] {
  return key === '' || ids.includes(key) ? ids : [...ids, key];
}

export function removeHomeAlbumId(ids: readonly string[], key: string): readonly string[] {
  return ids.includes(key) ? ids.filter((id) => id !== key) : ids;
}

/**
 * Verschiebt das Album an die Position `toIndex` (Index nach dem Verschieben, wird auf 0..Länge-1
 * begrenzt). Unbekannte Schlüssel ändern nichts.
 */
export function moveHomeAlbumId(ids: readonly string[], key: string, toIndex: number): readonly string[] {
  const from = ids.indexOf(key);
  if (from === -1) {
    return ids;
  }
  const target = Math.max(0, Math.min(ids.length - 1, Math.trunc(toIndex)));
  if (target === from) {
    return ids;
  }
  const next = ids.filter((id) => id !== key);
  next.splice(target, 0, key);
  return next;
}

/**
 * Die Alben der Auswahl in gespeicherter Reihenfolge. Schlüssel, die es nicht mehr gibt (Album
 * umbenannt oder gelöscht), werden übersprungen, bleiben aber gespeichert und erscheinen wieder, sobald
 * das Album unter demselben Schlüssel zurückkehrt. "Ohne Album" ist keine Karte.
 */
export function homeSelectionAlbums(albums: readonly AlbumGroup[], ids: readonly string[]): AlbumGroup[] {
  const byKey = new Map(albums.filter((album) => !album.isNoAlbum).map((album) => [album.key, album] as const));
  return ids.flatMap((id) => {
    const album = byKey.get(id);
    return album ? [album] : [];
  });
}

export type DropPosition = 'before' | 'after';

/**
 * Zielindex für `moveHomeAlbumId`, wenn das Album an Position `from` auf die Hälfte (davor/danach) des
 * Albums an Position `target` gezogen wird. Beide Indizes beziehen sich auf die Liste vor dem Verschieben.
 */
export function dropTargetIndex(from: number, target: number, position: DropPosition): number {
  const insertAt = target + (position === 'after' ? 1 : 0);
  return insertAt > from ? insertAt - 1 : insertAt;
}
