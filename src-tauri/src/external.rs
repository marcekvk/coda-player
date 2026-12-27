//! Öffnet Titel, Alben und Playlists in Tidal. Das Frontend übergibt nur Art und ID; die Adresse entsteht hier, damit der
//! Befehl kein offener Starter für beliebige Adressen ist.

use std::process::Command;

use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

const MAX_ID_LEN: usize = 64;

/// Öffnet zuerst die Tidal-App (`tidal://`). Ist sie nicht installiert, die Seite im Browser.
#[tauri::command(async)]
pub fn open_in_tidal(app: AppHandle, kind: String, id: String) -> Result<(), String> {
    let path = tidal_path(&kind, &id).ok_or_else(|| "invalid_target".to_string())?;
    // `open` endet mit einem Fehler, wenn kein Programm das Schema kennt.
    let in_app = Command::new("/usr/bin/open")
        .arg(format!("tidal://{path}"))
        .status()
        .is_ok_and(|status| status.success());
    if in_app {
        return Ok(());
    }
    app.opener()
        .open_url(format!("https://tidal.com/browse/{path}"), None::<&str>)
        .map_err(|error| format!("internal: {error}"))
}

/// `track/123`, `album/123` bzw. `playlist/<uuid>`; `None` bei unbekannter Art oder unerwarteten Zeichen in der ID.
fn tidal_path(kind: &str, id: &str) -> Option<String> {
    let known_kind = matches!(kind, "track" | "album" | "playlist");
    let valid_id = !id.is_empty()
        && id.len() <= MAX_ID_LEN
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    (known_kind && valid_id).then(|| format!("{kind}/{id}"))
}

#[cfg(test)]
mod tests {
    use super::tidal_path;

    #[test]
    fn builds_paths_for_known_kinds() {
        assert_eq!(tidal_path("track", "77646168").as_deref(), Some("track/77646168"));
        assert_eq!(tidal_path("album", "77646164").as_deref(), Some("album/77646164"));
        assert_eq!(
            tidal_path("playlist", "36ea71a8-445e-41a4-82ab-6628c581535d").as_deref(),
            Some("playlist/36ea71a8-445e-41a4-82ab-6628c581535d")
        );
    }

    #[test]
    fn rejects_unknown_kinds_and_unexpected_ids() {
        assert_eq!(tidal_path("refreshprofile", "1"), None);
        assert_eq!(tidal_path("track", ""), None);
        assert_eq!(tidal_path("track", "1/../../x"), None);
        assert_eq!(tidal_path("track", "1?x=y"), None);
        assert_eq!(tidal_path("track", "1 2"), None);
        assert_eq!(tidal_path("track", &"1".repeat(65)), None);
    }
}
