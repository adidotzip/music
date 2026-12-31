//! Commands behind the Discover page.

use serde::Serialize;

use crate::innertube::{self, MusicItem, PlaylistInfo, UNKNOWN_ALBUM, UNKNOWN_ARTIST, UNKNOWN_TITLE};
use crate::itunes;

#[tauri::command]
pub async fn innertube_search(query: String) -> Result<Vec<MusicItem>, String> {
    let mut items = innertube::search(&query).await?;
    itunes::enrich(query.trim(), &mut items).await;
    Ok(items)
}

#[tauri::command]
pub async fn innertube_search_entities(
    query: String,
    kind: String,
) -> Result<Vec<innertube::SearchEntity>, String> {
    innertube::search_entities(&query, &kind).await
}

#[tauri::command]
pub async fn innertube_find_artist(artist_name: String) -> Result<Option<innertube::SearchEntity>, String> {
    innertube::find_artist(&artist_name).await
}

#[tauri::command]
pub async fn innertube_artist(artist_id: String) -> Result<innertube::ArtistPage, String> {
    innertube::artist(&artist_id).await
}

#[tauri::command]
pub async fn innertube_artist_releases(
    browse_id: String,
    params: Option<String>,
) -> Result<Vec<innertube::Release>, String> {
    innertube::artist_releases(&browse_id, params.as_deref()).await
}

#[tauri::command]
pub async fn innertube_album(album_id: String) -> Result<innertube::AlbumPage, String> {
    innertube::album(&album_id).await
}

#[tauri::command]
pub async fn innertube_related_songs(video_id: String) -> Result<Vec<MusicItem>, String> {
    innertube::related_songs(&video_id).await
}

#[tauri::command]
pub async fn innertube_playlist(playlist_id: String) -> Result<PlaylistInfo, String> {
    innertube::playlist(&playlist_id).await
}

/// Playlists are read page by page, so that the import can save and show its progress.
#[tauri::command]
pub async fn innertube_playlist_page(continuation: String) -> Result<innertube::TrackPage, String> {
    innertube::playlist_page(&continuation).await
}

#[tauri::command]
pub async fn innertube_lyrics(video_id: String) -> Result<serde_json::Value, String> {
    innertube::lyrics(&video_id).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedMetadata {
    #[serde(flatten)]
    item: MusicItem,
    /// Whether every source answered. Gaps are final then, and may be filled later otherwise.
    is_final: bool,
}

/// What is already known about a song, for when YouTube Music cannot be asked.
fn song_from_hints(video_id: &str, title: String, artist: Option<String>) -> MusicItem {
    MusicItem {
        video_id: video_id.to_string(),
        title,
        artist: artist.unwrap_or_else(|| UNKNOWN_ARTIST.to_string()),
        artists: Vec::new(),
        album: UNKNOWN_ALBUM.to_string(),
        duration: String::new(),
        thumbnail: String::new(),
        browse_id: None,
        year: None,
        release_date: None,
        genre: None,
        itunes_track_id: None,
        is_explicit: false,
        is_unavailable: false,
    }
}

/// Collects the details of a song from YouTube Music and fills gaps with iTunes.
#[tauri::command]
pub async fn innertube_resolve_metadata(
    video_id: String,
    title_hint: Option<String>,
    artist_hint: Option<String>,
) -> Result<ResolvedMetadata, String> {
    let title_hint = title_hint.filter(|title| !title.is_empty() && title != UNKNOWN_TITLE);
    let (mut item, is_known) = match (innertube::song(&video_id).await, title_hint) {
        (Ok(item), _) => (item, true),
        (Err(_), Some(title)) => (song_from_hints(&video_id, title, artist_hint), false),
        (Err(error), None) => return Err(error),
    };

    if item.album == UNKNOWN_ALBUM {
        // The queue omits the album of music videos. Other results of the search can be
        // covers or remixes, so only the same video counts.
        let results = innertube::search(&format!("{} {}", item.title, item.artist)).await.unwrap_or_default();
        if let Some(found) = results.into_iter().find(|found| found.video_id == video_id) {
            item.album = found.album;
            item.year = item.year.or(found.year);
            if !found.thumbnail.is_empty() {
                item.thumbnail = found.thumbnail;
            }
        }
    }

    let is_enriched = itunes::enrich_item(&mut item).await;
    if item.thumbnail.is_empty() {
        item.thumbnail = format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg");
    }
    Ok(ResolvedMetadata { item, is_final: is_known && is_enriched })
}
