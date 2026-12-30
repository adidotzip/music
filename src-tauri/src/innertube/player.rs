//! Where the audio of a video can be loaded from. Streaming is part of the desktop app only.

use serde_json::{json, Value};

use super::client::{post_as, AppClient};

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
}
