use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, CONTENT_TYPE, RETRY_AFTER, USER_AGENT as USER_AGENT_HEADER};
use reqwest::StatusCode;
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

use crate::http::{client, USER_AGENT};

const HOME: &str = "https://music.youtube.com/";
const API: &str = "https://music.youtube.com/youtubei/v1";
/// Host of the clients that `post_as` speaks for.
#[cfg(desktop)]
const YOUTUBE_ORIGIN: &str = "https://www.youtube.com";
const CONFIG_LIFETIME: Duration = Duration::from_secs(6 * 60 * 60);
/// Some requests are rejected for reasons a new config cannot fix, so a config this
/// young is never replaced.
const CONFIG_MIN_AGE: Duration = Duration::from_secs(5 * 60);
/// How often `post_with_retry` repeats a request before it gives up.
const MAX_RETRIES: u32 = 4;
const MAX_RETRY_DELAY: Duration = Duration::from_secs(30);

static CONFIG: Mutex<Option<CachedConfig>> = Mutex::const_new(None);

#[derive(Clone)]
struct ClientConfig {
    key: String,
    version: String,
    visitor_data: Option<String>,
}

/// Identity of a YouTube app. YouTube signs stream URLs for the app that asked, so the
/// request headers, the client context and the later download all have to agree.
#[cfg(desktop)]
pub struct AppClient {
    pub name: &'static str,
    pub version: &'static str,
    /// Number YouTube uses for this client in request headers.
    pub id: &'static str,
    pub user_agent: &'static str,
    pub os_name: &'static str,
    pub os_version: &'static str,
    pub device_make: Option<&'static str>,
    pub device_model: Option<&'static str>,
    pub android_sdk_version: Option<u32>,
}

struct CachedConfig {
    config: ClientConfig,
    loaded_at: Instant,
}

enum RequestError {
    /// YouTube answered, but refused the request.
    Rejected { message: String, status: StatusCode, retry_after: Option<Duration> },
    Failed(String),
}

impl RequestError {
    /// How long to wait before the given retry, `None` when repeating the request is pointless.
    fn retry_delay(&self, retry: u32) -> Option<Duration> {
        if retry >= MAX_RETRIES {
            return None;
        }
        let backoff = Duration::from_secs(1 << retry);
        match self {
            Self::Failed(_) => Some(backoff),
            Self::Rejected { status, retry_after, .. } => {
                (*status == StatusCode::TOO_MANY_REQUESTS || status.is_server_error())
                    .then(|| retry_after.unwrap_or(backoff).max(backoff).min(MAX_RETRY_DELAY))
            }
        }
    }
}

impl From<RequestError> for String {
    fn from(error: RequestError) -> Self {
        match error {
            RequestError::Rejected { message, .. } | RequestError::Failed(message) => message,
        }
    }
}

async fn load_config() -> Result<ClientConfig, String> {
    let html = client().get(HOME).header("Accept-Language", "en-US,en;q=0.9").send().await
        .map_err(|e| format!("Could not load YouTube Music client config: {e}"))?
        .error_for_status().map_err(|e| e.to_string())?
        .text().await.map_err(|e| e.to_string())?;
    let key = extract_string(&html, "INNERTUBE_API_KEY").ok_or("YouTube Music did not expose its InnerTube API key.")?;
    let version = extract_string(&html, "INNERTUBE_CLIENT_VERSION").ok_or("YouTube Music did not expose its client version.")?;
    let visitor_data = extract_string(&html, "VISITOR_DATA");
    Ok(ClientConfig { key, version, visitor_data })
}

/// Returns the shared config, loading it again once it is older than `max_age`.
async fn config(max_age: Duration) -> Result<ClientConfig, String> {
    let mut cached = CONFIG.lock().await;
    if let Some(cached) = cached.as_ref().filter(|cached| cached.loaded_at.elapsed() < max_age) {
        return Ok(cached.config.clone());
    }

    let config = load_config().await?;
    *cached = Some(CachedConfig { config: config.clone(), loaded_at: Instant::now() });
    Ok(config)
}

fn extract_string(source: &str, key: &str) -> Option<String> {
    let needle = format!("\"{key}\":\"");
    let start = source.find(&needle)? + needle.len();
    let tail = &source[start..];
    let end = tail.find('"')?;
    Some(tail[..end].to_string())
}

/// Set in the body of a request to receive names in another language than English.
const LANGUAGE: &str = "/context/client/hl";

fn context(cfg: &ClientConfig, language: &str) -> Value {
    let mut client = json!({
        "clientName": "WEB_REMIX",
        "clientVersion": cfg.version,
        "hl": language,
        "gl": "US"
    });
    if let Some(visitor) = &cfg.visitor_data {
        client["visitorData"] = json!(visitor);
    }
    json!({ "client": client })
}

async fn send(endpoint: &str, body: &Value, cfg: &ClientConfig) -> Result<Value, RequestError> {
    let mut body = body.clone();
    let language = body.pointer(LANGUAGE).and_then(Value::as_str).unwrap_or("en").to_string();
    body["context"] = context(cfg, &language);

    let url = format!("{API}/{endpoint}?key={}&prettyPrint=false", cfg.key);
    let version = HeaderValue::from_str(&cfg.version).map_err(|e| RequestError::Failed(e.to_string()))?;
    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert("x-goog-api-format-version", HeaderValue::from_static("1"));
    headers.insert(ACCEPT, HeaderValue::from_static("*/*"));
    headers.insert(USER_AGENT_HEADER, HeaderValue::from_static(USER_AGENT));
    headers.insert("x-origin", HeaderValue::from_static("https://music.youtube.com"));
    headers.insert("referer", HeaderValue::from_static(HOME));
    headers.insert("x-youtube-client-name", HeaderValue::from_static("67"));
    headers.insert("x-youtube-client-version", version);
    execute(endpoint, client().post(url).headers(headers).json(&body)).await
}

async fn execute(endpoint: &str, request: reqwest::RequestBuilder) -> Result<Value, RequestError> {
    let response = request.send().await
        .map_err(|e| RequestError::Failed(format!("InnerTube {endpoint} request failed: {e}")))?;
    let status = response.status();
    let retry_after = response.headers().get(RETRY_AFTER)
        .and_then(|value| value.to_str().ok()?.parse().ok())
        .map(Duration::from_secs);
    let value = response.json::<Value>().await;
    if !status.is_success() {
        let value = value.unwrap_or_default();
        let reason = value.pointer("/error/message").and_then(Value::as_str).unwrap_or("request rejected");
        return Err(RequestError::Rejected {
            message: format!("InnerTube {endpoint} returned HTTP {status}: {reason}"),
            status,
            retry_after,
        });
    }
    value.map_err(|e| RequestError::Failed(format!("InnerTube returned invalid JSON: {e}")))
}

#[cfg(desktop)]
fn app_context(app: &AppClient, visitor_data: Option<&str>) -> Value {
    let mut client = json!({
        "clientName": app.name,
        "clientVersion": app.version,
        "userAgent": app.user_agent,
        "osName": app.os_name,
        "osVersion": app.os_version,
        "hl": "en",
        "gl": "US"
    });
    let optional = [
        ("deviceMake", app.device_make.map(Value::from)),
        ("deviceModel", app.device_model.map(Value::from)),
        ("androidSdkVersion", app.android_sdk_version.map(Value::from)),
        ("visitorData", visitor_data.map(Value::from)),
    ];
    for (key, value) in optional {
        if let Some(value) = value {
            client[key] = value;
        }
    }
    json!({ "client": client })
}

#[cfg(desktop)]
fn app_request(app: &AppClient, endpoint: &str, mut body: Value, visitor_data: Option<&str>) -> reqwest::RequestBuilder {
    body["context"] = app_context(app, visitor_data);
    let mut request = client()
        .post(format!("{YOUTUBE_ORIGIN}/youtubei/v1/{endpoint}?prettyPrint=false"))
        .header(USER_AGENT_HEADER, app.user_agent)
        .header("origin", YOUTUBE_ORIGIN)
        .header("x-youtube-client-name", app.id)
        .header("x-youtube-client-version", app.version)
        .json(&body);
    if let Some(visitor_data) = visitor_data {
        request = request.header("x-goog-visitor-id", visitor_data);
    }
    request
}

/// Sends a request as one of YouTube's apps.
#[cfg(desktop)]
pub async fn post_as(app: &AppClient, endpoint: &str, body: Value) -> Result<Value, String> {
    // Requests without a visitor are taken for a bot more often, but can still succeed.
    let visitor_data = config(CONFIG_LIFETIME).await.ok().and_then(|config| config.visitor_data);
    Ok(execute(endpoint, app_request(app, endpoint, body, visitor_data.as_deref())).await?)
}

async fn try_post(endpoint: &str, body: &Value) -> Result<Value, RequestError> {
    let cfg = config(CONFIG_LIFETIME).await.map_err(RequestError::Failed)?;
    match send(endpoint, body, &cfg).await {
        Err(error @ RequestError::Rejected { .. }) => {
            let fresh = config(CONFIG_MIN_AGE).await.map_err(RequestError::Failed)?;
            if fresh.visitor_data == cfg.visitor_data && fresh.key == cfg.key && fresh.version == cfg.version {
                return Err(error);
            }
            send(endpoint, body, &fresh).await
        }
        result => result,
    }
}

/// Sends a request as the YouTube Music web client.
/// A rejected request is repeated once if YouTube may have retired the cached config.
pub async fn post(endpoint: &str, body: Value) -> Result<Value, String> {
    Ok(try_post(endpoint, &body).await?)
}

/// Like `post`, but waits out rate limits and outages. Meant for long series of requests, in
/// which a single failure would lose the rest.
pub async fn post_with_retry(endpoint: &str, body: Value) -> Result<Value, String> {
    let mut retry = 0;
    loop {
        let error = match try_post(endpoint, &body).await {
            Ok(response) => return Ok(response),
            Err(error) => error,
        };
        let Some(delay) = error.retry_delay(retry) else { return Err(error.into()); };
        tokio::time::sleep(delay).await;
        retry += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_values_from_the_page_config() {
        let html = r#"ytcfg.set({"INNERTUBE_API_KEY":"key","VISITOR_DATA":"visitor"})"#;
        assert_eq!(extract_string(html, "INNERTUBE_API_KEY").as_deref(), Some("key"));
        assert_eq!(extract_string(html, "INNERTUBE_CLIENT_VERSION"), None);
    }

    #[cfg(desktop)]
    #[test]
    fn app_requests_use_one_identity_throughout() {
        let app = AppClient {
            name: "APP",
            version: "1.2",
            id: "42",
            user_agent: "app/1.2",
            os_name: "OS",
            os_version: "9",
            device_make: None,
            device_model: None,
            android_sdk_version: None,
        };
        let request = app_request(&app, "player", json!({ "videoId": "id" }), Some("visitor")).build().unwrap();
        let header = |name: &str| request.headers().get(name).unwrap().to_str().unwrap().to_string();
        assert_eq!(header("user-agent"), "app/1.2");
        assert_eq!(header("x-youtube-client-name"), "42");
        assert_eq!(header("x-youtube-client-version"), "1.2");
        assert_eq!(header("x-goog-visitor-id"), "visitor");

        let body: Value = serde_json::from_slice(request.body().unwrap().as_bytes().unwrap()).unwrap();
        assert_eq!(body["videoId"], "id");
        assert_eq!(body["context"]["client"]["clientName"], "APP");
        assert_eq!(body["context"]["client"]["userAgent"], "app/1.2");
        assert_eq!(body["context"]["client"]["visitorData"], "visitor");
        assert!(body["context"]["client"].get("deviceModel").is_none());
    }

    #[test]
    fn retries_only_what_can_recover() {
        let rejected = |status, retry_after| RequestError::Rejected { message: String::new(), status, retry_after };
        let seconds = Duration::from_secs;
        assert_eq!(RequestError::Failed(String::new()).retry_delay(0), Some(seconds(1)));
        assert_eq!(rejected(StatusCode::BAD_GATEWAY, None).retry_delay(2), Some(seconds(4)));
        assert_eq!(rejected(StatusCode::TOO_MANY_REQUESTS, Some(seconds(7))).retry_delay(0), Some(seconds(7)));
        assert_eq!(rejected(StatusCode::TOO_MANY_REQUESTS, Some(seconds(900))).retry_delay(0), Some(MAX_RETRY_DELAY));
        assert_eq!(rejected(StatusCode::NOT_FOUND, None).retry_delay(0), None);
        assert_eq!(RequestError::Failed(String::new()).retry_delay(MAX_RETRIES), None);
    }

    #[test]
    fn context_omits_missing_visitor_data() {
        let mut cfg = ClientConfig { key: "key".into(), version: "1".into(), visitor_data: None };
        assert!(context(&cfg, "en")["client"].get("visitorData").is_none());
        cfg.visitor_data = Some("visitor".into());
        assert_eq!(context(&cfg, "en")["client"]["visitorData"], "visitor");
    }
}
