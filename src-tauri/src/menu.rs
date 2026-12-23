//! Native macOS-Menüleiste. Standardpunkte (Bearbeiten, Fenster, Beenden) sind vorgegeben, damit ⌘C/⌘V
//! in der Webview funktionieren. Eigene Punkte senden ihre ID als Ereignis `menu-action` an das Frontend
//! (siehe src/platform/useNativeMenu.ts); die Wiedergabe-Logik bleibt dort.

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Runtime};

/// Ereignisname, unter dem das Frontend die Menüaktionen empfängt.
pub const MENU_ACTION_EVENT: &str = "menu-action";

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let app_menu = Submenu::with_items(
        app,
        "Coda",
        true,
        &[
            &PredefinedMenuItem::about(app, None, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;

    let file = Submenu::with_items(
        app,
        "Ablage",
        true,
        &[&MenuItem::with_id(
            app,
            "import-local",
            "Lokale Dateien hinzufügen …",
            true,
            Some("CmdOrCtrl+O"),
        )?],
    )?;

    let edit = Submenu::with_items(
        app,
        "Bearbeiten",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;

    let playback = Submenu::with_items(
        app,
        "Wiedergabe",
        true,
        &[
            // Leertaste ist bewusst kein Menü-Kürzel (würde sonst auch in Textfeldern greifen); sie läuft im Frontend.
            &MenuItem::with_id(app, "play-pause", "Wiedergabe / Pause", true, None::<&str>)?,
            &MenuItem::with_id(app, "next", "Nächster Titel", true, Some("CmdOrCtrl+Right"))?,
            &MenuItem::with_id(app, "previous", "Vorheriger Titel", true, Some("CmdOrCtrl+Left"))?,
        ],
    )?;

    let view = Submenu::with_items(
        app,
        "Darstellung",
        true,
        &[
            &MenuItem::with_id(app, "focus-search", "Suchen", true, Some("CmdOrCtrl+F"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;

    let window = Submenu::with_items(
        app,
        "Fenster",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;

    Menu::with_items(app, &[&app_menu, &file, &edit, &playback, &view, &window])
}
