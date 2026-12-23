/**
 * Verschiebt `movedIds` (in ihrer bisherigen Reihenfolge) an die Einfügemarke `insertIndex`
 * (0 = ganz vorn, `list.length` = ans Ende; bezogen auf die Liste vor dem Verschieben).
 * Unbekannte IDs werden ignoriert. Gibt die gleiche Liste zurück, wenn sich nichts ändert.
 */
export function moveIds(list: readonly string[], movedIds: readonly string[], insertIndex: number): string[] {
  const moving = new Set(movedIds);
  const moved = list.filter((id) => moving.has(id));
  if (moved.length === 0) {
    return [...list];
  }
  const marker = Math.min(Math.max(Math.trunc(insertIndex), 0), list.length);
  const movedBeforeMarker = list.slice(0, marker).filter((id) => moving.has(id)).length;
  const rest = list.filter((id) => !moving.has(id));
  const target = marker - movedBeforeMarker;
  return [...rest.slice(0, target), ...moved, ...rest.slice(target)];
}

/** Wie `moveIds`, aber `toIndex` ist die Position des Titels in der Liste nach dem Verschieben. */
export function moveId(list: readonly string[], id: string, toIndex: number): string[] {
  const from = list.indexOf(id);
  if (from === -1) {
    return [...list];
  }
  const target = Math.min(Math.max(Math.trunc(toIndex), 0), list.length - 1);
  return moveIds(list, [id], target > from ? target + 1 : target);
}
