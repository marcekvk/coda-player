/** Eigener MIME-Typ für das Ziehen von Titeln; die Nutzlast ist ein JSON-Array von Titel-IDs. */
export const TRACK_DRAG_MIME = 'application/x-coda-tracks';

type DragData = Pick<DataTransfer, 'setData' | 'getData' | 'types'>;

export function setTrackDragData(dataTransfer: DragData, ids: readonly string[]): void {
  dataTransfer.setData(TRACK_DRAG_MIME, JSON.stringify(ids));
  // Firefox startet einen Drag nur, wenn mindestens ein Standardtyp gesetzt ist.
  dataTransfer.setData('text/plain', `${ids.length} Titel`);
}

/** Während `dragover` sind nur die Typen lesbar, nicht die Daten. */
export function hasTrackDragData(dataTransfer: Pick<DataTransfer, 'types'> | null): boolean {
  return dataTransfer !== null && Array.from(dataTransfer.types).includes(TRACK_DRAG_MIME);
}

export function getTrackDragData(dataTransfer: Pick<DataTransfer, 'getData'> | null): string[] {
  if (!dataTransfer) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(dataTransfer.getData(TRACK_DRAG_MIME));
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
