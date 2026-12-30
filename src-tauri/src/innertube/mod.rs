//! Client of the private API behind music.youtube.com.

mod artist;
mod client;
mod page;
mod parse;
mod playlist;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use serde_json::{json, Value};

use client::{post, post_as};
use parse::{parse_queue_song, parse_related_songs, parse_search_entities, parse_search_items, walk};

pub use artist::{album, artist, artist_releases, AlbumPage, ArtistPage, Release};
pub use client::AppClient;
pub use page::TrackPage;
pub use parse::{MusicItem, SearchEntity, UNKNOWN_ALBUM, UNKNOWN_ARTIST, UNKNOWN_TITLE};
pub use playlist::{playlist, playlist_page, PlaylistInfo};

pub struct PlayerInfo {
    pub duration_seconds: u64,
    pub audio_url: String,
    pub mime_type: String,
}

/// Apps asked for audio, in order. YouTube answers the web players and the regular Android
/// app with URLs that it refuses to serve (HTTP 403) without a proof-of-origin token, which
/// only its own players can create. The first two are not subject to that. The values follow
/// yt-dlp's `INNERTUBE_CLIENTS`, which is the place to look once YouTube changes this again.
pub const STREAM_CLIENTS: [AppClient; 3] = [
    // Has no videos that are made for kids.
    AppClient {
        name: "VISIONOS",
        version: "1.02",
        id: "101",
        user_agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
        os_name: "visionOS",
        os_version: "26.5.23O471",
        device_make: Some("Apple"),
        device_model: Some("RealityDevice17,1"),
        android_sdk_version: None,
    },
    AppClient {
        name: "IOS_PRODUCER",
        version: "0.147.945",
        id: "92",
        user_agent: "com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
        os_name: "iPhone",
        os_version: "18.3.2.22D82",
        device_make: Some("Apple"),
        device_model: Some("iPhone16,2"),
        android_sdk_version: None,
    },
    AppClient {
        name: "ANDROID",
        version: "21.26.364",
        id: "3",
        user_agent: "com.google.android.youtube/21.26.364 (Linux; U; Android 11) gzip",
        os_name: "Android",
        os_version: "11",
        device_make: None,
        device_model: None,
        android_sdk_version: Some(30),
    },
];

pub async fn search(query: &str) -> Result<Vec<MusicItem>, String> {
    let query = query.trim();
    if query.is_empty() { return Ok(Vec::new()); }

    // Try the Songs-filtered shelf first. Some anonymous WEB_REMIX sessions
    // reject this filter entirely, so a failed request must not abort search.
    let filtered = post("search", json!({
        "query": query,
        "params": "EgWKAQIIAWoKEAoQAxAEEAkQBQ%3D%3D"
    })).await;
    let mut items = filtered.as_ref().map(parse_search_items).unwrap_or_default();

    // Always retry with the unfiltered response when the filtered shelf fails
    // or cannot be decoded into playable songs.
    if items.is_empty() {
        let fallback = post("search", json!({
                "query": query
        })).await.map_err(|fallback_error| {
            match &filtered {
                Err(filtered_error) => format!(
                    "YouTube Music search failed. Filtered request: {filtered_error}. Fallback request: {fallback_error}"
                ),
                Ok(_) => fallback_error,
            }
        })?;
        items = parse_search_items(&fallback);
    }

    Ok(items)
}

const ARTIST_FILTER: &str = "EgWKAQIgAWoKEAoQAxAEEAkQBQ%3D%3D";

/// Artists by the names they have in the given language.
async fn search_artists_in(query: &str, language: &str) -> Result<Vec<SearchEntity>, String> {
    let response = post("search", json!({
        "query": query,
        "params": ARTIST_FILTER,
        "context": { "client": { "hl": language } }
    })).await?;
    Ok(parse_search_entities(&response, "artists"))
}

pub async fn search_entities(query: &str, kind: &str) -> Result<Vec<SearchEntity>, String> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(Vec::new());
    }

    let params = match kind {
        "artists" => ARTIST_FILTER,
        "albums" => "EgWKAQIYAWoKEAoQAxAEEAkQBQ%3D%3D",
        "playlists" => "EgWKAQIoAWoKEAoQAxAEEAkQBQ%3D%3D",
        _ => return Err(format!("Unsupported YouTube Music search type: {kind}")),
    };
    let filtered = post("search", json!({ "query": query, "params": params })).await;
    if let Ok(response) = &filtered {
        let entities = parse_search_entities(response, kind);
        if !entities.is_empty() {
            return Ok(entities);
        }
    }

    let fallback = post("search", json!({ "query": query }))
        .await
        .map_err(|fallback_error| match filtered {
            Err(filtered_error) => format!(
                "YouTube Music search failed. Filtered request: {filtered_error}. Fallback request: {fallback_error}"
            ),
            Ok(_) => fallback_error,
        })?;

    Ok(parse_search_entities(&fallback, kind))
}

fn normalize_artist_name(value: &str) -> String {
    let normalized = value.trim().to_lowercase();
    normalized
        .strip_suffix(" - topic")
        .unwrap_or(&normalized)
        .trim()
        .to_string()
}

/// Whether a title is the wanted name, or states it as the native one like `BTS(방탄소년단)`.
fn is_named(title: &str, wanted: &str) -> bool {
    let title = normalize_artist_name(title);
    title == wanted
        || title.strip_suffix(')').and_then(|title| title.split_once('('))
            .is_some_and(|(_, native)| native.trim() == wanted)
}

/// Languages in which an artist can carry a name of this script, as English results only
/// contain its romanized form.
fn native_languages(name: &str) -> &'static [&'static str] {
    let has = |from: char, to: char| name.chars().any(|ch| (from..=to).contains(&ch));
    if has('\u{3040}', '\u{30ff}') {
        &["ja"]
    } else if has('\u{ac00}', '\u{d7af}') {
        &["ko"]
    } else if has('\u{4e00}', '\u{9fff}') {
        &["ja", "zh-CN", "zh-TW"]
    } else if has('\u{0400}', '\u{04ff}') {
        &["ru", "uk"]
    } else {
        &[]
    }
}

/// The most relevant artist with exactly this name, a similar one is somebody else. Channels
/// generated by YouTube (`- Topic`) only count when the artist has no profile of their own.
fn pick_artist(artists: Vec<SearchEntity>, artist_name: &str) -> Option<SearchEntity> {
    let wanted = normalize_artist_name(artist_name);
    artists.into_iter()
        .filter(|artist| is_named(&artist.title, &wanted))
        .min_by_key(|artist| artist.title.trim().to_lowercase() != wanted)
}

/// Finds the YouTube Music profile of an artist known by name only.
pub async fn find_artist(artist_name: &str) -> Result<Option<SearchEntity>, String> {
    let artist_name = artist_name.trim();
    if artist_name.is_empty() || artist_name.len() > 200 {
        return Ok(None);
    }
    let found = pick_artist(search_entities(artist_name, "artists").await?, artist_name);
    if found.is_some() {
        return Ok(found);
    }
    for language in native_languages(artist_name) {
        if let Some(found) = pick_artist(search_artists_in(artist_name, language).await?, artist_name) {
            return Ok(Some(found));
        }
    }
    Ok(None)
}

/// Songs YouTube Music would continue with after the given one.
pub async fn related_songs(video_id: &str) -> Result<Vec<MusicItem>, String> {
    let video_id = page::validate_browse_id(video_id)?;
    let response = post("next", json!({
        "videoId": video_id,
        "playlistId": format!("RDAMVM{video_id}"),
        "params": "wAEB",
        "isAudioOnly": true,
        "enablePersistentPlaylistPanel": true,
        "tunerSettingValue": "AUTOMIX_SETTING_NORMAL"
    })).await?;
    let mut songs = parse_related_songs(&response);
    songs.retain(|song| song.video_id != video_id);
    Ok(songs)
}

/// Details of exactly one video. Uses the queue instead of the player, which YouTube
/// guards much more strictly and which knows neither artists nor albums.
pub async fn song(video_id: &str) -> Result<MusicItem, String> {
    let response = post("next", json!({ "videoId": video_id })).await?;
    parse_queue_song(&response, video_id)
        .ok_or_else(|| "YouTube Music has no details for this track.".to_string())
}

/// Asks for the audio of a video as the given app. The URL only works with its user agent.
pub async fn player(video_id: &str, app: &AppClient) -> Result<PlayerInfo, String> {
    let response = post_as(app, "player", json!({
        "videoId": video_id,
        "playbackContext": { "contentPlaybackContext": { "html5Preference": "HTML5_PREF_WANTS" } },
        "contentCheckOk": true,
        "racyCheckOk": true
    })).await?;
    parse_player_response(&response)
}

/// Prefers the original language over dubs and AAC over Opus: only the former can carry
/// cover art and plays in every web view.
fn audio_format_rank(format: &Value) -> (bool, bool, bool, u64) {
    let is_default = format.pointer("/audioTrack/audioIsDefault").and_then(Value::as_bool).unwrap_or(true);
    let is_compressed = format.get("isDrc").and_then(Value::as_bool).unwrap_or(false);
    let is_mp4 = format.get("mimeType").and_then(Value::as_str).unwrap_or("").starts_with("audio/mp4");
    let bitrate = format.get("bitrate").and_then(Value::as_u64).unwrap_or(0);
    (is_default, !is_compressed, is_mp4, bitrate)
}

fn parse_player_response(response: &Value) -> Result<PlayerInfo, String> {
    let status = response.pointer("/playabilityStatus/status").and_then(Value::as_str).unwrap_or("UNKNOWN");
    if status != "OK" {
        let reason = response.pointer("/playabilityStatus/reason").and_then(Value::as_str).unwrap_or(status);
        return Err(format!("YouTube Music cannot play this track: {reason}"));
    }
    let (format, audio_url) = response.pointer("/streamingData/adaptiveFormats")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|format| format.get("mimeType").and_then(Value::as_str).unwrap_or("").starts_with("audio/"))
        .filter_map(|format| Some((format, format.get("url")?.as_str()?)))
        .max_by_key(|(format, _)| audio_format_rank(format))
        .ok_or("YouTube Music did not provide a directly accessible audio stream for this track.")?;
    Ok(PlayerInfo {
        duration_seconds: response.pointer("/videoDetails/lengthSeconds").and_then(Value::as_str).and_then(|s| s.parse().ok()).unwrap_or(0),
        audio_url: audio_url.to_string(),
        mime_type: format.get("mimeType").and_then(Value::as_str).unwrap_or("audio/mp4").to_string(),
    })
}

pub async fn lyrics(video_id: &str) -> Result<Value, String> {
    let params = BASE64.encode(format!("\n\u{000b}{video_id}"));
    let response = post("get_transcript", json!({ "params": params })).await?;
    let mut groups = Vec::new();
    walk(&response, "transcriptCueGroupRenderer", &mut groups);
    let cues: Vec<Value> = groups.iter().filter_map(|group| {
        let cue = group.pointer("/cues/0/transcriptCueRenderer")?;
        let start = cue.get("startOffsetMs")?.as_str()
            .and_then(|value| value.parse::<u64>().ok())
            .or_else(|| cue.get("startOffsetMs").and_then(Value::as_u64))?;
        let text = cue.pointer("/cue/simpleText").and_then(Value::as_str)
            .unwrap_or("").trim_matches('♪').trim().to_string();
        if text.is_empty() { return None; }
        Some(json!({ "startOffsetMs": start, "text": text }))
    }).collect();
    if cues.is_empty() {
        return Err("YouTube Music has no transcript or synced lyrics for this track.".into());
    }
    Ok(json!({ "videoId": video_id, "cues": cues }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selects_the_original_aac_audio() {
        let format = |url: &str, mime: &str, bitrate: u64, is_default: bool| json!({
            "url": url,
            "mimeType": mime,
            "bitrate": bitrate,
            "audioTrack": { "audioIsDefault": is_default }
        });
        let response = json!({
            "playabilityStatus": { "status": "OK" },
            "videoDetails": { "lengthSeconds": "215" },
            "streamingData": { "adaptiveFormats": [
                format("video", "video/mp4", 900_000, true),
                format("opus", "audio/webm; codecs=\"opus\"", 160_000, true),
                format("dub", "audio/mp4", 256_000, false),
                format("low", "audio/mp4", 48_000, true),
                format("aac", "audio/mp4", 128_000, true),
                { "mimeType": "audio/mp4", "bitrate": 999_000, "signatureCipher": "s=1" }
            ] }
        });
        let player = parse_player_response(&response).unwrap();
        assert_eq!(player.audio_url, "aac");
        assert_eq!(player.duration_seconds, 215);
    }

    #[test]
    fn reports_why_there_is_no_audio() {
        let blocked = json!({ "playabilityStatus": { "status": "LOGIN_REQUIRED", "reason": "Sign in to confirm you're not a bot" } });
        assert!(parse_player_response(&blocked).err().unwrap().contains("not a bot"));

        let sabr_only = json!({
            "playabilityStatus": { "status": "OK" },
            "streamingData": { "adaptiveFormats": [{ "mimeType": "audio/mp4" }] }
        });
        assert!(parse_player_response(&sabr_only).err().unwrap().contains("directly accessible"));
    }

    #[test]
    fn picks_only_an_exact_artist_match() {
        let artist = |id: &str, title: &str| SearchEntity {
            id: id.into(), title: title.into(), subtitle: String::new(), thumbnail: String::new(),
        };
        let artists = vec![artist("UC1", "Artist Name Tribute"), artist("UC2", "Artist Name - Topic"), artist("UC3", "Artist Name")];
        assert_eq!(pick_artist(artists.clone(), " artist name ").unwrap().id, "UC3");
        assert!(pick_artist(artists, "Artist").is_none());
    }

    #[test]
    fn recognizes_the_native_name_of_an_artist() {
        assert!(is_named("BTS(방탄소년단)", "방탄소년단"));
        assert!(!is_named("Queen (Tribute Band)", "queen"));
        assert_eq!(native_languages("방탄소년단"), ["ko"]);
        assert_eq!(native_languages("宇多田ヒカル"), ["ja"]);
        assert!(native_languages("Beyoncé").is_empty());
    }
}
