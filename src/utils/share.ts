import { isTauri } from '../platform/isTauri';

/** Ergebnis eines Teilen-Versuchs: das System-Menü wurde geöffnet, der Text liegt in der Zwischenablage, oder nichts ging. */
export type ShareOutcome = 'menu' | 'copied' | 'failed';

/** Rechteck des Auslösers in CSS-Pixeln (Ursprung oben links im Fenster), an dem das System-Menü erscheint. */
export interface ShareAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function anchorOf(element: Element | null | undefined): ShareAnchor {
  const rect = element?.getBoundingClientRect();
  return { x: rect?.left ?? 0, y: rect?.top ?? 0, width: rect?.width ?? 1, height: rect?.height ?? 1 };
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Zugriff verweigert (z. B. ohne Nutzeraktion): unten der alte Weg.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Teilt reinen Text. In der macOS-App öffnet der Rust-Befehl `share_text` das Teilen-Menü des Systems
 * (`NSSharingServicePicker`, siehe src-tauri/src/share.rs); scheitert er, und überall sonst (Browser), wird der Text
 * in die Zwischenablage kopiert. `navigator.share` wird bewusst nicht benutzt: ob die WKWebView der App es
 * bereitstellt und wirklich ein Menü zeigt, ist nicht belegt. Es gibt nie einen Scheinerfolg: 'copied' heißt, der
 * Text liegt in der Zwischenablage, 'menu' heißt, das Menü wurde geöffnet.
 */
export async function shareText(text: string, anchor: ShareAnchor): Promise<ShareOutcome> {
  if (text.trim() === '') {
    return 'failed';
  }
  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('share_text', { text, anchor });
      return 'menu';
    } catch {
      // Weiter mit der Zwischenablage.
    }
  }
  return (await copyToClipboard(text)) ? 'copied' : 'failed';
}
