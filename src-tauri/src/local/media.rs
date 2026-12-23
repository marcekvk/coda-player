//! Eigenes URI-Schema `coda-media` für die Wiedergabe direkt vom Dateipfad (Bereichsanfragen) und
//! für Cover aus dem Cache.
//!
//! Warum nicht das eingebaute Asset-Protokoll (`convertFileSrc` + `assetProtocol.scope`)? Dessen
//! Scope lässt sich zur Laufzeit nur erweitern (`allow_directory`), nicht zurücknehmen: ein
//! `forbid_directory` hätte Vorrang und würde ein späteres erneutes Hinzufügen desselben Ordners
//! blockieren. Außerdem müsste der Scope nach jedem Start aus der Webview neu gesetzt werden,
//! die Webview würde also selbst bestimmen, was lesbar ist. Hier gilt stattdessen: ausgeliefert wird
//! nur, was (1) eine Audiodatei mit unterstützter Endung unterhalb eines Roots ist, den der Nutzer
//! per Ordnerdialog freigegeben hat (`roots.rs`), nach `canonicalize` (Symlinks aus dem Root
//! heraus werden so blockiert), oder (2) ein vom Cover-Cache erzeugter Dateiname.
//! Die Rücknahme einer Freigabe wirkt sofort. Es werden keine fs-Berechtigungen für die Webview
//! benötigt.
//!
//! URL-Form (macOS): `coda-media://localhost/<encodeURIComponent(pfad)>`; Cover: `…/c%2F<name>`.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use percent_encoding::percent_decode_str;
use tauri::http::{Response, StatusCode, header};

use super::covers;
use super::roots::RootRegistry;
use super::scanner::is_audio_path;

/// Höchstgröße einer Antwort. WebKit fragt Medien in Bereichen an; offene Bereiche ("bytes=N-")
/// werden auf diese Größe gekürzt, damit nie eine ganze FLAC-Datei im Speicher landet.
pub const MAX_CHUNK_BYTES: u64 = 4 * 1024 * 1024;
/// Anfragen ganz ohne Range-Header (z. B. ein <img>) bekommen kleine Dateien komplett.
const MAX_FULL_RESPONSE_BYTES: u64 = 32 * 1024 * 1024;

pub type MediaResponse = Response<Vec<u8>>;

#[derive(Debug, PartialEq, Eq)]
pub enum RangeError {
    Unsatisfiable,
}

/// Wertet einen einzelnen `Range: bytes=…`-Header aus. Gibt den inklusiven Bereich zurück, bereits
/// auf die Dateigröße und `MAX_CHUNK_BYTES` begrenzt. `Ok(None)`: kein (oder ein nicht unterstützter,
/// z. B. mehrteiliger) Range-Header, dann gilt die ganze Datei.
pub fn parse_range(header: Option<&str>, total: u64) -> Result<Option<(u64, u64)>, RangeError> {
    let Some(value) = header else {
        return Ok(None);
    };
    let Some(spec) = value.trim().strip_prefix("bytes=") else {
        return Ok(None);
    };
    if spec.contains(',') {
        return Ok(None);
    }
    let Some((start_text, end_text)) = spec.split_once('-') else {
        return Ok(None);
    };
    if total == 0 {
        return Err(RangeError::Unsatisfiable);
    }
    let (start, end) = if start_text.is_empty() {
        // "bytes=-N": die letzten N Bytes.
        let suffix: u64 = end_text.parse().map_err(|_| RangeError::Unsatisfiable)?;
        if suffix == 0 {
            return Err(RangeError::Unsatisfiable);
        }
        (total.saturating_sub(suffix), total - 1)
    } else {
        let start: u64 = start_text.parse().map_err(|_| RangeError::Unsatisfiable)?;
        let end = if end_text.is_empty() {
            total - 1
        } else {
            end_text.parse::<u64>().map_err(|_| RangeError::Unsatisfiable)?.min(total - 1)
        };
        (start, end)
    };
    if start >= total || start > end {
        return Err(RangeError::Unsatisfiable);
    }
    Ok(Some((start, end.min(start + MAX_CHUNK_BYTES - 1))))
}

pub fn audio_content_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("mp3") => "audio/mpeg",
        Some("m4a") => "audio/mp4",
        Some("aac") => "audio/aac",
        Some("flac") => "audio/flac",
        Some("wav") => "audio/wav",
        Some("aiff") | Some("aif") => "audio/aiff",
        Some("ogg") => "audio/ogg",
        Some("opus") => "audio/ogg; codecs=opus",
        _ => "application/octet-stream",
    }
}

fn empty(status: StatusCode) -> MediaResponse {
    Response::builder()
        .status(status)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(Vec::new())
        .expect("static response")
}

/// Löst den URL-Pfad (ohne führenden Schrägstrich, noch kodiert) zu einer auslieferbaren Datei auf.
fn resolve(
    encoded_path: &str,
    roots: &RootRegistry,
    cover_dir: &Path,
) -> Result<(PathBuf, &'static str), StatusCode> {
    let decoded = percent_decode_str(encoded_path)
        .decode_utf8()
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    if decoded.contains('\0') {
        return Err(StatusCode::BAD_REQUEST);
    }

    if let Some(name) = decoded.strip_prefix("c/") {
        if !covers::is_valid_cover_name(name) {
            return Err(StatusCode::NOT_FOUND);
        }
        let extension = name.rsplit('.').next().unwrap_or_default();
        return Ok((cover_dir.join(name), covers::content_type_for(extension)));
    }

    let requested = Path::new(decoded.as_ref());
    if !requested.is_absolute() || !is_audio_path(requested) {
        return Err(StatusCode::FORBIDDEN);
    }
    // Erst kanonisieren (löst "..", "." und Symlinks auf), dann gegen die Roots prüfen.
    let canonical = std::fs::canonicalize(requested).map_err(|_| StatusCode::NOT_FOUND)?;
    if !roots.allows(&canonical) || !is_audio_path(&canonical) {
        return Err(StatusCode::FORBIDDEN);
    }
    let content_type = audio_content_type(&canonical);
    Ok((canonical, content_type))
}

/// Beantwortet eine Anfrage an `coda-media`. Rein synchron (Dateizugriff); der Aufrufer führt sie
/// in einem Hintergrund-Thread aus.
pub fn serve(
    method: &str,
    uri_path: &str,
    range_header: Option<&str>,
    roots: &RootRegistry,
    cover_dir: &Path,
) -> MediaResponse {
    if method != "GET" && method != "HEAD" {
        return empty(StatusCode::METHOD_NOT_ALLOWED);
    }
    let encoded = uri_path.strip_prefix('/').unwrap_or(uri_path);
    let (path, content_type) = match resolve(encoded, roots, cover_dir) {
        Ok(found) => found,
        Err(status) => return empty(status),
    };

    let mut file = match File::open(&path) {
        Ok(file) => file,
        Err(error) => {
            return empty(match error.kind() {
                std::io::ErrorKind::NotFound => StatusCode::NOT_FOUND,
                std::io::ErrorKind::PermissionDenied => StatusCode::FORBIDDEN,
                _ => StatusCode::INTERNAL_SERVER_ERROR,
            });
        }
    };
    let total = match file.metadata() {
        Ok(meta) if meta.is_file() => meta.len(),
        _ => return empty(StatusCode::NOT_FOUND),
    };

    let range = match parse_range(range_header, total) {
        Ok(range) => range,
        Err(RangeError::Unsatisfiable) => {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{total}"))
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .body(Vec::new())
                .expect("static response");
        }
    };
    // Ohne Range-Header: kleine Dateien komplett, große als erster Abschnitt (206).
    let range = match range {
        Some(range) => Some(range),
        None if total > MAX_FULL_RESPONSE_BYTES => Some((0, MAX_CHUNK_BYTES.min(total) - 1)),
        None => None,
    };

    let (start, end) = range.unwrap_or((0, total.saturating_sub(1)));
    let length = if total == 0 { 0 } else { end - start + 1 };

    let mut body = Vec::new();
    if method == "GET" && length > 0 {
        if file.seek(SeekFrom::Start(start)).is_err() {
            return empty(StatusCode::INTERNAL_SERVER_ERROR);
        }
        let capacity = usize::try_from(length).unwrap_or(0);
        body = Vec::with_capacity(capacity);
        if file.take(length).read_to_end(&mut body).is_err() {
            return empty(StatusCode::INTERNAL_SERVER_ERROR);
        }
    }

    let mut builder = Response::builder()
        .header(header::CONTENT_TYPE, content_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, length.to_string())
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    if range.is_some() {
        builder = builder
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{total}"));
    } else {
        builder = builder.status(StatusCode::OK);
    }
    builder.body(body).expect("static response")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn range_parsing() {
        assert_eq!(parse_range(None, 100), Ok(None));
        assert_eq!(parse_range(Some("bytes=0-9"), 100), Ok(Some((0, 9))));
        assert_eq!(parse_range(Some("bytes=10-"), 100), Ok(Some((10, 99))));
        assert_eq!(parse_range(Some("bytes=-5"), 100), Ok(Some((95, 99))));
        assert_eq!(parse_range(Some("bytes=90-500"), 100), Ok(Some((90, 99))));
        assert_eq!(parse_range(Some("bytes=0-1"), 100), Ok(Some((0, 1))));
        assert_eq!(parse_range(Some("bytes=0-9,20-29"), 100), Ok(None));
        assert_eq!(parse_range(Some("items=0-9"), 100), Ok(None));
        assert_eq!(parse_range(Some("bytes=100-"), 100), Err(RangeError::Unsatisfiable));
        assert_eq!(parse_range(Some("bytes=50-40"), 100), Err(RangeError::Unsatisfiable));
        assert_eq!(parse_range(Some("bytes=abc-"), 100), Err(RangeError::Unsatisfiable));
        assert_eq!(parse_range(Some("bytes=-0"), 100), Err(RangeError::Unsatisfiable));
        assert_eq!(parse_range(Some("bytes=0-"), 0), Err(RangeError::Unsatisfiable));
    }

    #[test]
    fn open_ranges_are_capped() {
        let total = MAX_CHUNK_BYTES * 3;
        assert_eq!(parse_range(Some("bytes=0-"), total), Ok(Some((0, MAX_CHUNK_BYTES - 1))));
        assert_eq!(
            parse_range(Some("bytes=100-"), total),
            Ok(Some((100, 100 + MAX_CHUNK_BYTES - 1)))
        );
    }

    struct Env {
        _dir: tempfile::TempDir,
        root: PathBuf,
        outside: PathBuf,
        covers: PathBuf,
        registry: RootRegistry,
    }

    fn env() -> Env {
        let dir = tempfile::tempdir().unwrap();
        let base = fs::canonicalize(dir.path()).unwrap();
        let root = base.join("Musik");
        let outside = base.join("Privat");
        let covers = base.join("covers");
        for d in [&root, &outside, &covers] {
            fs::create_dir_all(d).unwrap();
        }
        let registry = RootRegistry::load(base.join("roots.json"));
        registry.add(root.clone()).unwrap();
        Env {
            _dir: dir,
            root,
            outside,
            covers,
            registry,
        }
    }

    fn url_path(path: &Path) -> String {
        // wie convertFileSrc: encodeURIComponent(pfad) hinter dem ersten Schrägstrich
        format!("/{}", percent_encoding::utf8_percent_encode(path.to_str().unwrap(), percent_encoding::NON_ALPHANUMERIC))
    }

    fn get(env: &Env, path: &Path, range: Option<&str>) -> MediaResponse {
        serve("GET", &url_path(path), range, &env.registry, &env.covers)
    }

    #[test]
    fn serves_a_range_with_206_and_content_range() {
        let env = env();
        let file = env.root.join("Künstler & Co").join("ä lied.mp3");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        let data: Vec<u8> = (0..=255u8).cycle().take(1000).collect();
        fs::write(&file, &data).unwrap();

        let response = get(&env, &file, Some("bytes=100-199"));
        assert_eq!(response.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(response.body(), &data[100..200].to_vec());
        assert_eq!(response.headers()[header::CONTENT_RANGE], "bytes 100-199/1000");
        assert_eq!(response.headers()[header::CONTENT_LENGTH], "100");
        assert_eq!(response.headers()[header::CONTENT_TYPE], "audio/mpeg");
        assert_eq!(response.headers()[header::ACCEPT_RANGES], "bytes");

        let open = get(&env, &file, Some("bytes=900-"));
        assert_eq!(open.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(open.body(), &data[900..].to_vec());

        let bad = get(&env, &file, Some("bytes=5000-"));
        assert_eq!(bad.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        assert_eq!(bad.headers()[header::CONTENT_RANGE], "bytes */1000");
    }

    #[test]
    fn serves_small_files_completely_without_range() {
        let env = env();
        let file = env.root.join("a.flac");
        fs::write(&file, b"fLaC-daten").unwrap();
        let response = get(&env, &file, None);
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.body(), b"fLaC-daten");
        assert_eq!(response.headers()[header::CONTENT_TYPE], "audio/flac");
    }

    #[test]
    fn head_returns_headers_without_a_body() {
        let env = env();
        let file = env.root.join("a.m4a");
        fs::write(&file, b"0123456789").unwrap();
        let response = serve("HEAD", &url_path(&file), None, &env.registry, &env.covers);
        assert_eq!(response.status(), StatusCode::OK);
        assert!(response.body().is_empty());
        assert_eq!(response.headers()[header::CONTENT_LENGTH], "10");
    }

    #[test]
    fn refuses_paths_outside_the_roots() {
        let env = env();
        let secret = env.outside.join("geheim.mp3");
        fs::write(&secret, b"geheim").unwrap();
        assert_eq!(get(&env, &secret, None).status(), StatusCode::FORBIDDEN);
        // Pfadtricks mit ".." aus dem Root heraus
        let sneaky = env.root.join("..").join("Privat").join("geheim.mp3");
        assert_eq!(get(&env, &sneaky, None).status(), StatusCode::FORBIDDEN);
        // Gleicher Präfix, anderer Ordner ("Musik2" beginnt mit "Musik")
        let sibling = env.root.with_file_name("Musik2");
        fs::create_dir_all(&sibling).unwrap();
        fs::write(sibling.join("x.mp3"), b"x").unwrap();
        assert_eq!(get(&env, &sibling.join("x.mp3"), None).status(), StatusCode::FORBIDDEN);
    }

    #[test]
    fn refuses_non_audio_files_even_inside_a_root() {
        let env = env();
        let text = env.root.join("passwoerter.txt");
        fs::write(&text, b"hunter2").unwrap();
        assert_eq!(get(&env, &text, None).status(), StatusCode::FORBIDDEN);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinks_that_leave_the_root() {
        let env = env();
        let secret = env.outside.join("geheim.mp3");
        fs::write(&secret, b"geheim").unwrap();
        let link = env.root.join("link.mp3");
        std::os::unix::fs::symlink(&secret, &link).unwrap();
        assert_eq!(get(&env, &link, None).status(), StatusCode::FORBIDDEN);
        // Ein Symlink auf einen ganzen Ordner außerhalb ebenso.
        let dir_link = env.root.join("fremd");
        std::os::unix::fs::symlink(&env.outside, &dir_link).unwrap();
        assert_eq!(get(&env, &dir_link.join("geheim.mp3"), None).status(), StatusCode::FORBIDDEN);
    }

    #[test]
    fn relative_and_invalid_paths_are_rejected() {
        let env = env();
        let response = serve("GET", "/relativ%2Fpfad.mp3", None, &env.registry, &env.covers);
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
        let response = serve("GET", "/%FF%FE.mp3", None, &env.registry, &env.covers);
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let response = serve("GET", "/a%00.mp3", None, &env.registry, &env.covers);
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let response = serve("POST", "/x", None, &env.registry, &env.covers);
        assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
    }

    #[test]
    fn missing_file_is_404() {
        let env = env();
        assert_eq!(get(&env, &env.root.join("weg.mp3"), None).status(), StatusCode::NOT_FOUND);
    }

    #[test]
    fn removing_a_root_takes_effect_immediately() {
        let env = env();
        let file = env.root.join("a.mp3");
        fs::write(&file, b"abc").unwrap();
        assert_eq!(get(&env, &file, None).status(), StatusCode::OK);
        env.registry.remove(&env.root).unwrap();
        assert_eq!(get(&env, &file, None).status(), StatusCode::FORBIDDEN);
    }

    #[test]
    fn serves_covers_from_the_cache_only_by_valid_name() {
        let env = env();
        let name = covers::store_cover(&env.covers, &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2])
            .unwrap()
            .unwrap();
        let response = serve("GET", &format!("/c%2F{name}"), None, &env.registry, &env.covers);
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.headers()[header::CONTENT_TYPE], "image/png");
        let tricky = serve("GET", "/c%2F..%2Froots.json", None, &env.registry, &env.covers);
        assert_eq!(tricky.status(), StatusCode::NOT_FOUND);
    }
}
