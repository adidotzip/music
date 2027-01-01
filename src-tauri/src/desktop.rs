//! The app on macOS, Windows and Linux.

use tauri::Manager;

#[cfg(target_os = "linux")]
use crate::folder_import;
use crate::{
    discord, discovery, lyrics_service, native_media, online_audio, spicy_lyrics_key, spicy_lyrics_page, updater,
    youtube_embed,
};

/// Only the loopback address is used, so this also works where IPv6 is disabled.
fn pick_loopback_port() -> std::io::Result<u16> {
    Ok(std::net::TcpListener::bind(("127.0.0.1", 0))?.local_addr()?.port())
}

/// The launcher of the AppImage lets GStreamer start a process for each of its 260 plugins,
/// which freezes the first page that asks for the supported formats for many seconds.
#[cfg(target_os = "linux")]
fn speed_up_plugin_scan() {
    if std::env::var_os("APPDIR").is_some() {
        std::env::set_var("GST_REGISTRY_REUSE_PLUGIN_SCANNER", "yes");
    }
}

/// Without a graphics card WebKit draws every frame on the processor, but tells the page that
/// it uses one. Proprietary drivers do not always come with a render node.
#[cfg(target_os = "linux")]
fn has_graphics_card() -> bool {
    let has_render_node = std::fs::read_dir("/dev/dri").is_ok_and(|entries| {
        entries.flatten().any(|entry| entry.file_name().to_string_lossy().starts_with("renderD"))
    });
    has_render_node || std::path::Path::new("/dev/nvidia0").exists()
}

pub fn run() {
    // Before any thread is started, the environment must not change while it is read.
    #[cfg(target_os = "linux")]
    speed_up_plugin_scan();

    let youtube_port = pick_loopback_port().expect("Could not reserve a local port for YouTube playback");

    tauri::Builder::default()
        .manage(lyrics_service::LyricsRequests::default())
        .manage(spicy_lyrics_key::KeyVault::default())
        .manage(spicy_lyrics_page::LyricsPage::default())
        .plugin(tauri_plugin_localhost::Builder::new(youtube_port).host("127.0.0.1").build())
        .manage(youtube_embed::YoutubeEmbedPort(youtube_port))
        .manage(discord::DiscordPresence::new())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .on_window_event(|window, event| {
            if window.label() == spicy_lyrics_page::WINDOW_LABEL {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    window.state::<spicy_lyrics_page::LyricsPage>().dismiss_check();
                    let _ = window.hide();
                }
                return;
            }
            // The app only quits without any window, and nobody sees that this one is left.
            if let tauri::WindowEvent::Destroyed = event {
                if let Some(page) = window.get_webview_window(spicy_lyrics_page::WINDOW_LABEL) {
                    let _ = page.destroy();
                }
            }
            #[cfg(target_os = "macos")]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if let Err(error) = window.minimize() {
                    eprintln!("Could not minimize the window on close: {error}");
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            youtube_embed::youtube_embed_url,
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
            online_audio::ytdlp_status,
            online_audio::ytdlp_download,
            online_audio::download_track_bytes,
            online_audio::stream_track_bytes,
            discord::discord_presence_update,
            discord::discord_presence_clear,
            native_media::native_media_update,
            native_media::native_media_clear
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            // Build the configured window here so the initialization scripts also run
            // inside the cross-origin YouTube player frame.
            let window_config = app.config().app.windows[0].clone();
            let window = tauri::WebviewWindowBuilder::from_config(app.handle(), &window_config)?;
            #[cfg(target_os = "macos")]
            let window = window.initialization_script_for_all_frames(include_str!("youtube-media.js"));
            // The WebKit of macOS does not let scripts process the audio of the frame, see `engine-youtube.svelte.ts`.
            #[cfg(not(target_os = "macos"))]
            let window = window.initialization_script_for_all_frames(include_str!("youtube-equalizer.js"));
            #[cfg(target_os = "linux")]
            let window = if has_graphics_card() {
                window
            } else {
                window.initialization_script("window.__ADI_SOFTWARE_RENDERING__ = true")
            };
            let window = window.build()?;
            #[cfg(target_os = "linux")]
            folder_import::handle_requests(&window)?;
            #[cfg(not(target_os = "linux"))]
            let _ = window;
            app.manage(native_media::NativeMediaSession::new(&handle));
            updater::check_on_startup(handle);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Adi Music");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_a_port_that_can_be_used() {
        let port = pick_loopback_port().unwrap();
        assert!(std::net::TcpListener::bind(("127.0.0.1", port)).is_ok());
    }
}
