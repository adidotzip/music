//! Requests to lyrics services. What they answer is read by `src/lib/discovery/lyrics`, the
//! same as on the website. Here they share connections, are free of the rules for web pages, and
//! can use the key of the listener without the page knowing it.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use reqwest::{header, StatusCode, Url};
use serde::Serialize;
use tauri::{AppHandle, State};
use tokio::sync::oneshot;

use crate::http::client;
use crate::spicy_lyrics_key::{self, KeyVault};

/// Several services ask apps to say who they are.
const APP_USER_AGENT: &str = concat!("AdiMusic/", env!("CARGO_PKG_VERSION"));
const TIMEOUT: Duration = Duration::from_secs(8);
/// Synchronized lyrics of very long songs take a few hundred kilobytes.
const MAX_BODY_BYTES: usize = 4 * 1024 * 1024;
const SPICY_LYRICS_HOST: &str = "api.spicylyrics.org";

/// The page cannot use this to reach anything else.
const HOSTS: &[&str] = &[
    "lyrics.adi.rest",
    SPICY_LYRICS_HOST,
    "unison.betterlyrics.org",
    "api.betterlyrics.org",
    "api.lrcmux.dev",
    "lrclib.net",
    "lrc.red",
];

/// Requests that are still running, by the id the page gave them.
#[derive(Default)]
pub struct LyricsRequests(Mutex<HashMap<u64, oneshot::Sender<()>>>);

impl LyricsRequests {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<u64, oneshot::Sender<()>>> {
        self.0.lock().unwrap_or_else(|error| error.into_inner())
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsResponse {
    status: u16,
    body: String,
    /// In seconds.
    retry_after: Option<u64>,
}

fn parse_url(url: &str) -> Result<Url, String> {
    let url = Url::parse(url).map_err(|_| "invalid_url")?;
    let is_allowed = url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.host_str().is_some_and(|host| HOSTS.contains(&host));
    if is_allowed { Ok(url) } else { Err("host_not_allowed".into()) }
}

/// Errors are codes, because those of the HTTP client contain the address and with it the song.
async fn send(url: Url, key: Option<&str>) -> Result<LyricsResponse, String> {
    let mut request = client()
        .get(url)
        .header(header::USER_AGENT, APP_USER_AGENT)
        .header(header::ACCEPT, "application/json")
        .timeout(TIMEOUT);
    if let Some(key) = key {
        // Marked as sensitive, and dropped when a redirect leaves the host.
        request = request.bearer_auth(key);
    }

    let code = |error: reqwest::Error| if error.is_timeout() { "timeout" } else { "network" };
    let mut response = request.send().await.map_err(code)?;
    let status = response.status().as_u16();
    let retry_after = response
        .headers()
        .get(header::RETRY_AFTER)
        .and_then(|value| value.to_str().ok()?.trim().parse().ok());
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(code)? {
        if body.len() + chunk.len() > MAX_BODY_BYTES {
            return Err("too_large".into());
        }
        body.extend_from_slice(&chunk);
    }
    let body = String::from_utf8(body).map_err(|_| "invalid_response")?;
    Ok(LyricsResponse { status, body, retry_after })
}

async fn request(app: &AppHandle, vault: &KeyVault, url: Url) -> Result<LyricsResponse, String> {
    if url.host_str() != Some(SPICY_LYRICS_HOST) {
        return send(url, None).await;
    }

    let key = spicy_lyrics_key::usable_key(app, vault).await.ok_or("missing_key")?;
    let response = send(url, Some(&key)).await?;
    if response.status == StatusCode::UNAUTHORIZED.as_u16() {
        spicy_lyrics_key::mark_invalid(app, vault, &key).await;
    }
    Ok(response)
}

#[tauri::command]
pub async fn lyrics_request(
    app: AppHandle,
    requests: State<'_, LyricsRequests>,
    vault: State<'_, KeyVault>,
    request_id: u64,
    url: String,
) -> Result<LyricsResponse, String> {
    let url = parse_url(&url)?;
    let (cancel, cancelled) = oneshot::channel();
    requests.lock().insert(request_id, cancel);
    // Dropping the request closes its connection.
    let result = tokio::select! {
        result = request(&app, &vault, url) => result,
        _ = cancelled => Err("cancelled".into()),
    };
    requests.lock().remove(&request_id);
    result
}

#[tauri::command]
pub fn lyrics_cancel(requests: State<'_, LyricsRequests>, request_id: u64) {
    if let Some(cancel) = requests.lock().remove(&request_id) {
        let _ = cancel.send(());
    }
}

fn judge_key(status: u16) -> Result<(), &'static str> {
    match status {
        200..=299 => Ok(()),
        401 | 403 => Err("rejected"),
        429 => Err("rate_limited"),
        _ => Err("unavailable"),
    }
}

/// Asks for a single search result, the smallest request that needs a key.
pub async fn check_spicy_lyrics_key(key: &str) -> Result<(), String> {
    let url = parse_url(&format!("https://{SPICY_LYRICS_HOST}/v1/tracks/search?q=music&limit=1"))?;
    let response = send(url, Some(key)).await.map_err(|_| "unavailable")?;
    judge_key(response.status).map_err(String::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn reaches_only_lyrics_services() {
        assert!(parse_url("https://lrclib.net/api/search?track_name=a").is_ok());
        for url in [
            "http://lrclib.net/api/search",
            "https://lrclib.net:8443/",
            "https://lrclib.net.example.com/",
            "https://user@lrclib.net/",
            "https://127.0.0.1/",
            "file:///etc/passwd",
            "nonsense",
        ] {
            assert!(parse_url(url).is_err(), "{url}");
        }
    }

    #[test]
    fn does_not_blame_the_key_for_an_outage() {
        assert_eq!(judge_key(200), Ok(()));
        assert_eq!(judge_key(401), Err("rejected"));
        assert_eq!(judge_key(429), Err("rate_limited"));
        assert_eq!(judge_key(503), Err("unavailable"));
    }

    /// Answers one request and returns what was sent.
    async fn serve(answer: &'static str) -> (Url, tokio::task::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap();
        let request = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut buffer = vec![0; 4096];
            let length = stream.read(&mut buffer).await.unwrap();
            stream.write_all(answer.as_bytes()).await.unwrap();
            String::from_utf8_lossy(&buffer[..length]).to_ascii_lowercase()
        });
        (url, request)
    }

    #[tokio::test]
    async fn passes_on_status_body_and_retry_time() {
        let (url, request) =
            serve("HTTP/1.1 429 Too Many\r\nRetry-After: 30\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}").await;
        let response = send(url, None).await.unwrap();
        assert_eq!((response.status, response.body.as_str(), response.retry_after), (429, "{}", Some(30)));
        let request = request.await.unwrap();
        assert!(request.contains("user-agent: adimusic/"));
        assert!(!request.contains("authorization"));
    }

    #[tokio::test]
    async fn sends_the_key_as_a_header_only() {
        let (url, request) = serve("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}").await;
        send(url, Some("sl_sk_test")).await.unwrap();
        let request = request.await.unwrap();
        assert!(request.contains("authorization: bearer sl_sk_test"));
        assert!(request.starts_with("get / http"));
    }

    #[tokio::test]
    async fn errors_do_not_name_the_song_or_the_key() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        let url = Url::parse(&format!("http://{address}/?song=private")).unwrap();
        assert_eq!(send(url, Some("sl_sk_test")).await.unwrap_err(), "network");
    }
}
