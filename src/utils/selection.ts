/** IDs zwischen `anchorId` und `targetId` (beide eingeschlossen) in der Reihenfolge von `orderedIds`. */
export function rangeBetween(orderedIds: readonly string[], anchorId: string, targetId: string): string[] {
  const from = orderedIds.indexOf(anchorId);
  const to = orderedIds.indexOf(targetId);
  if (from === -1 || to === -1) {
    return to === -1 ? [] : [targetId];
  }
  const [start, end] = from <= to ? [from, to] : [to, from];
  return orderedIds.slice(start, end + 1);
}

/** Auswahl nach einem Klick: Umschalt-Klick fügt den Bereich ab dem Anker hinzu, sonst wird umgeschaltet. */
export function applySelectionClick(
  selected: ReadonlySet<string>,
  orderedIds: readonly string[],
  anchorId: string | null,
  targetId: string,
  shiftKey: boolean,
): Set<string> {
  const next = new Set(selected);
  if (shiftKey && anchorId !== null && orderedIds.includes(anchorId)) {
    for (const id of rangeBetween(orderedIds, anchorId, targetId)) {
      next.add(id);
    }
    return next;
  }
  if (next.has(targetId)) {
    next.delete(targetId);
  } else {
    next.add(targetId);
  }
  return next;
}
