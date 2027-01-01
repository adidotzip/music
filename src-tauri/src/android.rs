//! The app on Android, see `ANDROID.md`. Playback, downloads, storage access and the system bars
//! are native, see `plugins/android`.

use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, RunEvent, WebviewWindowBuilder, Wry};
use tauri_plugin_adi_android::AdiAndroid;

use crate::framing::encode_frame;
use crate::{discovery, lyrics_service, spicy_lyrics_key, spicy_lyrics_page, track_tags};

/// Served as `http://library.localhost`. The scanner runs in a web worker, which can load
/// from there but cannot call commands.
const LIBRARY_SCHEME: &str = "library";

/// The address of a file is the whole query of the request.
fn requested_file(request: &Request<Vec<u8>>) -> Option<String> {
    let query = request.uri().query().filter(|_| request.uri().path() == "/tags")?;

    urlencoding::decode(query).ok().map(|address| address.into_owned())
}

fn read_tags(android: &AdiAndroid<Wry>, request: &Request<Vec<u8>>) -> Result<Vec<u8>, (StatusCode, String)> {
    let address = requested_file(request).ok_or((StatusCode::BAD_REQUEST, "No file was named.".to_string()))?;
    let file = android.open_file(&address).map_err(|error| (StatusCode::NOT_FOUND, error))?;
    let (tags, cover) = track_tags::read(file)
        // Android knows a few formats more, but not all details of their tags.
        .or_else(|_| android.read_basic_tags(&address).map(|tags| (tags, Vec::new())))
        .map_err(|error| (StatusCode::UNPROCESSABLE_ENTITY, error))?;

    encode_frame(&tags, &cover).map_err(|error| (StatusCode::INTERNAL_SERVER_ERROR, error))
}

/// Only pages of the app may read the library, the web view keeps the answer from all others.
/// The development server has the address of the computer.
const ALLOWED_ORIGIN: &str = if cfg!(debug_assertions) { "*" } else { "http://tauri.localhost" };

fn respond(android: &AdiAndroid<Wry>, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let (status, body) = match read_tags(android, request) {
        Ok(body) => (StatusCode::OK, body),
        Err((status, message)) => (status, message.into_bytes()),
    };

    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/octet-stream")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, ALLOWED_ORIGIN)
        .body(body)
        .expect("valid response")
}

/// Playback keeps the process alive after the app was swiped away. Opening it again only
/// creates an empty activity then.
fn open_window(app: &AppHandle, activity_id: i32) -> tauri::Result<()> {
    let config = &app.config().app.windows[0];
    WebviewWindowBuilder::from_config(app, config)?.activity_id(activity_id).build()?;
    Ok(())
}

fn handle_event(app: &AppHandle, event: RunEvent) {
    match event {
        // Without a window there can still be music.
        RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
        RunEvent::ActivityRequested { activity_id, .. } => {
            if let Err(error) = open_window(app, activity_id) {
                eprintln!("Could not open the window again: {error}");
            }
        }
        _ => {}
    }
}

pub fn run() {
    tauri::Builder::default()
        .manage(lyrics_service::LyricsRequests::default())
        .manage(spicy_lyrics_key::KeyVault::default())
        .manage(spicy_lyrics_page::LyricsPage::default())
        .plugin(tauri_plugin_adi_android::init())
        .register_asynchronous_uri_scheme_protocol(LIBRARY_SCHEME, |context, request, responder| {
            let app = context.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(respond(&app.state::<AdiAndroid<Wry>>(), &request));
            });
        })
        .invoke_handler(tauri::generate_handler![
            discovery::innertube_search,
            discovery::innertube_search_entities,
            discovery::innertube_find_artist,
            discovery::innertube_artist,
            discovery::innertube_artist_releases,
            discovery::innertube_album,
            discovery::innertube_related_songs,
            discovery::innertube_playlist,
            discovery::innertube_playlist_page,
            discovery::innertube_lyrics,
            discovery::innertube_resolve_metadata,
            lyrics_service::lyrics_request,
            lyrics_service::lyrics_cancel,
            spicy_lyrics_key::spicy_lyrics_key_status,
            spicy_lyrics_key::spicy_lyrics_key_save,
            spicy_lyrics_key::spicy_lyrics_key_remove,
            spicy_lyrics_page::spicy_lyrics_page_request,
        ])
        .build(tauri::generate_context!())
        .expect("error while starting Adi Music")
        .run(handle_event);
}
