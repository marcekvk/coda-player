//! Freigegebene Quell-Ordner ("Roots"). Nur Pfade unterhalb dieser Ordner dürfen gescannt und über das
//! Protokoll `coda-media` ausgeliefert werden. Ein Root entsteht ausschließlich über den nativen
//! Ordnerdialog (Nutzeraktion) und wird in einer Datei im App-Datenverzeichnis gemerkt, damit er
//! nach einem Neustart sofort gilt, ohne dass die Webview Pfade vorgeben kann.
//!
//! Zu jedem Root wird ein sicherheitsgeprüftes Lesezeichen gespeichert (`bookmarks.rs`). Im App Sandbox
//! öffnet erst das Lesezeichen nach einem Neustart wieder den Zugriff; ohne Sandbox reicht der Pfad.
//! Alte Dateien mit reinen Pfaden werden weiter gelesen und beim nächsten Speichern ergänzt.

use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::RwLock;

use serde::{Deserialize, Serialize};

use super::bookmarks;

#[derive(Serialize, Deserialize)]
#[serde(untagged)]
enum StoredRoot {
    /// Altes Format: nur der Pfad.
    Path(String),
    WithBookmark {
        path: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        bookmark: Option<String>,
    },
}

#[derive(Serialize, Deserialize, Default)]
struct RootsFile {
    roots: Vec<StoredRoot>,
}

#[derive(Default)]
struct Roots {
    paths: Vec<PathBuf>,
    /// Lesezeichen je Root (fehlt, wenn das System keins liefern konnte).
    bookmarks: HashMap<PathBuf, Vec<u8>>,
}

pub struct RootRegistry {
    file: PathBuf,
    roots: RwLock<Roots>,
}

impl RootRegistry {
    /// Lädt die gespeicherten Roots und öffnet über ihre Lesezeichen den Zugriff; eine fehlende oder
    /// defekte Datei ergibt eine leere Liste. Lässt sich ein Lesezeichen nicht auflösen (Ordner gelöscht,
    /// Festplatte abgezogen), bleibt der gespeicherte Pfad stehen, damit die Oberfläche die Quelle als
    /// nicht erreichbar zeigen kann.
    pub fn load(file: PathBuf) -> Self {
        let stored = fs::read_to_string(&file)
            .ok()
            .and_then(|text| serde_json::from_str::<RootsFile>(&text).ok())
            .map(|parsed| parsed.roots)
            .unwrap_or_default();

        let mut roots = Roots::default();
        let mut changed = false;
        for entry in stored {
            let (raw_path, bookmark) = match entry {
                StoredRoot::Path(path) => (path, None),
                StoredRoot::WithBookmark { path, bookmark } => {
                    (path, bookmark.as_deref().and_then(bookmarks::from_hex))
                }
            };
            let stored_path = PathBuf::from(raw_path);
            if !stored_path.is_absolute() {
                continue;
            }
            let resolved = bookmark.as_deref().and_then(bookmarks::resolve);
            let (path, bookmark) = match (resolved, bookmark) {
                (Some(resolved), Some(old)) => {
                    let path = fs::canonicalize(&resolved.path).unwrap_or(resolved.path);
                    if resolved.stale || path != stored_path {
                        // Ordner verschoben oder umbenannt: Lesezeichen erneuern, solange der Zugriff offen ist.
                        changed = true;
                        let fresh = bookmarks::create(&path).unwrap_or(old);
                        (path, Some(fresh))
                    } else {
                        (path, Some(old))
                    }
                }
                (None, Some(old)) => (stored_path, Some(old)),
                // Altes Format (oder nie ein Lesezeichen erhalten): jetzt anlegen, falls der Pfad lesbar ist.
                (_, None) => {
                    let fresh = bookmarks::create(&stored_path);
                    changed |= fresh.is_some();
                    (stored_path, fresh)
                }
            };
            if roots.paths.contains(&path) {
                continue;
            }
            if let Some(bookmark) = bookmark {
                roots.bookmarks.insert(path.clone(), bookmark);
            }
            roots.paths.push(path);
        }

        let registry = Self {
            file,
            roots: RwLock::new(roots),
        };
        if changed {
            // Nicht kritisch: scheitert das Speichern, wird beim nächsten Start erneut ergänzt.
            let _ = registry.persist();
        }
        registry
    }

    pub fn list(&self) -> Vec<PathBuf> {
        self.roots.read().map(|r| r.paths.clone()).unwrap_or_default()
    }

    /// Gehört `canonical` (bereits kanonisiert) zu einem freigegebenen Ordner?
    pub fn allows(&self, canonical: &Path) -> bool {
        self.roots
            .read()
            .map(|roots| roots.paths.iter().any(|root| canonical.starts_with(root)))
            .unwrap_or(false)
    }

    /// Gibt einen kanonisierten Ordner frei (idempotent) und speichert die Liste. Muss aufgerufen werden,
    /// solange der Zugriff besteht (direkt nach dem Dialog), damit das Lesezeichen angelegt werden kann.
    pub fn add(&self, canonical: PathBuf) -> io::Result<()> {
        {
            let mut roots = self
                .roots
                .write()
                .map_err(|_| io::Error::other("lock poisoned"))?;
            if roots.paths.contains(&canonical) {
                if roots.bookmarks.contains_key(&canonical) {
                    return Ok(());
                }
            } else {
                roots.paths.push(canonical.clone());
            }
            if let Some(bookmark) = bookmarks::create(&canonical) {
                roots.bookmarks.insert(canonical, bookmark);
            }
        }
        self.persist()
    }

    /// Nimmt die Freigabe zurück (nicht vorhanden: nichts passiert).
    pub fn remove(&self, canonical: &Path) -> io::Result<()> {
        {
            let mut roots = self
                .roots
                .write()
                .map_err(|_| io::Error::other("lock poisoned"))?;
            let before = roots.paths.len();
            roots.paths.retain(|r| r != canonical);
            if roots.paths.len() == before {
                return Ok(());
            }
            roots.bookmarks.remove(canonical);
        }
        self.persist()
    }

    fn persist(&self) -> io::Result<()> {
        let snapshot = {
            let roots = self
                .roots
                .read()
                .map_err(|_| io::Error::other("lock poisoned"))?;
            RootsFile {
                roots: roots
                    .paths
                    .iter()
                    .filter_map(|p| {
                        Some(StoredRoot::WithBookmark {
                            path: p.to_str()?.to_owned(),
                            bookmark: roots.bookmarks.get(p).map(|b| bookmarks::to_hex(b)),
                        })
                    })
                    .collect(),
            }
        };
        if let Some(parent) = self.file.parent() {
            fs::create_dir_all(parent)?;
        }
        let temp = self.file.with_extension("json.tmp");
        fs::write(&temp, serde_json::to_vec_pretty(&snapshot).map_err(io::Error::other)?)?;
        fs::rename(&temp, &self.file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_only_paths_below_a_root() {
        let dir = tempfile::tempdir().unwrap();
        let registry = RootRegistry::load(dir.path().join("roots.json"));
        let root = dir.path().join("Musik");
        registry.add(root.clone()).unwrap();
        assert!(registry.allows(&root));
        assert!(registry.allows(&root.join("a").join("b.mp3")));
        assert!(!registry.allows(&dir.path().join("Musik2").join("b.mp3")));
        assert!(!registry.allows(dir.path()));
    }

    #[test]
    fn roots_survive_a_restart_and_can_be_removed() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("data").join("roots.json");
        let root = dir.path().join("Musik");
        let registry = RootRegistry::load(file.clone());
        registry.add(root.clone()).unwrap();
        registry.add(root.clone()).unwrap();
        assert_eq!(registry.list().len(), 1);

        let reloaded = RootRegistry::load(file.clone());
        assert!(reloaded.allows(&root.join("x.mp3")));
        reloaded.remove(&root).unwrap();
        assert!(!reloaded.allows(&root.join("x.mp3")));
        assert!(RootRegistry::load(file).list().is_empty());
    }

    #[test]
    fn broken_file_yields_no_roots() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("roots.json");
        fs::write(&file, "{ kaputt").unwrap();
        assert!(RootRegistry::load(file).list().is_empty());
    }

    #[test]
    fn relative_paths_in_the_file_are_ignored() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("roots.json");
        fs::write(&file, r#"{"roots":["relativ/pfad","/abs/pfad"]}"#).unwrap();
        let registry = RootRegistry::load(file);
        assert_eq!(registry.list(), vec![PathBuf::from("/abs/pfad")]);
    }

    #[test]
    fn old_files_with_plain_paths_still_load() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("roots.json");
        let root = fs::canonicalize(dir.path()).unwrap().join("Musik");
        fs::create_dir_all(&root).unwrap();
        fs::write(&file, format!(r#"{{"roots":["{}"]}}"#, root.display())).unwrap();
        let registry = RootRegistry::load(file.clone());
        assert!(registry.allows(&root.join("a.mp3")));
        // Nach dem Laden steht der Root im neuen Format in der Datei.
        let text = fs::read_to_string(&file).unwrap();
        assert!(text.contains("\"path\""), "{text}");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn bookmark_is_saved_and_used_after_restart() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("roots.json");
        let root = fs::canonicalize(dir.path()).unwrap().join("Musik");
        fs::create_dir_all(&root).unwrap();
        RootRegistry::load(file.clone()).add(root.clone()).unwrap();
        assert!(fs::read_to_string(&file).unwrap().contains("\"bookmark\""));

        // Ordner umbenannt: das Lesezeichen findet ihn unter dem neuen Pfad.
        let renamed = root.with_file_name("Musik neu");
        fs::rename(&root, &renamed).unwrap();
        let reloaded = RootRegistry::load(file);
        assert_eq!(reloaded.list(), vec![renamed.clone()]);
        assert!(reloaded.allows(&renamed.join("a.mp3")));
    }
}
