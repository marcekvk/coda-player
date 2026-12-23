//! Sicherheitsgeprüfte Lesezeichen (security-scoped bookmarks) für freigegebene Ordner und Dateien.
//!
//! Im App Sandbox (Pflicht im Mac App Store) gilt der Zugriff auf einen im Dialog gewählten Ordner nur
//! bis zum Beenden der App. Damit eine Quelle nach dem Neustart weiter lesbar ist, legt `create` beim
//! Freigeben ein Lesezeichen an; `resolve` löst es beim Start wieder auf und öffnet den Zugriff
//! (`startAccessingSecurityScopedResource`). Der Zugriff bleibt bis zum Beenden der App offen.
//!
//! Ohne Sandbox (Entwicklung mit `tauri dev`) funktioniert das genauso, ist aber nicht nötig: Schlägt
//! etwas fehl, arbeitet die Registry einfach mit dem Pfad weiter. Auf anderen Plattformen sind beide
//! Funktionen ohne Wirkung.

use std::path::{Path, PathBuf};

/// Ergebnis von `resolve`: der aktuelle Pfad und ob das Lesezeichen erneuert werden sollte.
pub struct Resolved {
    pub path: PathBuf,
    pub stale: bool,
}

/// Legt ein Lesezeichen mit Lese- und Schreibrecht an. `None`, wenn das System keins liefert.
#[cfg(target_os = "macos")]
pub fn create(path: &Path) -> Option<Vec<u8>> {
    use objc2_foundation::{NSString, NSURL, NSURLBookmarkCreationOptions};

    let url = NSURL::fileURLWithPath(&NSString::from_str(path.to_str()?));
    url.bookmarkDataWithOptions_includingResourceValuesForKeys_relativeToURL_error(
        NSURLBookmarkCreationOptions::WithSecurityScope,
        None,
        None,
    )
    .ok()
    .map(|data| data.to_vec())
}

/// Löst ein Lesezeichen auf und öffnet den Zugriff. `None`: ungültig oder Ziel nicht mehr vorhanden.
#[cfg(target_os = "macos")]
pub fn resolve(bookmark: &[u8]) -> Option<Resolved> {
    use objc2::runtime::Bool;
    use objc2_foundation::{NSData, NSURL, NSURLBookmarkResolutionOptions};

    let data = NSData::with_bytes(bookmark);
    let mut stale = Bool::NO;
    // SAFETY: `stale` lebt über den Aufruf hinaus; die übrigen Argumente sind gültige Objekte bzw. None.
    let url = unsafe {
        NSURL::URLByResolvingBookmarkData_options_relativeToURL_bookmarkDataIsStale_error(
            &data,
            NSURLBookmarkResolutionOptions::WithSecurityScope,
            None,
            &mut stale,
        )
    }
    .ok()?;
    // SAFETY: einfacher Methodenaufruf auf einer gültigen Datei-URL. Ein `false` heißt nur, dass kein
    // Sandbox-Zugriff nötig oder möglich war; der Pfad wird trotzdem zurückgegeben (ohne Sandbox reicht er).
    let _ = unsafe { url.startAccessingSecurityScopedResource() };
    let path = PathBuf::from(url.path()?.to_string());
    Some(Resolved {
        path,
        stale: stale.as_bool(),
    })
}

#[cfg(not(target_os = "macos"))]
pub fn create(_path: &Path) -> Option<Vec<u8>> {
    None
}

#[cfg(not(target_os = "macos"))]
pub fn resolve(_bookmark: &[u8]) -> Option<Resolved> {
    None
}

/// Lesezeichen als Hex-Text für die JSON-Datei (kein zusätzliches Paket nötig).
pub fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn from_hex(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) {
        return None;
    }
    (0..text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(text.get(i..i + 2)?, 16).ok())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hex_round_trip_and_invalid_input() {
        let bytes = vec![0u8, 1, 0xab, 0xff];
        assert_eq!(to_hex(&bytes), "0001abff");
        assert_eq!(from_hex("0001abff"), Some(bytes));
        assert_eq!(from_hex("abc"), None);
        assert_eq!(from_hex("zz"), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn bookmark_resolves_to_the_same_folder() {
        let dir = tempfile::tempdir().unwrap();
        let folder = std::fs::canonicalize(dir.path()).unwrap().join("Musik");
        std::fs::create_dir_all(&folder).unwrap();
        let bookmark = create(&folder).expect("Lesezeichen");
        let resolved = resolve(&bookmark).expect("aufgelöst");
        assert_eq!(std::fs::canonicalize(resolved.path).unwrap(), folder);
    }
}
