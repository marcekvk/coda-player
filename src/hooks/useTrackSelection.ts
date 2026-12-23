import { useCallback, useEffect, useMemo, useState } from 'react';
import { applySelectionClick } from '../utils/selection';

export interface TrackSelection {
  /** Ausgewählte IDs in Anzeigereihenfolge; nur sichtbare Titel. */
  selectedIds: string[];
  isSelected: (id: string) => boolean;
  /** Klick auf eine Checkbox; `shiftKey` wählt den Bereich ab dem zuletzt angeklickten Titel. */
  toggle: (id: string, shiftKey: boolean) => void;
  selectAll: () => void;
  clear: () => void;
  allSelected: boolean;
}

/**
 * Mehrfachauswahl über eine geordnete Liste sichtbarer Titel. Verschwindet ein Titel aus der
 * Liste (Suche, Filter, Löschen), fällt er aus der Auswahl.
 */
export function useTrackSelection(visibleIds: readonly string[]): TrackSelection {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [anchorId, setAnchorId] = useState<string | null>(null);

  useEffect(() => {
    const visible = new Set(visibleIds);
    setSelected((prev) => {
      const pruned = [...prev].filter((id) => visible.has(id));
      return pruned.length === prev.size ? prev : new Set(pruned);
    });
    setAnchorId((prev) => (prev !== null && !visible.has(prev) ? null : prev));
  }, [visibleIds]);

  const selectedIds = useMemo(
    () => visibleIds.filter((id) => selected.has(id)),
    [visibleIds, selected],
  );

  const toggle = useCallback(
    (id: string, shiftKey: boolean) => {
      setSelected((prev) => applySelectionClick(prev, visibleIds, anchorId, id, shiftKey));
      setAnchorId(id);
    },
    [visibleIds, anchorId],
  );

  const selectAll = useCallback(() => setSelected(new Set(visibleIds)), [visibleIds]);
  const clear = useCallback(() => {
    setSelected(new Set());
    setAnchorId(null);
  }, []);

  return {
    selectedIds,
    isSelected: (id) => selected.has(id),
    toggle,
    selectAll,
    clear,
    allSelected: visibleIds.length > 0 && selectedIds.length === visibleIds.length,
  };
}
