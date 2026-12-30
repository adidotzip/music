//! The app on Android. Songs neither stream nor download here, so none of the code for that is
//! compiled in, see `ANDROID.md`. Playback, storage access and the system bars are native, see
//! `plugins/android`.

use tauri::http::{header, Request, Response, StatusCode};
use tauri::{Manager, Wry};
use tauri_plugin_adi_android::AdiAndroid;

use crate::framing::encode_frame;
use crate::{discovery, track_tags};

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

/// Only pages of the app may read the library.
fn allowed_origin(request: &Request<Vec<u8>>) -> &str {
    let origin = request.headers().get(header::ORIGIN).and_then(|origin| origin.to_str().ok());
    match origin {
        // The development server has the address of the computer.
        Some(origin) if cfg!(debug_assertions) || origin == "http://tauri.localhost" => origin,
        _ => "null",
    }
}

fn respond(android: &AdiAndroid<Wry>, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let (status, body) = match read_tags(android, request) {
        Ok(body) => (StatusCode::OK, body),
        Err((status, message)) => (status, message.into_bytes()),
    };

    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/octet-stream")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin(request))
        .body(body)
        .expect("valid response")
}

pub fn run() {
    tauri::Builder::default()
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running Adi Music");
}
