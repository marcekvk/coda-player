//! Lokale Ordner-Quellen: Ordner werden an Ort und Stelle indexiert (nichts wird kopiert), Tags
//! werden hier in Rust gelesen, und die Wiedergabe läuft direkt vom Dateipfad über das Protokoll
//! `coda-media`.
//!
//! Sicherheitsmodell: Die Webview bekommt keinerlei Dateisystem-Rechte (weder `fs`- noch
//! `asset`-Scope). Sie kann nur diese Befehle aufrufen, und die arbeiten ausschließlich mit
//! Ordnern, die der Nutzer im nativen Ordnerdialog gewählt hat (`roots.rs`).

pub mod bookmarks;
pub mod covers;
pub mod import;
pub mod media;
pub mod roots;
pub mod scanner;
pub mod tags;
#[cfg(test)]
mod testutil;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_dialog::DialogExt;

use roots::RootRegistry;
use scanner::{KnownFile, ScanConfig, ScanEvent, ScanSummary, ScannedTrack};

/// Name des URI-Schemas (muss mit `MEDIA_PROTOCOL` in `src/localSources/tauriLocal.ts` übereinstimmen).
pub const MEDIA_SCHEME: &str = "coda-media";

struct Inner {
    roots: RootRegistry,
    cover_dir: PathBuf,
    /// Laufende Scans: Scan-ID -> Abbruch-Flag. Höchstens ein Scan gleichzeitig (Festplatten-E/A).
    scans: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

#[derive(Clone)]
pub struct LocalState(Arc<Inner>);

impl LocalState {
    pub fn new(roots_file: PathBuf, cover_dir: PathBuf) -> Self {
        Self(Arc::new(Inner {
            roots: RootRegistry::load(roots_file),
            cover_dir,
            scans: Mutex::new(HashMap::new()),
        }))
    }

    /// Initialisiert den Zustand aus den App-Verzeichnissen (Daten: freigegebene Ordner; Cache: Cover).
    pub fn from_app<R: Runtime>(app: &AppHandle<R>) -> Result<Self, tauri::Error> {
        let data = app.path().app_data_dir()?;
        let cache = app.path().app_cache_dir()?;
        Ok(Self::new(data.join("local_roots.json"), cache.join("covers")))
    }

    /// Status einer Datei, aber nur für Pfade unterhalb freigegebener Ordner: für alle anderen lautet
    /// die Antwort immer `Denied`, damit die Webview nicht die Existenz beliebiger Dateien erfragen kann.
    pub fn file_status(&self, path: &str) -> FileStatus {
        let requested = Path::new(path);
        match std::fs::canonicalize(requested) {
            Ok(canonical) => {
                if !self.0.roots.allows(&canonical) {
                    FileStatus::Denied
                } else if std::fs::metadata(&canonical).map(|m| m.is_file()).unwrap_or(false) {
                    FileStatus::Ok
                } else {
                    FileStatus::Missing
                }
            }
            // Nicht auflösbar (Datei gelöscht, Festplatte abgezogen): "fehlt" nur, wenn der Pfad
            // ohnehin zu einem freigegebenen Ordner gehört.
            Err(_) if requested.is_absolute() && self.0.roots.allows(requested) => FileStatus::Missing,
            Err(_) => FileStatus::Denied,
        }
    }

    pub fn serve(&self, method: &str, uri_path: &str, range: Option<&str>) -> media::MediaResponse {
        media::serve(method, uri_path, range, &self.0.roots, &self.0.cover_dir)
    }
}

/// Entfernt die Scan-Registrierung auch bei vorzeitigem Verlassen (Fehler, Panic im Thread).
struct ScanGuard {
    state: LocalState,
    id: String,
}

impl Drop for ScanGuard {
    fn drop(&mut self) {
        if let Ok(mut scans) = self.state.0.scans.lock() {
            scans.remove(&self.id);
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedFolder {
    pub path: String,
    pub name: String,
}

fn path_string(path: &Path) -> Result<String, String> {
    path.to_str().map(str::to_owned).ok_or_else(|| "invalid_path".to_string())
}

/// Öffnet den nativen Ordnerdialog und gibt den gewählten Ordner frei. `title` kommt übersetzt aus
/// der Oberfläche. `None`: Dialog abgebrochen.
#[tauri::command]
pub async fn local_pick_folder(
    app: AppHandle,
    state: State<'_, LocalState>,
    title: String,
) -> Result<Option<PickedFolder>, String> {
    let dialog_app = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        dialog_app
            .dialog()
            .file()
            .set_title(title)
            .set_can_create_directories(false)
            .blocking_pick_folder()
    })
    .await
    .map_err(|_| "internal".to_string())?;
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|_| "invalid_path".to_string())?;
    let canonical = std::fs::canonicalize(&path).map_err(|_| "root_unavailable".to_string())?;
    if !canonical.is_dir() {
        return Err("root_unavailable".into());
    }
    state.0.roots.add(canonical.clone()).map_err(|_| "roots_not_saved".to_string())?;
    let name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .map(str::to_owned)
        .unwrap_or_else(|| canonical.to_string_lossy().into_owned());
    Ok(Some(PickedFolder {
        path: path_string(&canonical)?,
        name,
    }))
}

/// Gibt die Freigabe eines Ordners zurück (beim Entfernen einer Quelle). Dateien bleiben unberührt.
#[tauri::command]
pub fn local_forget_root(state: State<'_, LocalState>, path: String) -> Result<(), String> {
    let canonical = std::fs::canonicalize(&path).unwrap_or_else(|_| PathBuf::from(&path));
    state.0.roots.remove(&canonical).map_err(|_| "roots_not_saved".to_string())
}

/// Alle freigegebenen Ordner (kanonische Pfade); die Oberfläche erkennt daran Quellen ohne Freigabe.
#[tauri::command]
pub fn local_list_roots(state: State<'_, LocalState>) -> Vec<String> {
    state
        .0
        .roots
        .list()
        .iter()
        .filter_map(|p| p.to_str().map(str::to_owned))
        .collect()
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum FileStatus {
    Ok,
    Missing,
    Denied,
}

/// Prüft, ob die Datei eines Titels erreichbar ist (für die Fehlermeldung bei der Wiedergabe).
#[tauri::command]
pub fn local_file_status(state: State<'_, LocalState>, path: String) -> FileStatus {
    state.file_status(&path)
}

/// Zeigt eine Musikdatei im Finder (markiert sie in ihrem Ordner). Nur für Dateien unterhalb freigegebener
/// Ordner, damit die Webview nicht beliebige Pfade anzeigen lassen kann.
#[tauri::command]
pub fn local_reveal(state: State<'_, LocalState>, path: String) -> Result<(), String> {
    let canonical = std::fs::canonicalize(&path).map_err(|_| "missing".to_string())?;
    if !state.0.roots.allows(&canonical) {
        return Err("not_authorized".to_string());
    }
    tauri_plugin_opener::reveal_item_in_dir(&canonical).map_err(|e| format!("internal: {e}"))
}

/// Scannt einen freigegebenen Ordner im Hintergrund-Thread. Fortschritt und Titel-Batches gehen über
/// `on_event`; das Ergebnis (Summe, fehlende/wieder vorhandene Dateien) ist der Rückgabewert.
/// Fehlercodes: `scan_busy`, `root_unavailable`, `not_authorized`, `internal`.
#[tauri::command]
pub async fn local_scan(
    state: State<'_, LocalState>,
    scan_id: String,
    root: String,
    known: Vec<KnownFile>,
    force: bool,
    on_event: Channel<ScanEvent>,
) -> Result<ScanSummary, String> {
    let state = state.inner().clone();
    let canonical = std::fs::canonicalize(&root).map_err(|_| "root_unavailable".to_string())?;
    if !state.0.roots.allows(&canonical) {
        return Err("not_authorized".into());
    }

    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut scans = state.0.scans.lock().map_err(|_| "internal".to_string())?;
        if !scans.is_empty() {
            return Err("scan_busy".into());
        }
        scans.insert(scan_id.clone(), cancel.clone());
    }
    let guard = ScanGuard {
        state: state.clone(),
        id: scan_id,
    };

    let config = ScanConfig {
        cover_dir: Some(state.0.cover_dir.clone()),
        force,
        ..ScanConfig::default()
    };
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        scanner::scan(&canonical, &known, &cancel, &config, |event| {
            // Eine geschlossene Webview ist kein Grund, den Scan zu verwerfen; Senden darf scheitern.
            let _ = on_event.send(event);
        })
    })
    .await
    .map_err(|_| "internal".to_string())?
    .map_err(|e| e.code().to_string())
}

/// Ergebnis eines Imports für eine Datei: Pfad (nach Verbinden/Kopieren/Verschieben) und Titel-Daten.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportItem {
    pub source_path: String,
    pub path: Option<String>,
    pub track: Option<ScannedTrack>,
    pub error: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum ImportMode {
    Link,
    Copy,
    Move,
}

impl ImportMode {
    fn parse(raw: &str) -> Option<Self> {
        match raw {
            "link" => Some(Self::Link),
            "copy" => Some(Self::Copy),
            "move" => Some(Self::Move),
            _ => None,
        }
    }
}

/// Öffnet den nativen Dateidialog für Audiodateien (Mehrfachauswahl). `None`: abgebrochen.
#[tauri::command]
pub async fn local_pick_audio_files(app: AppHandle, title: String) -> Result<Option<Vec<String>>, String> {
    let dialog_app = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        dialog_app
            .dialog()
            .file()
            .set_title(title)
            .add_filter("Audio", &scanner::AUDIO_EXTENSIONS)
            .blocking_pick_files()
    })
    .await
    .map_err(|_| "internal".to_string())?;
    let Some(files) = picked else {
        return Ok(None);
    };
    let mut paths = Vec::with_capacity(files.len());
    for file in files {
        let path = file.into_path().map_err(|_| "invalid_path".to_string())?;
        paths.push(path_string(&path)?);
    }
    Ok(Some(paths))
}

/// Importiert Dateien: `link` merkt sich nur den Pfad (Freigabe der Datei), `copy` und `move` legen sie
/// unter `library/<Künstler>/<Album>/` ab. Die Ergebnisse kommen einzeln zurück, ein Fehler stoppt nicht.
#[tauri::command]
pub async fn local_import_files(
    state: State<'_, LocalState>,
    paths: Vec<String>,
    mode: String,
    library: Option<String>,
) -> Result<Vec<ImportItem>, String> {
    let mode = ImportMode::parse(&mode).ok_or_else(|| "invalid_mode".to_string())?;
    let state = state.inner().clone();
    let library = match (mode, library) {
        (ImportMode::Link, _) => None,
        (_, None) => return Err("library_missing".into()),
        (_, Some(library)) => {
            let canonical = std::fs::canonicalize(&library).map_err(|_| "root_unavailable".to_string())?;
            if !canonical.is_dir() || !state.0.roots.allows(&canonical) {
                return Err("not_authorized".into());
            }
            Some(canonical)
        }
    };
    tauri::async_runtime::spawn_blocking(move || {
        Ok(paths
            .iter()
            .map(|path| import_one(&state, path, mode, library.as_deref()))
            .collect())
    })
    .await
    .map_err(|_| "internal".to_string())?
}

fn import_one(state: &LocalState, source: &str, mode: ImportMode, library: Option<&Path>) -> ImportItem {
    let failed = |code: &str| ImportItem {
        source_path: source.to_owned(),
        path: None,
        track: None,
        error: Some(code.to_owned()),
    };
    let Ok(canonical) = std::fs::canonicalize(source) else {
        return failed("file_unavailable");
    };
    if !canonical.is_file() || !scanner::is_audio_path(&canonical) {
        return failed("not_audio");
    }
    let final_path = match (mode, library) {
        (ImportMode::Link, _) => {
            if state.0.roots.add(canonical.clone()).is_err() {
                return failed("roots_not_saved");
            }
            canonical.clone()
        }
        // Liegt die Datei schon im Musikordner, bleibt sie dort.
        (_, Some(library)) if canonical.starts_with(library) => canonical.clone(),
        (_, Some(library)) => {
            let tags = tags::read_tags(&canonical, false).ok();
            let artist = tags
                .as_ref()
                .and_then(|t| t.album_artist.clone().or_else(|| t.artist.clone()))
                .unwrap_or_default();
            let album = tags.as_ref().and_then(|t| t.album.clone()).unwrap_or_default();
            let Some(file_name) = canonical.file_name().and_then(|n| n.to_str()) else {
                return failed("invalid_path");
            };
            let dest = import::unique_path(&import::target_dir(library, &artist, &album), file_name);
            if import::transfer(&canonical, &dest, mode == ImportMode::Move).is_err() {
                return failed("transfer_failed");
            }
            dest
        }
        (_, None) => return failed("library_missing"),
    };
    let Some(track) = scanner::read_single(&final_path, Some(&state.0.cover_dir)) else {
        return failed("unreadable");
    };
    ImportItem {
        source_path: source.to_owned(),
        path: path_string(&final_path).ok(),
        track: Some(track),
        error: None,
    }
}

/// Bricht den Scan mit dieser ID ab (unbekannte ID: nichts passiert).
#[tauri::command]
pub fn local_scan_cancel(state: State<'_, LocalState>, scan_id: String) {
    if let Ok(scans) = state.0.scans.lock()
        && let Some(flag) = scans.get(&scan_id)
    {
        flag.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn state() -> (tempfile::TempDir, LocalState, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let base = fs::canonicalize(dir.path()).unwrap();
        let root = base.join("Musik");
        fs::create_dir_all(&root).unwrap();
        let state = LocalState::new(base.join("roots.json"), base.join("covers"));
        state.0.roots.add(root.clone()).unwrap();
        (dir, state, root)
    }

    #[test]
    fn file_status_distinguishes_ok_missing_and_denied() {
        let (dir, state, root) = state();
        let file = root.join("a.mp3");
        fs::write(&file, b"x").unwrap();
        assert_eq!(state.file_status(file.to_str().unwrap()), FileStatus::Ok);
        assert_eq!(state.file_status(root.join("weg.mp3").to_str().unwrap()), FileStatus::Missing);

        // Außerhalb der Roots gibt es keine Auskunft über die Existenz: existent wie nicht existent = Denied.
        let outside = dir.path().join("Privat");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("geheim.mp3"), b"x").unwrap();
        assert_eq!(state.file_status(outside.join("geheim.mp3").to_str().unwrap()), FileStatus::Denied);
        assert_eq!(state.file_status(outside.join("nichts.mp3").to_str().unwrap()), FileStatus::Denied);
        assert_eq!(state.file_status("relativ/pfad.mp3"), FileStatus::Denied);
    }

    #[test]
    fn serve_goes_through_the_registered_roots_only() {
        let (dir, state, root) = state();
        let file = root.join("a.flac");
        fs::write(&file, b"daten").unwrap();
        let encoded = |p: &Path| {
            format!("/{}", percent_encoding::utf8_percent_encode(p.to_str().unwrap(), percent_encoding::NON_ALPHANUMERIC))
        };
        assert_eq!(state.serve("GET", &encoded(&file), None).status(), tauri::http::StatusCode::OK);
        let outside = dir.path().join("x.flac");
        fs::write(&outside, b"daten").unwrap();
        assert_eq!(state.serve("GET", &encoded(&outside), None).status(), tauri::http::StatusCode::FORBIDDEN);
    }
}
