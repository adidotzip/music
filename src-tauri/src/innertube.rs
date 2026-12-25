use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, CONTENT_TYPE, USER_AGENT as USER_AGENT_HEADER};
use serde::Serialize;
use serde_json::{json, Value};
use std::sync::OnceLock;
use std::time::Duration;
use tokio::sync::OnceCell;

pub const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HOME: &str = "https://music.youtube.com/";
const API: &str = "https://music.youtube.com/youtubei/v1";

static HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
static CLIENT_CONFIG: OnceCell<ClientConfig> = OnceCell::const_new();

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MusicItem {
    pub video_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: String,
    pub thumbnail: String,
    pub browse_id: Option<String>,
    pub year: Option<String>,
    pub release_date: Option<String>,
    pub genre: Option<String>,
    pub itunes_track_id: Option<u64>,
    pub is_explicit: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerInfo {
    pub video_id: String,
    pub title: String,
    pub duration_seconds: u64,
    pub audio_url: Option<String>,
    pub mime_type: Option<String>,
}

#[derive(Clone)]
struct ClientConfig {
    key: String,
    version: String,
    visitor_data: Option<String>,
}

fn client() -> reqwest::Client {
    HTTP_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .timeout(Duration::from_secs(25))
            .build()
            .expect("valid HTTP client")
    }).clone()
}

async fn config() -> Result<ClientConfig, String> {
    CLIENT_CONFIG.get_or_try_init(|| async {
        let html = client().get(HOME).header("Accept-Language", "en-US,en;q=0.9").send().await
            .map_err(|e| format!("Could not load YouTube Music client config: {e}"))?
            .error_for_status().map_err(|e| e.to_string())?
            .text().await.map_err(|e| e.to_string())?;
        let key = extract_string(&html, "INNERTUBE_API_KEY").ok_or("YouTube Music did not expose its InnerTube API key.")?;
        let version = extract_string(&html, "INNERTUBE_CLIENT_VERSION").ok_or("YouTube Music did not expose its client version.")?;
        let visitor_data = extract_string(&html, "VISITOR_DATA");
        Ok(ClientConfig { key, version, visitor_data })
    }).await.cloned()
}

fn extract_string(source: &str, key: &str) -> Option<String> {
    let needle = format!("\"{key}\":\"");
    let start = source.find(&needle)? + needle.len();
    let tail = &source[start..];
    let end = tail.find('"')?;
    Some(tail[..end].to_string())
}

fn context(cfg: &ClientConfig) -> Value {
    let mut client = json!({
        "clientName": "WEB_REMIX",
        "clientVersion": cfg.version,
        "hl": "en",
        "gl": "US"
    });
    if let Some(visitor) = &cfg.visitor_data {
        client["visitorData"] = json!(visitor);
    }
    json!({ "client": client })
}

async fn post(endpoint: &str, body: Value, cfg: &ClientConfig) -> Result<Value, String> {
    let url = format!("{API}/{endpoint}?key={}&prettyPrint=false", cfg.key);
    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert("x-goog-api-format-version", HeaderValue::from_static("1"));
    headers.insert(ACCEPT, HeaderValue::from_static("*/*"));
    headers.insert(USER_AGENT_HEADER, HeaderValue::from_static(USER_AGENT));
    headers.insert("x-origin", HeaderValue::from_static("https://music.youtube.com"));
    headers.insert("referer", HeaderValue::from_static(HOME));
    headers.insert("x-youtube-client-name", HeaderValue::from_static("67"));
    headers.insert("x-youtube-client-version", HeaderValue::from_str(&cfg.version).map_err(|e| e.to_string())?);
    let response = client().post(url).headers(headers).json(&body).send().await
        .map_err(|e| format!("InnerTube {endpoint} request failed: {e}"))?;
    let status = response.status();
    let value: Value = response.json().await.map_err(|e| format!("InnerTube returned invalid JSON: {e}"))?;
    if !status.is_success() {
        let reason = value.pointer("/error/message").and_then(Value::as_str).unwrap_or("request rejected");
        return Err(format!("InnerTube {endpoint} returned HTTP {status}: {reason}"));
    }
    Ok(value)
}

fn walk<'a>(value: &'a Value, key: &str, output: &mut Vec<&'a Value>) {
    match value {
        Value::Object(map) => {
            if let Some(found) = map.get(key) { output.push(found); }
            for child in map.values() { walk(child, key, output); }
        }
        Value::Array(items) => for child in items { walk(child, key, output); },
        _ => {}
    }
}

fn runs_text(value: &Value) -> String {
    value.get("runs").and_then(Value::as_array)
        .map(|runs| runs.iter().filter_map(|run| run.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join(""))
        .or_else(|| value.get("simpleText").and_then(Value::as_str).map(str::to_string))
        .unwrap_or_default()
}

fn parse_item(renderer: &Value) -> Option<MusicItem> {
    let columns = renderer.get("flexColumns").and_then(Value::as_array);
    let title = columns
        .and_then(|columns| columns.first())
        .and_then(|column| column.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
        .map(runs_text)
        .filter(|value| !value.trim().is_empty())
        .or_else(|| renderer.pointer("/title/runs/0/text").and_then(Value::as_str).map(str::to_string))
        .or_else(|| renderer.pointer("/title/simpleText").and_then(Value::as_str).map(str::to_string))
        .or_else(|| renderer.pointer("/musicTwoRowItemRenderer/title/runs/0/text").and_then(Value::as_str).map(str::to_string))?;
    if title.trim().is_empty() { return None; }

    let mut video_ids = Vec::new();
    walk(renderer, "videoId", &mut video_ids);
    let video_id = renderer.pointer("/playlistItemData/videoId").and_then(Value::as_str)
        .or_else(|| renderer.pointer("/navigationEndpoint/watchEndpoint/videoId").and_then(Value::as_str))
        .or_else(|| renderer.pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId").and_then(Value::as_str))
        .or_else(|| video_ids.into_iter().find_map(Value::as_str))?;

    let metadata = columns
        .and_then(|columns| columns.get(1))
        .map(|column| runs_text(&column["musicResponsiveListItemFlexColumnRenderer"]["text"]))
        .filter(|value| !value.trim().is_empty())
        .or_else(|| renderer.get("subtitle").map(runs_text))
        .or_else(|| renderer.get("longBylineText").map(runs_text))
        .or_else(|| renderer.get("shortBylineText").map(runs_text))
        .unwrap_or_default();
    let parts: Vec<&str> = metadata.split(" • ").map(str::trim).filter(|part| !part.is_empty()).collect();
    let artist = parts.first().copied().unwrap_or("Unknown artist").to_string();
    let album = parts.get(1).copied().unwrap_or("Single").to_string();

    let duration = renderer.get("fixedColumns").and_then(Value::as_array)
        .and_then(|values| values.first())
        .map(|value| runs_text(&value["musicResponsiveListItemFixedColumnRenderer"]["text"]))
        .filter(|value| !value.is_empty())
        .or_else(|| renderer.get("lengthText").map(runs_text))
        .or_else(|| renderer.get("duration").map(runs_text))
        .unwrap_or_default();

    let mut thumbnails = Vec::new();
    walk(renderer, "thumbnails", &mut thumbnails);
    let thumbnail = thumbnails.iter().filter_map(|value| value.as_array()).flat_map(|values| values.iter())
        .filter_map(|value| value.get("url").and_then(Value::as_str)).last().unwrap_or("").to_string();
    let browse_id = renderer.pointer("/navigationEndpoint/browseEndpoint/browseId")
        .and_then(Value::as_str).map(str::to_string);

    let mut explicit_badges = Vec::new();
    walk(renderer, "musicExplicitBadgeRenderer", &mut explicit_badges);
    let mut accessibility = Vec::new();
    walk(renderer, "accessibilityData", &mut accessibility);
    let is_explicit = !explicit_badges.is_empty() || accessibility.iter().any(|data| {
        data.get("label").and_then(Value::as_str)
            .is_some_and(|label| label.eq_ignore_ascii_case("explicit"))
    });

    Some(MusicItem {
        video_id: video_id.to_string(),
        title,
        artist,
        album,
        duration,
        thumbnail,
        browse_id,
        year: None,
        release_date: None,
        genre: None,
        itunes_track_id: None,
        is_explicit,
    })
}

fn normalize_metadata(value: &str) -> String {
    value.chars()
        .filter(|character| character.is_ascii_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

async fn enrich_with_itunes(query: &str, items: &mut [MusicItem]) {
    let url = format!(
        "https://itunes.apple.com/search?term={}&entity=song&limit=30&country=us",
        urlencoding::encode(query)
    );
    let response = match client().get(url).timeout(Duration::from_secs(5)).send().await {
        Ok(response) if response.status().is_success() => response,
        _ => return,
    };
    let payload: Value = match response.json().await {
        Ok(payload) => payload,
        Err(_) => return,
    };
    let Some(results) = payload.get("results").and_then(Value::as_array) else {
        return;
    };

    for item in items {
        // Only accept a strict title + artist match from iTunes. When it is
        // the same recording, prefer its canonical cover art even if YouTube
        // already supplied complete metadata. Keep YouTube metadata otherwise.
        let title = normalize_metadata(&item.title);
        let artist = normalize_metadata(&item.artist);
        let matched = results.iter().find(|result| {
            let result_title = result.get("trackName").and_then(Value::as_str).map(normalize_metadata).unwrap_or_default();
            let result_artist = result.get("artistName").and_then(Value::as_str).map(normalize_metadata).unwrap_or_default();
            result_title == title
                && !title.is_empty()
                && !artist.is_empty()
                && !result_artist.is_empty()
                && result_artist == artist
        });
        let Some(result) = matched else {
            continue;
        };

        if let Some(artwork) = result.get("artworkUrl100").and_then(Value::as_str) {
            item.thumbnail = artwork.replace("100x100bb", "600x600bb");
        }
        item.itunes_track_id = result.get("trackId").and_then(Value::as_u64);

        // iTunes remains a metadata fallback, not a replacement for complete
        // YouTube Music metadata.
        if item.album.is_empty() || item.album == "Single" {
            if let Some(album) = result.get("collectionName").and_then(Value::as_str) {
                item.album = album.to_string();
            }
        }
        if item.year.is_none() {
            if let Some(release_date) = result.get("releaseDate").and_then(Value::as_str) {
                item.year = release_date.get(..4).map(str::to_string);
                item.release_date = Some(release_date.to_string());
            }
        }
        if item.genre.is_none() {
            item.genre = result.get("primaryGenreName").and_then(Value::as_str).map(str::to_string);
        }
        if item.duration.is_empty() {
            if let Some(milliseconds) = result.get("trackTimeMillis").and_then(Value::as_u64) {
                let seconds = milliseconds / 1000;
                item.duration = format!("{}:{:02}", seconds / 60, seconds % 60);
            }
        }
    }
}

fn parse_search_items(response: &Value) -> Vec<MusicItem> {
    let mut renderers = Vec::new();
    walk(response, "musicResponsiveListItemRenderer", &mut renderers);
    // Some YouTube Music shelves use compact two-row song cards instead of
    // responsive list rows. They still carry a playable videoId.
    walk(response, "musicTwoRowItemRenderer", &mut renderers);

    let mut items = Vec::new();
    for renderer in renderers {
        if let Some(item) = parse_item(renderer) {
            let title = item.title.to_lowercase();
            let album = item.album.to_lowercase();
            let chart_terms = [
                "top 100", "top 50", "top songs", "global top", "worldwide",
                "global chart", "viral chart", "music chart", "daily chart",
                "weekly chart", "charts", "playlist", "mix", "radio",
            ];
            if chart_terms.iter().any(|term| title.contains(term) || album.contains(term)) {
                continue;
            }
            if !items.iter().any(|existing: &MusicItem| existing.video_id == item.video_id) {
                items.push(item);
            }
        }
    }
    items
}
pub async fn search(query: &str) -> Result<Vec<MusicItem>, String> {
    let query = query.trim();
    if query.is_empty() { return Ok(Vec::new()); }
    let cfg = config().await?;

    // Try the Songs-filtered shelf first. Some anonymous WEB_REMIX sessions
    // reject this filter entirely, so a failed request must not abort search.
    let filtered = post("search", json!({
        "context": context(&cfg),
        "query": query,
        "params": "EgWKAQIIAWoKEAoQAxAEEAkQBQ%3D%3D"
    }), &cfg).await;
    let mut items = filtered.as_ref().map(parse_search_items).unwrap_or_default();

    // Always retry with the unfiltered response when the filtered shelf fails
    // or cannot be decoded into playable songs.
    if items.is_empty() {
        let fallback = post("search", json!({
            "context": context(&cfg),
            "query": query
        }), &cfg).await.map_err(|fallback_error| {
            match &filtered {
                Err(filtered_error) => format!(
                    "YouTube Music search failed. Filtered request: {filtered_error}. Fallback request: {fallback_error}"
                ),
                Ok(_) => fallback_error,
            }
        })?;
        items = parse_search_items(&fallback);
    }

    enrich_with_itunes(query, &mut items).await;
    Ok(items)
}
pub async fn player(video_id: &str) -> Result<PlayerInfo, String> {
    let cfg = config().await?;
    let web_response = post("player", json!({
        "context": context(&cfg),
        "videoId": video_id,
        "contentCheckOk": true,
        "racyCheckOk": true
    }), &cfg).await?;

    // WEB_REMIX increasingly returns SABR-only playback data without direct
    // audio URLs. Try the Android InnerTube client as a fallback, which often
    // exposes regular adaptive audio formats for desktop downloads.
    let has_direct_audio = |response: &Value| {
        response.pointer("/streamingData/adaptiveFormats")
            .and_then(Value::as_array)
            .is_some_and(|formats| formats.iter().any(|format| {
                format.get("mimeType").and_then(Value::as_str).unwrap_or("").starts_with("audio/")
                    && format.get("url").and_then(Value::as_str).is_some()
            }))
    };

    let response = if has_direct_audio(&web_response) {
        web_response
    } else {
        let android_context = json!({
            "client": {
                "clientName": "ANDROID",
                "clientVersion": "20.10.38",
                "androidSdkVersion": 30,
                "hl": "en",
                "gl": "US"
            }
        });
        post("player", json!({
            "context": android_context,
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true
        }), &cfg).await.unwrap_or(web_response)
    };

    let status = response.pointer("/playabilityStatus/status").and_then(Value::as_str).unwrap_or("UNKNOWN");
    if status != "OK" {
        let reason = response.pointer("/playabilityStatus/reason").and_then(Value::as_str).unwrap_or(status);
        return Err(format!("YouTube Music cannot play this track: {reason}"));
    }
    let formats = response.pointer("/streamingData/adaptiveFormats").and_then(Value::as_array).cloned().unwrap_or_default();
    let format = formats.iter().filter(|format| {
        let mime = format.get("mimeType").and_then(Value::as_str).unwrap_or("");
        mime.starts_with("audio/") && format.get("url").and_then(Value::as_str).is_some()
    }).max_by_key(|format| format.get("bitrate").and_then(Value::as_u64).unwrap_or(0));
    let audio_url = format.and_then(|f| f.get("url").and_then(Value::as_str).map(str::to_string));
    let mime_type = format.and_then(|f| f.get("mimeType").and_then(Value::as_str).map(str::to_string));
    let duration_seconds = response.pointer("/videoDetails/lengthSeconds").and_then(Value::as_str).and_then(|s| s.parse().ok()).unwrap_or(0);
    let title = response.pointer("/videoDetails/title").and_then(Value::as_str).unwrap_or("").to_string();
    Ok(PlayerInfo { video_id: video_id.to_string(), title, duration_seconds, audio_url, mime_type })
}
pub async fn browse(browse_id: &str) -> Result<Value, String> {
    let cfg = config().await?;
    post("browse", json!({ "context": context(&cfg), "browseId": browse_id }), &cfg).await
}

pub async fn next(video_id: &str) -> Result<Value, String> {
    let cfg = config().await?;
    post("next", json!({ "context": context(&cfg), "videoId": video_id }), &cfg).await
}

pub async fn lyrics(video_id: &str) -> Result<Value, String> {
    let cfg = config().await?;
    let params = BASE64.encode(format!("\n\u{000b}{video_id}"));
    let response = post("get_transcript", json!({
        "context": context(&cfg),
        "params": params
    }), &cfg).await?;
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

pub async fn get_queue(video_id: &str) -> Result<Value, String> {
    let cfg = config().await?;
    post("music/get_queue", json!({
        "context": context(&cfg),
        "videoIds": [video_id]
    }), &cfg).await
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_sparse_playable_song_rows_without_duration() {
        let response = json!({
            "musicShelfRenderer": {
                "contents": [{
                    "musicResponsiveListItemRenderer": {
                        "flexColumns": [
                            {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "STFU"}]}}},
                            {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Drake"}]}}}
                        ],
                        "playlistItemData": {"videoId": "video-123"}
                    }
                }]
            }
        });
        let songs = parse_search_items(&response);
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].video_id, "video-123");
        assert_eq!(songs[0].title, "STFU");
        assert_eq!(songs[0].artist, "Drake");
        assert_eq!(songs[0].duration, "");
    }

    #[test]
    fn parses_two_row_song_cards() {
        let response = json!({
            "musicTwoRowItemRenderer": {
                "title": {"runs": [{"text": "Example Song"}]},
                "subtitle": {"runs": [{"text": "Example Artist"}, {"text": " • "}, {"text": "Example Album"}]},
                "navigationEndpoint": {"watchEndpoint": {"videoId": "video-456"}}
            }
        });
        let songs = parse_search_items(&response);
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].video_id, "video-456");
        assert_eq!(songs[0].title, "Example Song");
        assert_eq!(songs[0].artist, "Example Artist");
        assert_eq!(songs[0].album, "Example Album");
    }
}
