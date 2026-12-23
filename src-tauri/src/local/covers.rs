//! Cover-Cache: eingebettete Bilder werden einmal pro Inhalt als Datei im App-Cache-Verzeichnis
//! abgelegt (Dateiname = SHA-256 der Bytes, gekürzt). Gleiche Bytes ergeben denselben Dateinamen,
//! daher erzeugt ein Album mit 15 Titeln (oder dasselbe Cover in mehreren Alben) nur eine Datei.
//! Der Titel speichert nur den Dateinamen; die Webview lädt das Bild über das Protokoll
//! `coda-media` (siehe `media.rs`). Nichts liegt in IndexedDB.

use std::fs;
use std::io::{self, Write};
use std::path::Path;

use sha2::{Digest, Sha256};

/// Größere eingebettete Bilder (defekte Tags, Rohdaten) werden ignoriert.
pub const MAX_COVER_BYTES: usize = 16 * 1024 * 1024;
/// Länge des Hash-Anteils im Dateinamen (hex; 32 Zeichen = 128 Bit, Kollisionen praktisch ausgeschlossen).
const HASH_HEX_LEN: usize = 32;

/// Bildformat anhand der Magic Bytes (der MIME-Typ im Tag ist oft falsch). `None` = kein bekanntes Bild.
pub fn sniff_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("jpg")
    } else if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some("png")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("gif")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else if bytes.starts_with(b"BM") && bytes.len() > 14 {
        Some("bmp")
    } else {
        None
    }
}

pub fn content_type_for(extension: &str) -> &'static str {
    match extension {
        "jpg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        _ => "application/octet-stream",
    }
}

/// Ist `name` ein von `store_cover` erzeugter Dateiname? Verhindert Pfadtricks (`..`, `/`) im Protokoll.
pub fn is_valid_cover_name(name: &str) -> bool {
    let Some((hash, extension)) = name.split_once('.') else {
        return false;
    };
    hash.len() == HASH_HEX_LEN
        && hash.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        && matches!(extension, "jpg" | "png" | "gif" | "webp" | "bmp")
}

fn hash_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest
        .iter()
        .take(HASH_HEX_LEN / 2)
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Legt das Cover im Cache ab (falls noch nicht vorhanden) und gibt den Dateinamen zurück.
/// `Ok(None)`: kein erkennbares oder zu großes Bild.
pub fn store_cover(dir: &Path, bytes: &[u8]) -> io::Result<Option<String>> {
    if bytes.is_empty() || bytes.len() > MAX_COVER_BYTES {
        return Ok(None);
    }
    let Some(extension) = sniff_extension(bytes) else {
        return Ok(None);
    };
    let name = format!("{}.{extension}", hash_hex(bytes));
    let target = dir.join(&name);
    if target.exists() {
        return Ok(Some(name));
    }
    fs::create_dir_all(dir)?;
    // Erst in eine temporäre Datei, dann umbenennen: ein abgebrochener Scan hinterlässt kein halbes Bild.
    let temp = dir.join(format!("{name}.tmp"));
    {
        let mut file = fs::File::create(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }
    fs::rename(&temp, &target)?;
    Ok(Some(name))
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4];
    const JPG: &[u8] = &[0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3];

    #[test]
    fn identical_bytes_share_one_file() {
        let dir = tempfile::tempdir().unwrap();
        let a = store_cover(dir.path(), PNG).unwrap().unwrap();
        let b = store_cover(dir.path(), PNG).unwrap().unwrap();
        assert_eq!(a, b);
        assert!(a.ends_with(".png"));
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        assert_eq!(fs::read(dir.path().join(&a)).unwrap(), PNG);
    }

    #[test]
    fn different_bytes_get_different_files() {
        let dir = tempfile::tempdir().unwrap();
        let a = store_cover(dir.path(), PNG).unwrap().unwrap();
        let b = store_cover(dir.path(), JPG).unwrap().unwrap();
        assert_ne!(a, b);
        assert!(b.ends_with(".jpg"));
    }

    #[test]
    fn unknown_or_empty_data_is_ignored() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(store_cover(dir.path(), b"not an image").unwrap(), None);
        assert_eq!(store_cover(dir.path(), b"").unwrap(), None);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn stored_names_are_valid_and_tricks_are_not() {
        let dir = tempfile::tempdir().unwrap();
        let name = store_cover(dir.path(), PNG).unwrap().unwrap();
        assert!(is_valid_cover_name(&name));
        assert!(!is_valid_cover_name("../secret.png"));
        assert!(!is_valid_cover_name("a/b.png"));
        assert!(!is_valid_cover_name(&format!("{name}.tmp")));
        assert!(!is_valid_cover_name("abc.png"));
    }
}
