//! Teilen-Menü des Systems (macOS: `NSSharingServicePicker`) für reinen Text.
//!
//! Das Frontend (src/utils/share.ts) ruft `share_text` mit dem Text und dem Rechteck des Teilen-Knopfs
//! (CSS-Pixel relativ zur Webview) auf; das Menü erscheint an diesem Knopf. Auf anderen Systemen
//! liefert der Befehl `unsupported`, das Frontend kopiert dann in die Zwischenablage.
//!
//! Der Befehl braucht keine Capability-Berechtigung (eigener App-Befehl, wie `local_*`) und kann nur
//! das Menü mit dem übergebenen Text öffnen: kein Dateizugriff, keine Netzwerkzugriffe.

/// Längste Textlänge (Zeichen), die geteilt wird. Titel, Album und Interpret sind kurz; die Grenze
/// verhindert, dass eine fehlerhafte Eingabe das System-Menü mit Unmengen Text füttert.
pub const MAX_SHARE_CHARS: usize = 2000;

/// Bereinigt den Text für das Teilen: Zeilenenden vereinheitlichen, Ränder trimmen, auf
/// `MAX_SHARE_CHARS` Zeichen kürzen. Leere Texte ergeben `None`.
pub fn prepare_share_text(text: &str) -> Option<String> {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = normalized.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.chars().take(MAX_SHARE_CHARS).collect())
}

/// Rechteck des Anker-Elements in CSS-Pixeln (Ursprung oben links in der Webview).
#[derive(Clone, Copy, Debug, serde::Deserialize)]
pub struct AnchorRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Öffnet das Teilen-Menü des Systems mit `text`. Fehlercodes: `empty`, `unsupported`, `internal`.
#[tauri::command]
pub fn share_text(window: tauri::WebviewWindow, text: String, anchor: AnchorRect) -> Result<(), String> {
    let text = prepare_share_text(&text).ok_or_else(|| "empty".to_string())?;
    show_picker(&window, text, anchor)
}

#[cfg(target_os = "macos")]
fn show_picker(window: &tauri::WebviewWindow, text: String, anchor: AnchorRect) -> Result<(), String> {
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSSharingServicePicker, NSView};
    use objc2_foundation::{NSArray, NSPoint, NSRect, NSRectEdge, NSSize, NSString};

    // Der Zeiger wird als Zahl in den Hauptthread gereicht (Zeiger sind nicht `Send`). Das Fenster gehört
    // dem Hauptthread und lebt mindestens so lange wie dieser Aufruf in der Warteschlange steht, weil
    // `run_on_main_thread` an dasselbe Fenster gebunden ist.
    let view_addr = window.ns_view().map_err(|e| format!("internal: {e}"))? as usize;
    window
        .run_on_main_thread(move || {
            if MainThreadMarker::new().is_none() || view_addr == 0 {
                return;
            }
            // SAFETY: `ns_view` ist der Inhalts-View des Fensters (NSView) und wird nur auf dem Hauptthread benutzt.
            let view: &NSView = unsafe { &*(view_addr as *const NSView) };
            let item: Retained<NSString> = NSString::from_str(&text);
            let item_object: &AnyObject = &item;
            let items: Retained<NSArray<AnyObject>> = NSArray::from_slice(&[item_object]);
            // SAFETY: `items` enthält nur ein NSString-Objekt (erlaubt: NSPasteboardWriting).
            let picker = unsafe { NSSharingServicePicker::initWithItems(NSSharingServicePicker::alloc(), &items) };
            // Der View ist je nach Fenster gespiegelt (Ursprung unten) oder nicht; CSS-Koordinaten haben den Ursprung oben.
            let y = if view.isFlipped() {
                anchor.y
            } else {
                view.bounds().size.height - anchor.y - anchor.height
            };
            let rect = NSRect::new(NSPoint::new(anchor.x, y), NSSize::new(anchor.width.max(1.0), anchor.height.max(1.0)));
            picker.showRelativeToRect_ofView_preferredEdge(rect, view, NSRectEdge::MinY);
            // Das Menü bleibt offen, bis der Nutzer wählt oder abbricht; AppKit hält es dabei nicht
            // zuverlässig am Leben. Ein kleines Objekt pro Teilen-Vorgang wird bewusst nicht freigegeben.
            std::mem::forget(picker);
        })
        .map_err(|e| format!("internal: {e}"))
}

#[cfg(not(target_os = "macos"))]
fn show_picker(_window: &tauri::WebviewWindow, _text: String, _anchor: AnchorRect) -> Result<(), String> {
    Err("unsupported".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leere_texte_werden_abgelehnt() {
        assert_eq!(prepare_share_text(""), None);
        assert_eq!(prepare_share_text("  \n \r\n "), None);
    }

    #[test]
    fn zeilen_bleiben_erhalten_und_zeilenenden_werden_vereinheitlicht() {
        assert_eq!(prepare_share_text("Interpret\r\nAlbum\rTitel\n").as_deref(), Some("Interpret\nAlbum\nTitel"));
    }

    #[test]
    fn lange_texte_werden_nach_zeichen_gekuerzt() {
        let long = "ä".repeat(MAX_SHARE_CHARS + 10);
        let prepared = prepare_share_text(&long).unwrap();
        assert_eq!(prepared.chars().count(), MAX_SHARE_CHARS);
    }
}
