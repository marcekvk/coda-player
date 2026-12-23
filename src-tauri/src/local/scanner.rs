//! Ordner-Scan: durchsucht einen Quell-Ordner rekursiv nach Audiodateien und liest Tags nur für neue
//! oder geänderte Dateien. Der Kern (`scan`) kennt kein Tauri und ist deshalb direkt testbar; die
//! Befehle in `mod.rs` verbinden ihn mit Channel, Abbruch und Freigabeprüfung.
//!
//! Erkennung von Änderungen: Pfad + Größe + Änderungsdatum (mtime). Gleiche Werte wie beim letzten
//! Scan = unverändert, die Datei wird nicht geöffnet. Eine verschobene oder umbenannte Datei ist
//! für den Scan "alte Datei fehlt" + "neue Datei gefunden"; eine Zusammenführung über gleiche
//! Größe/Tags findet bewusst nicht statt.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use walkdir::WalkDir;

use super::covers;
use super::tags;

/// Unterstützte Endungen (klein geschrieben). Alles andere wird nur gezählt (`ignored`).
pub const AUDIO_EXTENSIONS: [&str; 9] = ["mp3", "m4a", "aac", "flac", "wav", "aiff", "aif", "ogg", "opus"];

/// Anzahl der Titel pro Batch-Ereignis. 500 Titel sind ca. 150 KB JSON: ein Ereignis ist klein genug,
/// um die Webview nicht zu blockieren, und groß genug, dass bei 20.000 Dateien nur ca. 40 Store-
/// Schreibvorgänge entstehen (statt 20.000).
pub const DEFAULT_BATCH_SIZE: usize = 500;
pub const DEFAULT_PROGRESS_INTERVAL: Duration = Duration::from_millis(200);
/// Höchstzahl der im Ergebnis genannten fehlerhaften Pfade (die Zahl der Fehler wird vollständig gezählt).
const MAX_ERROR_PATHS: usize = 20;

pub fn is_audio_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| AUDIO_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Liest eine einzelne Datei wie der Scan (Tags, Dauer, Cover); für den Import über den Dateidialog.
pub fn read_single(path: &Path, cover_dir: Option<&Path>) -> Option<ScannedTrack> {
    let meta = fs::metadata(path).ok()?;
    let path_str = path.to_str()?;
    let mut covers = CoverResolver::new(cover_dir);
    read_track(path, path_str, meta.len(), mtime_ms(&meta), &mut covers).ok()
}

fn is_hidden(name: &std::ffi::OsStr) -> bool {
    // Versteckte Dateien und Ordner (".DS_Store", AppleDouble "._Titel.mp3", ".Trashes", ".Spotlight-V100").
    name.to_str().map(|n| n.starts_with('.')).unwrap_or(false)
}

/// Bekannte Datei aus dem Store (für die Änderungserkennung).
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct KnownFile {
    pub path: String,
    /// Vorzeichenbehaftet, damit ein unbekannter Wert (-1) aus der Oberfläche nie das Lesen der Liste
    /// scheitern lässt; er stimmt mit keiner echten Größe überein und löst ein erneutes Lesen aus.
    pub size: i64,
    pub mtime_ms: i64,
    /// Zuletzt als fehlend markiert: taucht die Datei wieder auf, meldet der Scan sie in `restored`.
    #[serde(default)]
    pub missing: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScannedTrack {
    pub path: String,
    pub size: u64,
    pub mtime_ms: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artist: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album_artist: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub track_number: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disc_number: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub year: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub isrc: Option<String>,
    pub duration_sec: u32,
    /// Dateiname des Covers im Cover-Cache (siehe `covers.rs`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover: Option<String>,
}

#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScanCounts {
    /// Untersuchte Audiodateien (neu + geändert + unverändert + fehlerhaft).
    pub scanned: u64,
    /// Neue oder geänderte Dateien, deren Tags gelesen wurden.
    pub found: u64,
    pub unchanged: u64,
    /// Dateien mit nicht unterstützter Endung (nicht angezeigt, nur gezählt).
    pub ignored: u64,
    /// Nicht lesbare Dateien/Ordner; der Scan läuft weiter.
    pub errors: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ScanEvent {
    Progress(ScanCounts),
    Batch { tracks: Vec<ScannedTrack> },
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ScanSummary {
    pub cancelled: bool,
    #[serde(flatten)]
    pub counts: ScanCounts,
    /// Bekannte Dateien, die im Ordner nicht mehr vorhanden sind (nur bei vollständigem Durchlauf).
    pub missing: Vec<String>,
    /// Als fehlend markierte Dateien, die wieder da sind (und unverändert wirken).
    pub restored: Vec<String>,
    /// Die ersten fehlerhaften Pfade (zur Anzeige/Diagnose).
    pub error_paths: Vec<String>,
    pub duration_ms: u64,
}

pub struct ScanConfig {
    pub batch_size: usize,
    pub progress_interval: Duration,
    /// Ablageordner für Cover; `None` = Cover nicht extrahieren.
    pub cover_dir: Option<PathBuf>,
    /// Alle Tags neu lesen, auch wenn Größe und Datum unverändert sind.
    pub force: bool,
}

impl Default for ScanConfig {
    fn default() -> Self {
        Self {
            batch_size: DEFAULT_BATCH_SIZE,
            progress_interval: DEFAULT_PROGRESS_INTERVAL,
            cover_dir: None,
            force: false,
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum ScanError {
    /// Der Ordner existiert nicht (mehr) oder ist nicht lesbar, z. B. eine nicht angeschlossene Festplatte.
    RootUnavailable,
}

impl ScanError {
    pub fn code(&self) -> &'static str {
        match self {
            ScanError::RootUnavailable => "root_unavailable",
        }
    }
}

fn mtime_ms(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|time| match time.duration_since(UNIX_EPOCH) {
            Ok(after) => i64::try_from(after.as_millis()).ok(),
            Err(before) => i64::try_from(before.duration().as_millis()).ok().map(|ms| -ms),
        })
        .unwrap_or(0)
}

/// Albumschlüssel für den Cover-Abgleich: Album-Künstler (sonst Künstler) + Album, ohne Groß-/Kleinschreibung.
fn album_key(tags: &tags::ParsedTags) -> Option<String> {
    let album = tags.album.as_ref()?;
    let artist = tags
        .album_artist
        .as_ref()
        .or(tags.artist.as_ref())
        .map(String::as_str)
        .unwrap_or("");
    Some(format!("{}\u{1}{}", artist.to_lowercase(), album.to_lowercase()))
}

struct CoverResolver<'a> {
    dir: Option<&'a Path>,
    /// Album → Cover-Dateiname (oder `None`, wenn das Album kein Cover hat); pro Scan ein Eintrag je Album.
    albums: HashMap<String, Option<String>>,
}

impl<'a> CoverResolver<'a> {
    fn new(dir: Option<&'a Path>) -> Self {
        Self {
            dir,
            albums: HashMap::new(),
        }
    }

    fn extract(&self, dir: &Path, path: &Path) -> Option<String> {
        let with_cover = tags::read_tags(path, true).ok()?;
        let bytes = with_cover.cover?.0;
        covers::store_cover(dir, &bytes).ok().flatten()
    }

    /// Cover für `path`: Bekannte Alben nutzen den Eintrag des ersten Titels (ein Cover pro Album,
    /// die Bilddaten der übrigen Titel werden gar nicht gelesen); sonst wird das Bild gelesen und
    /// per Hash abgelegt.
    fn resolve(&mut self, path: &Path, parsed: &tags::ParsedTags) -> Option<String> {
        let dir = self.dir?;
        match album_key(parsed) {
            Some(key) => {
                if let Some(known) = self.albums.get(&key) {
                    return known.clone();
                }
                let name = self.extract(dir, path);
                self.albums.insert(key, name.clone());
                name
            }
            None => self.extract(dir, path),
        }
    }
}

fn read_track(
    path: &Path,
    path_str: &str,
    size: u64,
    mtime: i64,
    covers: &mut CoverResolver<'_>,
) -> Result<ScannedTrack, tags::TagError> {
    let parsed = tags::read_tags(path, false)?;
    let cover = covers.resolve(path, &parsed);
    Ok(ScannedTrack {
        path: path_str.to_owned(),
        size,
        mtime_ms: mtime,
        title: parsed.title,
        artist: parsed.artist,
        album: parsed.album,
        album_artist: parsed.album_artist,
        track_number: parsed.track_number,
        disc_number: parsed.disc_number,
        year: parsed.year,
        isrc: parsed.isrc,
        duration_sec: parsed.duration_sec,
        cover,
    })
}

/// Durchsucht `root` rekursiv. `known` sind die bereits indexierten Dateien dieser Quelle.
/// `cancel` wird zwischen zwei Dateien geprüft; bei Abbruch wird der laufende Batch noch gesendet,
/// aber keine Datei als fehlend gemeldet (der Durchlauf war unvollständig).
pub fn scan<F: FnMut(ScanEvent)>(
    root: &Path,
    known: &[KnownFile],
    cancel: &AtomicBool,
    config: &ScanConfig,
    mut emit: F,
) -> Result<ScanSummary, ScanError> {
    let started = Instant::now();
    // Ein nicht lesbarer Ordner (Festplatte abgezogen, Rechte entzogen) ist ein Fehler und kein
    // "alles gelöscht": sonst würde jeder Titel der Quelle als fehlend markiert.
    if !fs::metadata(root).map(|m| m.is_dir()).unwrap_or(false) || fs::read_dir(root).is_err() {
        return Err(ScanError::RootUnavailable);
    }

    let known_by_path: HashMap<&str, &KnownFile> = known
        .iter()
        .filter(|k| Path::new(&k.path).starts_with(root))
        .map(|k| (k.path.as_str(), k))
        .collect();
    let mut seen: HashSet<&str> = HashSet::new();
    let mut failed_paths: Vec<PathBuf> = Vec::new();

    let mut counts = ScanCounts::default();
    let mut summary = ScanSummary::default();
    let mut batch: Vec<ScannedTrack> = Vec::with_capacity(config.batch_size.min(1024));
    let mut covers = CoverResolver::new(config.cover_dir.as_deref());
    let mut last_progress = Instant::now();

    let walker = WalkDir::new(root)
        .follow_links(false)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(|entry| entry.depth() == 0 || !is_hidden(entry.file_name()));

    let flush = |batch: &mut Vec<ScannedTrack>, emit: &mut F| {
        if !batch.is_empty() {
            emit(ScanEvent::Batch {
                tracks: std::mem::take(batch),
            });
        }
    };
    let note_error = |counts: &mut ScanCounts, summary: &mut ScanSummary, path: &Path| {
        counts.errors += 1;
        if summary.error_paths.len() < MAX_ERROR_PATHS {
            summary.error_paths.push(path.to_string_lossy().into_owned());
        }
    };

    for entry in walker {
        if cancel.load(Ordering::Relaxed) {
            summary.cancelled = true;
            break;
        }
        let entry = match entry {
            Ok(entry) => entry,
            Err(error) => {
                // Nicht lesbarer Ordner oder Eintrag: weiter, aber dessen Inhalt gilt nicht als fehlend.
                if let Some(path) = error.path() {
                    failed_paths.push(path.to_path_buf());
                    note_error(&mut counts, &mut summary, path);
                } else {
                    counts.errors += 1;
                }
                continue;
            }
        };
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        if !is_audio_path(path) {
            counts.ignored += 1;
            continue;
        }
        let Some(path_str) = path.to_str() else {
            // Kein gültiges UTF-8: wäre in der Webview nicht adressierbar.
            counts.scanned += 1;
            note_error(&mut counts, &mut summary, path);
            continue;
        };
        let meta = match entry.metadata() {
            Ok(meta) => meta,
            Err(_) => {
                counts.scanned += 1;
                failed_paths.push(path.to_path_buf());
                note_error(&mut counts, &mut summary, path);
                continue;
            }
        };
        counts.scanned += 1;
        let size = meta.len();
        let signed_size = i64::try_from(size).unwrap_or(i64::MAX);
        let mtime = mtime_ms(&meta);

        if let Some(known_file) = known_by_path.get(path_str) {
            seen.insert(known_file.path.as_str());
            if !config.force && known_file.size == signed_size && known_file.mtime_ms == mtime {
                counts.unchanged += 1;
                if known_file.missing {
                    summary.restored.push(path_str.to_owned());
                }
                maybe_progress(&mut last_progress, config, &counts, &mut emit);
                continue;
            }
        }

        match read_track(path, path_str, size, mtime, &mut covers) {
            Ok(track) => {
                counts.found += 1;
                batch.push(track);
                if batch.len() >= config.batch_size {
                    flush(&mut batch, &mut emit);
                }
            }
            Err(_) => note_error(&mut counts, &mut summary, path),
        }
        maybe_progress(&mut last_progress, config, &counts, &mut emit);
    }

    flush(&mut batch, &mut emit);
    emit(ScanEvent::Progress(counts));

    if !summary.cancelled {
        let mut missing: Vec<String> = known_by_path
            .iter()
            .filter(|(path, _)| !seen.contains(*path))
            .filter(|(path, _)| {
                let path = Path::new(path);
                // Unter einem nicht lesbaren Ordner ist "nicht gesehen" kein Beweis für "gelöscht".
                !failed_paths.iter().any(|failed| path.starts_with(failed)) && fs::metadata(path).is_err()
            })
            .map(|(path, _)| (*path).to_owned())
            .collect();
        missing.sort();
        summary.missing = missing;
    }
    summary.counts = counts;
    summary.duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    Ok(summary)
}

fn maybe_progress<F: FnMut(ScanEvent)>(
    last: &mut Instant,
    config: &ScanConfig,
    counts: &ScanCounts,
    emit: &mut F,
) {
    if last.elapsed() >= config.progress_interval {
        *last = Instant::now();
        emit(ScanEvent::Progress(*counts));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local::testutil::{COVER_PNG, FIXTURE_FORMATS, TagSpec, tagged_fixture_named};
    use std::cell::RefCell;

    fn run(root: &Path, known: &[KnownFile], config: &ScanConfig) -> (ScanSummary, Vec<ScanEvent>) {
        let events = RefCell::new(Vec::new());
        let cancel = AtomicBool::new(false);
        let summary = scan(root, known, &cancel, config, |e| events.borrow_mut().push(e)).unwrap();
        (summary, events.into_inner())
    }

    fn tracks_of(events: &[ScanEvent]) -> Vec<ScannedTrack> {
        events
            .iter()
            .flat_map(|e| match e {
                ScanEvent::Batch { tracks } => tracks.clone(),
                _ => Vec::new(),
            })
            .collect()
    }

    fn known_of(tracks: &[ScannedTrack]) -> Vec<KnownFile> {
        tracks
            .iter()
            .map(|t| KnownFile {
                path: t.path.clone(),
                size: t.size as i64,
                mtime_ms: t.mtime_ms,
                missing: false,
            })
            .collect()
    }

    fn library(root: &Path) {
        tagged_fixture_named(root, "A/Album1/01 eins.mp3", "mp3", &TagSpec::basic("Eins", "Band A", "Album1"));
        tagged_fixture_named(root, "A/Album1/02 zwei.mp3", "mp3", &TagSpec::basic("Zwei", "Band A", "Album1"));
        tagged_fixture_named(root, "B/Tief/Noch tiefer/drei.flac", "flac", &TagSpec::basic("Drei", "Band B", "Album2"));
        // Nicht unterstützt bzw. versteckt: zählen als ignoriert bzw. fehlen ganz.
        std::fs::write(root.join("A/Album1/cover.jpg"), b"jpg").unwrap();
        std::fs::write(root.join("A/notiz.txt"), b"text").unwrap();
        std::fs::write(root.join("B/Lied.m4p"), b"geschuetzt").unwrap();
        std::fs::write(root.join("A/Album1/._01 eins.mp3"), b"appledouble").unwrap();
        std::fs::write(root.join(".DS_Store"), b"x").unwrap();
    }

    #[test]
    fn scans_recursively_and_ignores_other_files() {
        let dir = tempfile::tempdir().unwrap();
        library(dir.path());
        let (summary, events) = run(dir.path(), &[], &ScanConfig::default());
        let tracks = tracks_of(&events);
        assert_eq!(tracks.len(), 3);
        assert_eq!(summary.counts.found, 3);
        assert_eq!(summary.counts.scanned, 3);
        assert_eq!(summary.counts.unchanged, 0);
        assert_eq!(summary.counts.errors, 0);
        // cover.jpg, notiz.txt, Lied.m4p; versteckte Dateien zählen nicht.
        assert_eq!(summary.counts.ignored, 3);
        assert!(!summary.cancelled);
        assert!(tracks.iter().any(|t| t.title.as_deref() == Some("Drei") && t.path.ends_with("Noch tiefer/drei.flac")));
        assert!(tracks.iter().all(|t| t.duration_sec >= 1 && t.size > 0));
    }

    #[test]
    fn every_supported_format_is_found() {
        let dir = tempfile::tempdir().unwrap();
        for format in FIXTURE_FORMATS {
            tagged_fixture_named(dir.path(), &format!("x/titel.{format}"), format, &TagSpec::basic("T", "K", "A"));
        }
        // Zusätzliche Endungen: aac wie m4a nicht erzeugbar (leere Datei = Fehler), aif/GROSS prüfen die Endungslogik.
        std::fs::copy(
            crate::local::testutil::fixture_path("aiff"),
            dir.path().join("x/kurz.AIF"),
        )
        .unwrap();
        let (summary, events) = run(dir.path(), &[], &ScanConfig::default());
        assert_eq!(tracks_of(&events).len(), FIXTURE_FORMATS.len() + 1);
        assert_eq!(summary.counts.errors, 0);
    }

    #[test]
    fn second_scan_reads_nothing_unchanged() {
        let dir = tempfile::tempdir().unwrap();
        library(dir.path());
        let (_, events) = run(dir.path(), &[], &ScanConfig::default());
        let known = known_of(&tracks_of(&events));

        let (summary, events) = run(dir.path(), &known, &ScanConfig::default());
        assert_eq!(summary.counts.unchanged, 3);
        assert_eq!(summary.counts.found, 0);
        assert!(tracks_of(&events).is_empty());
        assert!(summary.missing.is_empty());
    }

    #[test]
    fn changed_new_and_missing_files_are_reported() {
        let dir = tempfile::tempdir().unwrap();
        library(dir.path());
        let (_, events) = run(dir.path(), &[], &ScanConfig::default());
        let known = known_of(&tracks_of(&events));

        // geändert: andere Größe; neu: weitere Datei; fehlend: umbenannt.
        let changed = dir.path().join("A/Album1/01 eins.mp3");
        tagged_fixture_named(dir.path(), "A/Album1/01 eins.mp3", "mp3", &TagSpec::basic("Eins neu", "Band A", "Album1").with_cover(COVER_PNG));
        assert_ne!(std::fs::metadata(&changed).unwrap().len() as i64, known.iter().find(|k| k.path.ends_with("01 eins.mp3")).unwrap().size);
        tagged_fixture_named(dir.path(), "A/Album1/04 neu.mp3", "mp3", &TagSpec::basic("Neu", "Band A", "Album1"));
        let renamed_from = dir.path().join("B/Tief/Noch tiefer/drei.flac");
        std::fs::rename(&renamed_from, dir.path().join("B/Tief/Noch tiefer/drei-umbenannt.flac")).unwrap();

        let (summary, events) = run(dir.path(), &known, &ScanConfig::default());
        let titles: Vec<_> = tracks_of(&events).iter().filter_map(|t| t.title.clone()).collect();
        assert!(titles.contains(&"Eins neu".to_string()), "{titles:?}");
        assert!(titles.contains(&"Neu".to_string()));
        // Die umbenannte Datei erscheint als neue Datei; die alte als fehlend (keine Verschieben-Erkennung).
        assert!(titles.contains(&"Drei".to_string()));
        assert_eq!(summary.counts.unchanged, 1);
        assert_eq!(summary.missing, vec![renamed_from.to_string_lossy().into_owned()]);
    }

    #[test]
    fn restored_files_are_reported() {
        let dir = tempfile::tempdir().unwrap();
        library(dir.path());
        let (_, events) = run(dir.path(), &[], &ScanConfig::default());
        let mut known = known_of(&tracks_of(&events));
        known[0].missing = true;
        let restored_path = known[0].path.clone();
        let (summary, _) = run(dir.path(), &known, &ScanConfig::default());
        assert_eq!(summary.restored, vec![restored_path]);
    }

    #[test]
    fn unknown_size_in_the_known_list_triggers_a_reread_instead_of_failing() {
        let json = r#"[{"path":"/x/a.mp3","size":-1,"mtimeMs":-1,"missing":false}]"#;
        let parsed: Vec<KnownFile> = serde_json::from_str(json).unwrap();
        assert_eq!(parsed[0].size, -1);

        let dir = tempfile::tempdir().unwrap();
        library(dir.path());
        let (_, events) = run(dir.path(), &[], &ScanConfig::default());
        let mut known = known_of(&tracks_of(&events));
        for entry in &mut known {
            entry.size = -1;
            entry.mtime_ms = -1;
        }
        let (summary, _) = run(dir.path(), &known, &ScanConfig::default());
        assert_eq!(summary.counts.found, 3);
    }

    #[test]
    fn force_rereads_unchanged_files() {
        let dir = tempfile::tempdir().unwrap();
        library(dir.path());
        let (_, events) = run(dir.path(), &[], &ScanConfig::default());
        let known = known_of(&tracks_of(&events));
        let config = ScanConfig {
            force: true,
            ..ScanConfig::default()
        };
        let (summary, events) = run(dir.path(), &known, &config);
        assert_eq!(summary.counts.found, 3);
        assert_eq!(tracks_of(&events).len(), 3);
    }

    #[test]
    fn unavailable_root_is_an_error_and_never_marks_files_missing() {
        let dir = tempfile::tempdir().unwrap();
        let gone = dir.path().join("Festplatte");
        let known = vec![KnownFile {
            path: gone.join("a.mp3").to_string_lossy().into_owned(),
            size: 1,
            mtime_ms: 1,
            missing: false,
        }];
        let cancel = AtomicBool::new(false);
        let result = scan(&gone, &known, &cancel, &ScanConfig::default(), |_| {});
        assert_eq!(result.unwrap_err(), ScanError::RootUnavailable);
    }

    #[test]
    fn files_of_other_roots_are_never_reported_missing() {
        let dir = tempfile::tempdir().unwrap();
        library(dir.path());
        let other = vec![KnownFile {
            path: "/ein/ganz/anderer/Ordner/x.mp3".into(),
            size: 1,
            mtime_ms: 1,
            missing: false,
        }];
        let (summary, _) = run(dir.path(), &other, &ScanConfig::default());
        assert!(summary.missing.is_empty());
    }

    #[test]
    fn unreadable_file_is_counted_and_the_scan_continues() {
        let dir = tempfile::tempdir().unwrap();
        library(dir.path());
        std::fs::write(dir.path().join("A/kaputt.mp3"), b"kein audio, nur text").unwrap();
        std::fs::write(dir.path().join("A/leer.flac"), b"").unwrap();
        let (summary, events) = run(dir.path(), &[], &ScanConfig::default());
        assert_eq!(tracks_of(&events).len(), 3);
        assert_eq!(summary.counts.errors, 2);
        assert_eq!(summary.counts.scanned, 5);
        assert_eq!(summary.error_paths.len(), 2);
        assert!(summary.error_paths.iter().any(|p| p.ends_with("kaputt.mp3")));
    }

    #[test]
    fn broken_known_file_is_not_flagged_missing() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("A")).unwrap();
        let broken = dir.path().join("A/kaputt.mp3");
        std::fs::write(&broken, b"kein audio").unwrap();
        let known = vec![KnownFile {
            path: broken.to_string_lossy().into_owned(),
            size: 1,
            mtime_ms: 1,
            missing: false,
        }];
        let (summary, _) = run(dir.path(), &known, &ScanConfig::default());
        assert!(summary.missing.is_empty());
        assert_eq!(summary.counts.errors, 1);
    }

    #[cfg(unix)]
    #[test]
    fn files_under_an_unreadable_folder_are_not_flagged_missing() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        library(dir.path());
        let (_, events) = run(dir.path(), &[], &ScanConfig::default());
        let known = known_of(&tracks_of(&events));

        let locked = dir.path().join("B");
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
        let (summary, _) = run(dir.path(), &known, &ScanConfig::default());
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
        // Als root (CI) greift die Sperre nicht; dann gibt es nichts zu prüfen.
        if summary.counts.errors > 0 {
            assert!(summary.missing.is_empty(), "{:?}", summary.missing);
        }
    }

    #[test]
    fn batches_respect_the_batch_size() {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..7 {
            tagged_fixture_named(dir.path(), &format!("a/{i:02}.mp3"), "mp3", &TagSpec::basic("T", "K", "A"));
        }
        let config = ScanConfig {
            batch_size: 3,
            ..ScanConfig::default()
        };
        let (_, events) = run(dir.path(), &[], &config);
        let sizes: Vec<usize> = events
            .iter()
            .filter_map(|e| match e {
                ScanEvent::Batch { tracks } => Some(tracks.len()),
                _ => None,
            })
            .collect();
        assert_eq!(sizes, vec![3, 3, 1]);
    }

    #[test]
    fn progress_is_monotonic_and_ends_with_the_final_counts() {
        let dir = tempfile::tempdir().unwrap();
        library(dir.path());
        let config = ScanConfig {
            progress_interval: Duration::ZERO,
            ..ScanConfig::default()
        };
        let (summary, events) = run(dir.path(), &[], &config);
        let progress: Vec<ScanCounts> = events
            .iter()
            .filter_map(|e| match e {
                ScanEvent::Progress(c) => Some(*c),
                _ => None,
            })
            .collect();
        assert!(progress.len() >= 3, "{progress:?}");
        assert!(progress.windows(2).all(|w| w[0].scanned <= w[1].scanned && w[0].found <= w[1].found));
        assert_eq!(*progress.last().unwrap(), summary.counts);
    }

    #[test]
    fn cancel_stops_early_flushes_the_batch_and_reports_nothing_missing() {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..10 {
            tagged_fixture_named(dir.path(), &format!("a/{i:02}.mp3"), "mp3", &TagSpec::basic("T", "K", "A"));
        }
        let (_, events) = run(dir.path(), &[], &ScanConfig::default());
        let mut known = known_of(&tracks_of(&events));
        known.push(KnownFile {
            path: dir.path().join("a/geloescht.mp3").to_string_lossy().into_owned(),
            size: 1,
            mtime_ms: 1,
            missing: false,
        });

        let cancel = AtomicBool::new(false);
        let seen_batches = RefCell::new(0usize);
        let config = ScanConfig {
            batch_size: 2,
            force: true,
            ..ScanConfig::default()
        };
        let summary = scan(dir.path(), &known, &cancel, &config, |event| {
            if let ScanEvent::Batch { .. } = event {
                *seen_batches.borrow_mut() += 1;
                if *seen_batches.borrow() == 2 {
                    cancel.store(true, Ordering::Relaxed);
                }
            }
        })
        .unwrap();
        assert!(summary.cancelled);
        assert!(summary.counts.found < 10, "{:?}", summary.counts);
        assert!(summary.counts.found >= 4);
        assert!(summary.missing.is_empty(), "unvollständiger Lauf darf nichts als fehlend melden");
    }

    #[test]
    fn cancel_before_start_reads_nothing() {
        let dir = tempfile::tempdir().unwrap();
        library(dir.path());
        let cancel = AtomicBool::new(true);
        let summary = scan(dir.path(), &[], &cancel, &ScanConfig::default(), |_| {}).unwrap();
        assert!(summary.cancelled);
        assert_eq!(summary.counts.scanned, 0);
    }

    #[test]
    fn covers_are_extracted_once_per_album() {
        let dir = tempfile::tempdir().unwrap();
        let cache = tempfile::tempdir().unwrap();
        let root = dir.path();
        // Album 1: nur der erste Titel trägt ein Cover; die anderen erben es (ein Cover pro Album).
        tagged_fixture_named(root, "a/01.mp3", "mp3", &TagSpec::basic("1", "Band", "Album1").with_cover(COVER_PNG));
        tagged_fixture_named(root, "a/02.mp3", "mp3", &TagSpec::basic("2", "Band", "Album1"));
        // Album 2 hat dieselben Cover-Bytes: gleiche Datei im Cache.
        tagged_fixture_named(root, "b/01.mp3", "mp3", &TagSpec::basic("3", "Band", "Album2").with_cover(COVER_PNG));
        // Album 3 ohne Cover.
        tagged_fixture_named(root, "c/01.mp3", "mp3", &TagSpec::basic("4", "Band", "Album3"));
        let config = ScanConfig {
            cover_dir: Some(cache.path().to_path_buf()),
            ..ScanConfig::default()
        };
        let (_, events) = run(root, &[], &config);
        let tracks = tracks_of(&events);
        let cover_of = |title: &str| {
            tracks
                .iter()
                .find(|t| t.title.as_deref() == Some(title))
                .unwrap()
                .cover
                .clone()
        };
        let first = cover_of("1").expect("Cover des ersten Titels");
        assert_eq!(cover_of("2"), Some(first.clone()));
        assert_eq!(cover_of("3"), Some(first));
        assert_eq!(cover_of("4"), None);
        assert_eq!(std::fs::read_dir(cache.path()).unwrap().count(), 1);
    }

    #[test]
    fn no_cover_dir_means_no_covers() {
        let dir = tempfile::tempdir().unwrap();
        tagged_fixture_named(dir.path(), "a.mp3", "mp3", &TagSpec::basic("1", "B", "A").with_cover(COVER_PNG));
        let (_, events) = run(dir.path(), &[], &ScanConfig::default());
        assert_eq!(tracks_of(&events)[0].cover, None);
    }

    /// Messung (nicht Teil des normalen Laufs): `cargo test scan_speed -- --ignored --nocapture`.
    /// Synthetische Bibliothek aus Kopien einer getaggten Datei, auf der lokalen (schnellen) Platte;
    /// echte Festplatten und große Dateien sind langsamer, weil dort der Dateizugriff überwiegt.
    #[test]
    #[ignore = "Messung, kein Test"]
    fn scan_speed_synthetic_library() {
        let dir = tempfile::tempdir().unwrap();
        let cache = tempfile::tempdir().unwrap();
        let original = tagged_fixture_named(dir.path(), "orig.mp3", "mp3", &TagSpec::basic("T", "K", "A").with_cover(COVER_PNG));
        let files: u32 = 3000;
        for i in 0..files {
            let target = dir.path().join(format!("Künstler {}/Album {}/{i:05}.mp3", i % 100, i % 300));
            std::fs::create_dir_all(target.parent().unwrap()).unwrap();
            std::fs::copy(&original, target).unwrap();
        }
        std::fs::remove_file(&original).unwrap();
        let config = ScanConfig {
            cover_dir: Some(cache.path().to_path_buf()),
            ..ScanConfig::default()
        };
        let started = Instant::now();
        let (summary, events) = run(dir.path(), &[], &config);
        let full = started.elapsed();
        let known = known_of(&tracks_of(&events));
        let started = Instant::now();
        let (again, _) = run(dir.path(), &known, &config);
        let incremental = started.elapsed();
        println!(
            "scan_speed: {files} Dateien: Vollscan {full:?} ({:.0} Dateien/s), erneuter Scan ohne Änderung {incremental:?} ({:.0} Dateien/s); Cover-Dateien: {}",
            f64::from(files) / full.as_secs_f64(),
            f64::from(files) / incremental.as_secs_f64(),
            std::fs::read_dir(cache.path()).unwrap().count(),
        );
        assert_eq!(summary.counts.found, u64::from(files));
        assert_eq!(again.counts.unchanged, u64::from(files));
    }
}
