/// Commands the web view may call. All of them are implemented in Kotlin, the calls go there
/// without a detour through Rust.
const COMMANDS: &[&str] = &[
    "connect_player",
    "play_item",
    "sync_queue",
    "play",
    "pause",
    "seek",
    "stop",
    "set_playback_options",
    "set_equalizer",
    "pick_directory",
    "pick_files",
    "list_audio_files",
    "release_access",
    "download_song",
    "delete_downloads",
    "watch_insets",
    "set_back_handler",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).android_path("android").build();
}
