mod innertube;

use serde::Serialize;
use std::path::PathBuf;
use tauri_plugin_dialog::DialogExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadResult {
    path: String,
    bytes: u64,
}

#[tauri::command]
async fn innertube_search(query: String) -> Result<Vec<innertube::MusicItem>, String> {
    innertube::search(&query).await
}

#[tauri::command]
async fn innertube_player(video_id: String) -> Result<innertube::PlayerInfo, String> {
    innertube::player(&video_id).await
}

#[tauri::command]
async fn innertube_browse(browse_id: String) -> Result<serde_json::Value, String> {
    innertube::browse(&browse_id).await
}

#[tauri::command]
async fn innertube_next(video_id: String) -> Result<serde_json::Value, String> {
    innertube::next(&video_id).await
}

#[tauri::command]
async fn innertube_lyrics(video_id: String) -> Result<serde_json::Value, String> {
    innertube::lyrics(&video_id).await
}

#[tauri::command]
async fn download_track(app: tauri::AppHandle, video_id: String, title: String, artist: String) -> Result<DownloadResult, String> {
    let player = innertube::player(&video_id).await?;
    let stream_url = player.audio_url.ok_or_else(|| {
        "YouTube Music did not provide a directly accessible audio URL. This track may require a signed or SABR stream, which this downloader will not bypass.".to_string()
    })?;
    let extension = if player.mime_type.as_deref().unwrap_or("").contains("webm") { "webm" } else { "m4a" };
    let safe = |value: &str| -> String {
        let cleaned: String = value.chars().map(|c| if c.is_control() || r#"/\\:*?"<>| "#.contains(c) { '_' } else { c }).collect();
        cleaned.trim_matches('_').chars().take(72).collect()
    };
    let filename = format!("{} - {}.{}", safe(&artist), safe(&title), extension);
    let chosen = app.dialog().file().set_file_name(&filename).add_filter("Audio", &[extension]).blocking_save_file();
    let Some(file_path) = chosen else { return Err("Download cancelled.".into()) };
    let path: PathBuf = file_path.into_path().map_err(|e| e.to_string())?;
    let response = reqwest::Client::new().get(stream_url).header("User-Agent", innertube::USER_AGENT).send().await.map_err(|e| e.to_string())?;
    if !response.status().is_success() { return Err(format!("Audio download failed: HTTP {}", response.status())); }
    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    if bytes.is_empty() { return Err("The audio source returned an empty file.".into()); }
    if bytes.len() > 500 * 1024 * 1024 { return Err("The audio file exceeds the 500 MB safety limit.".into()); }
    tokio::fs::write(&path, &bytes).await.map_err(|e| e.to_string())?;
    Ok(DownloadResult { path: path.to_string_lossy().into_owned(), bytes: bytes.len() as u64 })
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            innertube_search,
            innertube_player,
            innertube_browse,
            innertube_next,
            innertube_lyrics,
            download_track
        ])
        .setup(|app| {
            let _ = app.handle();
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Adi Music");
}
