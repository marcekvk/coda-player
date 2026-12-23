//! App-Icon (Dock/Cmd-Tab) zur Laufzeit wechseln (macOS: `NSApplication.setApplicationIconImage`, derselbe Aufruf, den
//! Tauri selbst für das Dev-Icon nutzt).
//!
//! Das Frontend ruft `set_app_icon` mit `dark` oder `light` auf (die Wahl im Profil, bei „Automatisch“ das wirksame
//! Erscheinungsbild; siehe src/theme/useAppIcon.ts). Die beiden 512-px-PNGs sind zur Compile-Zeit eingebettet: kein
//! Dateizugriff, keine Capability-Berechtigung (eigener App-Befehl, wie `share_text`), keine Eingabe außer dem
//! Variantennamen. Das Icon im Bundle (Finder, Programme-Ordner) bleibt das der Icon-Dateien in `icons/`
//! (Standard: dunkles Logo); der Laufzeit-Wechsel betrifft nur das Dock-Symbol der laufenden App.

const DARK_PNG: &[u8] = include_bytes!("../../public/brand/coda-app-dark-512.png");
const LIGHT_PNG: &[u8] = include_bytes!("../../public/brand/coda-app-light-512.png");

/// Die PNG-Daten der Variante (`dark` oder `light`); alles andere ist ungültig.
pub fn icon_bytes(variant: &str) -> Option<&'static [u8]> {
    match variant {
        "dark" => Some(DARK_PNG),
        "light" => Some(LIGHT_PNG),
        _ => None,
    }
}

/// Setzt das Dock-Icon. Fehlercodes: `invalid-variant`, `unsupported` (nicht macOS), `internal`.
#[tauri::command]
pub fn set_app_icon(app: tauri::AppHandle, variant: String) -> Result<(), String> {
    let bytes = icon_bytes(&variant).ok_or_else(|| "invalid-variant".to_string())?;
    apply(&app, bytes)
}

#[cfg(target_os = "macos")]
fn apply(app: &tauri::AppHandle, bytes: &'static [u8]) -> Result<(), String> {
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;

    app.run_on_main_thread(move || {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let data = NSData::with_bytes(bytes);
        let Some(image) = NSImage::initWithData(NSImage::alloc(), &data) else {
            return;
        };
        // SAFETY: Hauptthread (`mtm`), gültiges NSImage; `Some` ist erlaubt (nur `None` ist unsicher dokumentiert).
        unsafe { NSApplication::sharedApplication(mtm).setApplicationIconImage(Some(&image)) };
    })
    .map_err(|e| format!("internal: {e}"))
}

#[cfg(not(target_os = "macos"))]
fn apply(_app: &tauri::AppHandle, _bytes: &'static [u8]) -> Result<(), String> {
    Err("unsupported".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG_MAGIC: &[u8] = &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];

    #[test]
    fn both_variants_are_distinct_pngs() {
        let dark = icon_bytes("dark").expect("dark");
        let light = icon_bytes("light").expect("light");
        assert!(dark.starts_with(PNG_MAGIC) && light.starts_with(PNG_MAGIC));
        assert_ne!(dark, light);
    }

    #[test]
    fn unknown_variants_are_rejected() {
        for variant in ["", "auto", "Dark", "../dark", "gold"] {
            assert!(icon_bytes(variant).is_none(), "{variant}");
        }
    }
}
