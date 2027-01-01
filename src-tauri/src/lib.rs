mod discovery;
mod framing;
mod http;
mod innertube;
mod itunes;
mod lyrics_service;
mod secret_store;
mod spicy_lyrics_key;
mod spicy_lyrics_page;
/// Android has no other way to read tags without loading whole files into the web view.
#[cfg(any(target_os = "android", test))]
mod track_tags;

#[cfg(desktop)]
mod audio_response;
#[cfg(desktop)]
mod desktop;
#[cfg(desktop)]
mod discord;
#[cfg(target_os = "linux")]
mod folder_import;
#[cfg(desktop)]
mod music_folder;
#[cfg(desktop)]
mod native_media;
#[cfg(desktop)]
mod online_audio;
#[cfg(desktop)]
mod updater;
#[cfg(desktop)]
mod youtube_embed;
#[cfg(desktop)]
mod ytdlp;

#[cfg(target_os = "android")]
mod android;
#[cfg(target_os = "android")]
mod android_streams;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    desktop::run();
    #[cfg(target_os = "android")]
    android::run();
}
