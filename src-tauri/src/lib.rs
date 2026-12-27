mod app_icon;
mod external;
mod local;
mod menu;
mod oauth;
mod save;
mod share;

use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        // Nur für den nativen Ordnerdialog aus Rust (`local_pick_folder`); die Webview bekommt keine
        // Dialog-Berechtigung (siehe capabilities/default.json).
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol(local::MEDIA_SCHEME, |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            // Dateizugriff nie auf dem Hauptthread.
            tauri::async_runtime::spawn_blocking(move || {
                let response = match app.try_state::<local::LocalState>() {
                    Some(state) => state.serve(
                        request.method().as_str(),
                        request.uri().path(),
                        request
                            .headers()
                            .get(tauri::http::header::RANGE)
                            .and_then(|value| value.to_str().ok()),
                    ),
                    None => tauri::http::Response::builder()
                        .status(tauri::http::StatusCode::SERVICE_UNAVAILABLE)
                        .body(Vec::new())
                        .expect("static response"),
                };
                responder.respond(response);
            });
        })
        .manage(oauth::OAuthState::default())
        .setup(|app| {
            app.manage(local::LocalState::from_app(app.handle())?);
            let menu = menu::build(app.handle())?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            // Eigene Punkte gehen als Ereignis ans Frontend; Standardpunkte erledigt das System.
            let _ = app.emit(menu::MENU_ACTION_EVENT, event.id().0.clone());
        })
        .invoke_handler(tauri::generate_handler![
            oauth::oauth_login,
            external::open_in_tidal,
            local::local_pick_folder,
            local::local_forget_root,
            local::local_list_roots,
            local::local_file_status,
            local::local_scan,
            local::local_scan_cancel,
            local::local_reveal,
            local::local_pick_audio_files,
            local::local_import_files,
            save::save_text_file,
            share::share_text,
            app_icon::set_app_icon,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
