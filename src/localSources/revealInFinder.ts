import { isTauri } from '../platform/isTauri';

/** Im Finder zeigen geht nur in der macOS-App und nur für lokale Dateien mit bekanntem Pfad. */
export function canRevealInFinder(track: { localPath?: string }): boolean {
  return isTauri() && Boolean(track.localPath);
}

/**
 * Markiert die Datei im Finder. Das Backend lässt nur Dateien in freigegebenen Ordnern zu; liefert
 * `false` zurück, wenn das nicht klappt (Datei fehlt, Ordner nicht freigegeben, Browser-Version).
 */
export async function revealInFinder(path: string): Promise<boolean> {
  if (!isTauri()) {
    return false;
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('local_reveal', { path });
    return true;
  } catch {
    return false;
  }
}
