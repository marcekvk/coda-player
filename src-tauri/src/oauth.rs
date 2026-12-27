//! Anmeldung bei Spotify und Tidal über den Systembrowser mit lokalem Loopback-Listener (RFC 8252).
//!
//! Spotify erlaubt für HTTP-Redirects nur Loopback-IP-Literale; die Herkunft der App
//! (`tauri://localhost`) ist deshalb nicht verwendbar. Der Befehl bindet `127.0.0.1:5174`, öffnet
//! die Authorize-URL im Standardbrowser und wartet auf genau einen Aufruf von `/callback` mit dem
//! erwarteten `state`. Der Token-Austausch (PKCE) bleibt im Frontend (`src/spotify/auth.ts`, `src/tidal/auth.ts`).

use std::io::{ErrorKind, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

/// Fester Port; muss mit `OAUTH_CALLBACK_PORT` in `src/spotify/config.ts` übereinstimmen und
/// als Redirect-URI `http://127.0.0.1:5174/callback` im Spotify-Dashboard bzw. Tidal-Portal eingetragen sein.
pub const CALLBACK_PORT: u16 = 5174;
const CALLBACK_PATH: &str = "/callback";
/// Nur diese Anmeldeseiten darf das Frontend öffnen lassen.
const AUTHORIZE_PREFIXES: [&str; 2] = [
    "https://accounts.spotify.com/authorize?",
    "https://login.tidal.com/authorize?",
];
const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);
const POLL_INTERVAL: Duration = Duration::from_millis(50);
const BIND_RETRY_WINDOW: Duration = Duration::from_secs(2);
const MAX_REQUEST_BYTES: usize = 8 * 1024;

const SUCCESS_PAGE: &str = "<!doctype html><html lang=\"de\"><head><meta charset=\"utf-8\">\
<title>Coda</title><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\
<style>body{margin:0;display:grid;place-items:center;min-height:100vh;background:#16202A;\
color:#E8EEF3;font:16px/1.5 -apple-system,BlinkMacSystemFont,sans-serif;text-align:center}\
main{padding:2rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{margin:0;color:#9AA9B6}</style></head>\
<body><main><h1>Coda ist verbunden.</h1><p>Du kannst dieses Fenster schließen und zu Coda zurückkehren.<br>\
You can close this window and return to Coda.</p></main></body></html>";

/// Merkt sich den laufenden Anmeldeversuch, damit ein neuer den alten abbrechen kann.
#[derive(Default)]
pub struct OAuthState {
    cancel: Mutex<Option<Arc<AtomicBool>>>,
}

#[tauri::command]
pub async fn oauth_login(
    app: AppHandle,
    state: State<'_, OAuthState>,
    auth_url: String,
    expected_state: String,
) -> Result<String, String> {
    if !is_authorize_url(&auth_url) {
        return Err("invalid_url".into());
    }
    if expected_state.is_empty() {
        return Err("invalid_state".into());
    }

    let cancel = Arc::new(AtomicBool::new(false));
    if let Some(previous) = state
        .cancel
        .lock()
        .map_err(|_| "internal".to_string())?
        .replace(cancel.clone())
    {
        previous.store(true, Ordering::SeqCst);
    }

    let focus_app = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let listener = bind_listener()?;
        app.opener()
            .open_url(auth_url, None::<&str>)
            .map_err(|_| "open_failed".to_string())?;
        wait_for_callback(&listener, &expected_state, &cancel)
    })
    .await
    .map_err(|_| "internal".to_string())?;

    // Nach der Rückkehr aus dem Browser das App-Fenster wieder nach vorn holen.
    if result.is_ok()
        && let Some(window) = focus_app.get_webview_window("main")
    {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    result
}

/// Bindet den Loopback-Port; ein gerade abgebrochener Versuch gibt ihn innerhalb von
/// Millisekunden frei, daher einige Wiederholungen.
fn bind_listener() -> Result<TcpListener, String> {
    let deadline = Instant::now() + BIND_RETRY_WINDOW;
    loop {
        match TcpListener::bind((Ipv4Addr::LOCALHOST, CALLBACK_PORT)) {
            Ok(listener) => {
                listener
                    .set_nonblocking(true)
                    .map_err(|_| "internal".to_string())?;
                return Ok(listener);
            }
            Err(error) if error.kind() == ErrorKind::AddrInUse && Instant::now() < deadline => {
                std::thread::sleep(POLL_INTERVAL);
            }
            Err(error) if error.kind() == ErrorKind::AddrInUse => return Err("port_in_use".into()),
            Err(_) => return Err("bind_failed".into()),
        }
    }
}

fn wait_for_callback(
    listener: &TcpListener,
    expected_state: &str,
    cancel: &AtomicBool,
) -> Result<String, String> {
    let deadline = Instant::now() + LOGIN_TIMEOUT;
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err("cancelled".into());
        }
        if Instant::now() >= deadline {
            return Err("timeout".into());
        }
        match listener.accept() {
            Ok((stream, _)) => {
                if let Some(query) = handle_connection(stream, expected_state) {
                    return Ok(query);
                }
            }
            Err(error) if error.kind() == ErrorKind::WouldBlock => std::thread::sleep(POLL_INTERVAL),
            Err(_) => return Err("accept_failed".into()),
        }
    }
}

/// Liefert die Query nur für einen gültigen Callback; alles andere wird beantwortet und ignoriert.
fn handle_connection(mut stream: TcpStream, expected_state: &str) -> Option<String> {
    // Auf macOS erben akzeptierte Verbindungen den nicht blockierenden Modus.
    stream.set_nonblocking(false).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(2))).ok()?;

    let mut buffer = Vec::new();
    let mut chunk = [0u8; 1024];
    while buffer.len() < MAX_REQUEST_BYTES && !contains_header_end(&buffer) {
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => break,
            Ok(read) => buffer.extend_from_slice(&chunk[..read]),
        }
    }
    let request = String::from_utf8_lossy(&buffer);
    let target = parse_request_target(&request);

    let query = target.and_then(|(path, query)| (path == CALLBACK_PATH).then_some(query));
    let accepted = query.filter(|query| query_param(query, "state").as_deref() == Some(expected_state)
        && (query_param(query, "code").is_some() || query_param(query, "error").is_some()));

    match accepted {
        Some(query) => {
            respond(&mut stream, "200 OK", SUCCESS_PAGE);
            Some(query.to_string())
        }
        None => {
            respond(&mut stream, "404 Not Found", "Not found");
            None
        }
    }
}

fn is_authorize_url(url: &str) -> bool {
    AUTHORIZE_PREFIXES.iter().any(|prefix| url.starts_with(prefix))
}

fn contains_header_end(buffer: &[u8]) -> bool {
    buffer.windows(4).any(|window| window == b"\r\n\r\n")
}

/// `GET /callback?code=… HTTP/1.1` -> `("/callback", "code=…")`.
fn parse_request_target(request: &str) -> Option<(&str, &str)> {
    let mut parts = request.lines().next()?.split_whitespace();
    if parts.next()? != "GET" {
        return None;
    }
    let target = parts.next()?;
    Some(target.split_once('?').unwrap_or((target, "")))
}

fn query_param(query: &str, key: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (name, value) = pair.split_once('=').unwrap_or((pair, ""));
        (name == key).then(|| percent_decode(value))
    })
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'+' => out.push(b' '),
            b'%' if index + 2 < bytes.len() => {
                let high = (bytes[index + 1] as char).to_digit(16);
                let low = (bytes[index + 2] as char).to_digit(16);
                match (high, low) {
                    (Some(high), Some(low)) => {
                        out.push((high * 16 + low) as u8);
                        index += 2;
                    }
                    _ => out.push(b'%'),
                }
            }
            byte => out.push(byte),
        }
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\n\
Cache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_known_login_pages() {
        assert!(super::is_authorize_url("https://accounts.spotify.com/authorize?client_id=x"));
        assert!(super::is_authorize_url("https://login.tidal.com/authorize?client_id=x"));
        assert!(!super::is_authorize_url("https://login.tidal.com.evil.example/authorize?x=1"));
        assert!(!super::is_authorize_url("http://login.tidal.com/authorize?x=1"));
    }

    #[test]
    fn parses_callback_target() {
        let request = "GET /callback?code=abc&state=xyz HTTP/1.1\r\nHost: 127.0.0.1:5174\r\n\r\n";
        assert_eq!(parse_request_target(request), Some(("/callback", "code=abc&state=xyz")));
    }

    #[test]
    fn rejects_non_get() {
        assert_eq!(parse_request_target("POST /callback HTTP/1.1\r\n\r\n"), None);
    }

    #[test]
    fn decodes_query_params() {
        assert_eq!(query_param("a=1&state=x%2By&c=3", "state").as_deref(), Some("x+y"));
        assert_eq!(query_param("a=1", "state"), None);
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz"), "%zz");
        assert_eq!(percent_decode("%C3%A4"), "ä");
        assert_eq!(percent_decode("ä%"), "ä%");
    }

    fn exchange(request: &str, expected_state: &str) -> (Option<String>, String) {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let address = listener.local_addr().unwrap();
        let mut client = TcpStream::connect(address).unwrap();
        client.write_all(request.as_bytes()).unwrap();
        let (server_stream, _) = listener.accept().unwrap();
        let query = handle_connection(server_stream, expected_state);
        let mut response = String::new();
        client.read_to_string(&mut response).unwrap();
        (query, response)
    }

    #[test]
    fn accepts_callback_with_expected_state() {
        let (query, response) =
            exchange("GET /callback?code=abc&state=xyz HTTP/1.1\r\nHost: x\r\n\r\n", "xyz");
        assert_eq!(query.as_deref(), Some("code=abc&state=xyz"));
        assert!(response.starts_with("HTTP/1.1 200 OK"));
    }

    #[test]
    fn accepts_error_callback() {
        let (query, _) =
            exchange("GET /callback?error=access_denied&state=xyz HTTP/1.1\r\n\r\n", "xyz");
        assert_eq!(query.as_deref(), Some("error=access_denied&state=xyz"));
    }

    #[test]
    fn ignores_wrong_state_wrong_path_and_missing_code() {
        for request in [
            "GET /callback?code=abc&state=other HTTP/1.1\r\n\r\n",
            "GET /favicon.ico HTTP/1.1\r\n\r\n",
            "GET /callback?state=xyz HTTP/1.1\r\n\r\n",
        ] {
            let (query, response) = exchange(request, "xyz");
            assert_eq!(query, None, "{request}");
            assert!(response.starts_with("HTTP/1.1 404"));
        }
    }
}
