//! Speichert Text (Backup, CSV) an einem Ort, den der Nutzer im Sichern-Dialog wählt. Nötig, weil die Webview der App
//! Downloads über `<a download>` ohne Fehlermeldung verwirft.

use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

/// `true`: gespeichert, `false`: Dialog abgebrochen. Die Webview schlägt nur den Namen vor; den Ort wählt der Nutzer.
#[tauri::command]
pub async fn save_text_file(app: AppHandle, file_name: String, text: String) -> Result<bool, String> {
    let name = safe_file_name(&file_name);
    tauri::async_runtime::spawn_blocking(move || {
        let Some(target) = app.dialog().file().set_file_name(name).blocking_save_file() else {
            return Ok(false);
        };
        let path = target.into_path().map_err(|_| "invalid_path".to_string())?;
        std::fs::write(path, text).map_err(|error| format!("write_failed: {error}"))?;
        Ok(true)
    })
    .await
    .map_err(|_| "internal".to_string())?
}

/// Vorschlag ohne Pfadtrenner und Steuerzeichen; nie leer und nie versteckt (führender Punkt).
fn safe_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || matches!(c, '/' | '\\' | ':') { '-' } else { c })
        .collect();
    let cleaned = cleaned.trim().trim_start_matches('.');
    if cleaned.is_empty() { "coda.txt".into() } else { cleaned.into() }
}

#[cfg(test)]
mod tests {
    use super::safe_file_name;

    #[test]
    fn suggests_a_plain_file_name() {
        assert_eq!(safe_file_name("coda-backup-2026-12-27.json"), "coda-backup-2026-12-27.json");
        assert_eq!(safe_file_name("../AC/DC: Live.csv"), "-AC-DC- Live.csv");
        assert_eq!(safe_file_name(" .. "), "coda.txt");
    }
}
