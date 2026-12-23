//! Import einzelner Audiodateien über den Dateidialog: verbinden (Pfad merken, nichts bewegen),
//! kopieren oder verschieben in den Musikordner (`<Musikordner>/<Künstler>/<Album>/<Datei>`).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// Längste Namenskomponente in Zeichen (Dateisysteme begrenzen Namen).
const MAX_COMPONENT_CHARS: usize = 120;
const UNKNOWN_COMPONENT: &str = "Unbekannt";

/// Ordnernamen ohne Pfadtrenner und Steuerzeichen; leer wird "Unbekannt".
pub fn sanitize_component(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| if c.is_control() || "/\\:*?\"<>|".contains(c) { '_' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').trim();
    let limited: String = trimmed.chars().take(MAX_COMPONENT_CHARS).collect();
    if limited.is_empty() {
        UNKNOWN_COMPONENT.to_string()
    } else {
        limited
    }
}

/// Zielordner für eine Datei im Musikordner: `<Künstler>/<Album>`.
pub fn target_dir(library: &Path, artist: &str, album: &str) -> PathBuf {
    library.join(sanitize_component(artist)).join(sanitize_component(album))
}

/// Ein freier Pfad im Ordner: `Name.mp3`, sonst `Name (2).mp3`, `Name (3).mp3`, …
pub fn unique_path(dir: &Path, file_name: &str) -> PathBuf {
    let candidate = dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }
    let path = Path::new(file_name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or(file_name);
    let ext = path.extension().and_then(|e| e.to_str());
    for n in 2u32.. {
        let name = match ext {
            Some(ext) => format!("{stem} ({n}).{ext}"),
            None => format!("{stem} ({n})"),
        };
        let candidate = dir.join(name);
        if !candidate.exists() {
            return candidate;
        }
    }
    unreachable!("ein freier Name findet sich immer")
}

/// Kopiert oder verschiebt eine Datei an `to`. Beim Verschieben über Laufwerksgrenzen wird kopiert
/// und danach das Original entfernt.
pub fn transfer(from: &Path, to: &Path, move_file: bool) -> io::Result<()> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    if move_file && fs::rename(from, to).is_ok() {
        return Ok(());
    }
    fs::copy(from, to)?;
    if move_file && let Err(error) = fs::remove_file(from) {
        // Quelle nicht löschbar (z. B. im App Sandbox ohne Schreibrecht auf ihren Ordner): die Kopie
        // wieder entfernen, damit kein halber Umzug mit doppelter Datei zurückbleibt.
        let _ = fs::remove_file(to);
        return Err(error);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_removes_path_separators_and_empty_names() {
        assert_eq!(sanitize_component("AC/DC"), "AC_DC");
        assert_eq!(sanitize_component("  ..  "), UNKNOWN_COMPONENT);
        assert_eq!(sanitize_component("Song: \"Live\""), "Song_ _Live_");
        assert_eq!(sanitize_component(&"x".repeat(300)).chars().count(), MAX_COMPONENT_CHARS);
    }

    #[test]
    fn unique_path_adds_a_counter_instead_of_overwriting() {
        let dir = tempfile::tempdir().unwrap();
        let first = unique_path(dir.path(), "a.mp3");
        assert_eq!(first, dir.path().join("a.mp3"));
        fs::write(&first, b"x").unwrap();
        assert_eq!(unique_path(dir.path(), "a.mp3"), dir.path().join("a (2).mp3"));
    }

    #[test]
    fn copy_keeps_the_original_and_move_removes_it() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("src.mp3");
        fs::write(&src, b"audio").unwrap();

        let copied = dir.path().join("lib").join("c.mp3");
        transfer(&src, &copied, false).unwrap();
        assert!(src.exists());
        assert_eq!(fs::read(&copied).unwrap(), b"audio");

        let moved = dir.path().join("lib").join("m.mp3");
        transfer(&src, &moved, true).unwrap();
        assert!(!src.exists());
        assert_eq!(fs::read(&moved).unwrap(), b"audio");
    }

    #[cfg(unix)]
    #[test]
    fn failed_move_leaves_no_copy_behind() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let locked = dir.path().join("gesperrt");
        fs::create_dir_all(&locked).unwrap();
        let source = locked.join("a.mp3");
        fs::write(&source, b"x").unwrap();
        // Andere Festplatte simulieren geht nicht; ein schreibgeschützter Quellordner lässt rename und
        // remove_file scheitern, copy aber gelingen.
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).unwrap();
        let dest = dir.path().join("Bibliothek").join("a.mp3");
        let result = transfer(&source, &dest, true);
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(result.is_err());
        assert!(source.exists());
        assert!(!dest.exists());
    }
}
