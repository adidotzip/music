//! Asks Spicy Lyrics through its client SDK, for listeners without a key of their own.
//!
//! The SDK is remote code, and its frame only works within a page of the website. So that page is
//! opened in a web view of its own, `static/spicy-lyrics.js`. It has no permission for any native
//! command. The app evaluates a script in it and reads the result, the page cannot call the app.
//! The web view stays hidden unless the check for bots needs a click.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, State};
use tokio::time::{sleep, timeout, Instant};

const PAGE_URL: &str = "https://music.adi.rest/spicy-lyrics.html";
const POLL_INTERVAL: Duration = Duration::from_millis(100);
/// A page that is still loading may drop a script without calling back.
const SCRIPT_TIMEOUT: Duration = Duration::from_secs(2);
/// For how long the page may not react, for example because it cannot be loaded.
const MAX_SILENCE: Duration = Duration::from_secs(10);
/// The SDK gives up after a minute, which leaves time for a click.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(65);

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Method {
    GetLyrics,
    Search,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Request<'a> {
    id: u64,
    method: Method,
    argument: &'a Value,
    check_message: &'a str,
}

#[derive(Debug, Deserialize, PartialEq)]
struct Answer {
    value: Option<Value>,
    /// One of the error codes of the SDK.
    error: Option<String>,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Progress {
    is_check_visible: bool,
    answer: Option<Answer>,
}

#[derive(Default)]
struct Check {
    /// Requests that are still watching whether the check is needed.
    pending: usize,
    is_shown: bool,
}

impl Check {
    /// Returns whether the web view has to be shown or hidden.
    fn update(&mut self, is_needed: bool) -> Option<bool> {
        let has_changed = self.is_shown != is_needed;
        self.is_shown = is_needed;
        has_changed.then_some(is_needed)
    }

    /// Nobody would notice that the check was passed after the last request.
    fn finish(&mut self) -> Option<bool> {
        self.pending -= 1;
        if self.pending == 0 { self.update(false) } else { None }
    }
}

#[derive(Default)]
pub struct LyricsPage {
    last_id: AtomicU64,
    check: Mutex<Check>,
    view: view::View,
}

impl LyricsPage {
    fn check(&self) -> std::sync::MutexGuard<'_, Check> {
        self.check.lock().unwrap_or_else(|error| error.into_inner())
    }

    async fn ask(&self, app: &AppHandle, request: &Request<'_>) -> Result<Value, String> {
        let script = create_script(request)?;
        let started = Instant::now();
        let mut last_reaction = started;
        while started.elapsed() < REQUEST_TIMEOUT {
            let result = timeout(SCRIPT_TIMEOUT, self.view.evaluate(app, &script)).await;
            if let Ok(result) = result {
                if let Some(progress) = read_progress(&result?) {
                    last_reaction = Instant::now();
                    let change = self.check().update(progress.is_check_visible);
                    if let Some(is_visible) = change {
                        self.view.set_visible(app, is_visible).await;
                    }
                    if let Some(answer) = progress.answer {
                        return answer.value.ok_or(answer.error.unwrap_or_else(|| "invalid_response".into()));
                    }
                }
            }
            if last_reaction.elapsed() > MAX_SILENCE {
                // Opened again by the next request.
                self.view.close(app).await;
                return Err("network_error".into());
            }
            sleep(POLL_INTERVAL).await;
        }
        Err("timeout".into())
    }

    /// The listener closed the check and is not asked again until the next start.
    #[cfg(desktop)]
    pub fn dismiss_check(&self) {
        self.view.dismiss();
    }
}

fn create_script(request: &Request) -> Result<String, String> {
    // JSON is valid JavaScript, so nothing in the title of a song can run.
    let request = serde_json::to_string(request).map_err(|error| error.to_string())?;
    Ok(format!("JSON.stringify(window.spicyLyrics?.request({request}) ?? null)"))
}

/// Nothing while the page is not ready. The web view encodes the string of the page once more.
fn read_progress(result: &str) -> Option<Progress> {
    let json: String = serde_json::from_str(result).ok()?;
    serde_json::from_str(&json).ok()
}

/// Fails with an error code of the SDK.
#[tauri::command]
pub async fn spicy_lyrics_page_request(
    app: AppHandle,
    page: State<'_, LyricsPage>,
    method: Method,
    argument: Value,
    check_message: String,
) -> Result<Value, String> {
    let id = page.last_id.fetch_add(1, Ordering::Relaxed);
    let request = Request { id, method, argument: &argument, check_message: &check_message };
    page.check().pending += 1;
    let result = page.ask(&app, &request).await;
    let change = page.check().finish();
    if let Some(is_visible) = change {
        page.view.set_visible(&app, is_visible).await;
    }
    result
}

#[cfg(desktop)]
pub const WINDOW_LABEL: &str = "spicy-lyrics";

#[cfg(desktop)]
mod view {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Mutex;

    use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
    use tokio::sync::oneshot;

    use super::{PAGE_URL, WINDOW_LABEL};

    #[derive(Default)]
    pub struct View {
        /// Only one request may open the window.
        opening: tokio::sync::Mutex<()>,
        is_dismissed: AtomicBool,
    }

    impl View {
        async fn open(&self, app: &AppHandle) -> tauri::Result<WebviewWindow> {
            let _guard = self.opening.lock().await;
            if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
                return Ok(window);
            }
            let url = WebviewUrl::External(PAGE_URL.parse().expect("valid address"));
            WebviewWindowBuilder::new(app, WINDOW_LABEL, url)
                .title("Spicy Lyrics")
                .inner_size(400.0, 200.0)
                .resizable(false)
                .maximizable(false)
                .center()
                .theme(Some(tauri::Theme::Dark))
                .background_color(tauri::window::Color(0x24, 0x03, 0x07, 0xff))
                .skip_taskbar(true)
                .focused(false)
                .visible(false)
                .build()
        }

        /// The result of a script as JSON.
        pub async fn evaluate(&self, app: &AppHandle, script: &str) -> Result<String, String> {
            let window = self.open(app).await.map_err(|error| {
                eprintln!("Could not open the page for Spicy Lyrics: {error}");
                "frame_blocked"
            })?;
            let (sender, receiver) = oneshot::channel();
            let sender = Mutex::new(Some(sender));
            window
                .eval_with_callback(script, move |result| {
                    if let Some(sender) = sender.lock().ok().and_then(|mut sender| sender.take()) {
                        let _ = sender.send(result);
                    }
                })
                .map_err(|_| "network_error")?;
            // The callback is dropped when the page is replaced meanwhile.
            Ok(receiver.await.unwrap_or_default())
        }

        pub async fn set_visible(&self, app: &AppHandle, is_visible: bool) {
            let Some(window) = app.get_webview_window(WINDOW_LABEL) else { return };
            let result = if !is_visible {
                window.hide()
            } else if self.is_dismissed.load(Ordering::Relaxed) {
                Ok(())
            } else {
                window.show().and_then(|()| window.set_focus())
            };
            if let Err(error) = result {
                eprintln!("Could not show or hide the check of Spicy Lyrics: {error}");
            }
        }

        pub async fn close(&self, app: &AppHandle) {
            if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
                let _ = window.destroy();
            }
        }

        pub fn dismiss(&self) {
            self.is_dismissed.store(true, Ordering::Relaxed);
        }
    }
}

#[cfg(target_os = "android")]
mod view {
    use tauri::{AppHandle, Manager, Wry};
    use tauri_plugin_adi_android::AdiAndroid;

    use super::PAGE_URL;

    /// `LyricsPage.kt` has the web view.
    #[derive(Default)]
    pub struct View;

    /// Kotlin answers on the main thread, waiting for it must not block the other requests.
    async fn call<T: Send + 'static>(
        app: &AppHandle,
        action: impl FnOnce(&AdiAndroid<Wry>) -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || action(&app.state::<AdiAndroid<Wry>>()))
            .await
            .map_err(|error| error.to_string())?
    }

    impl View {
        /// The result of a script as JSON.
        pub async fn evaluate(&self, app: &AppHandle, script: &str) -> Result<String, String> {
            let script = script.to_string();
            call(app, move |android| android.run_in_lyrics_page(PAGE_URL, &script)).await.map_err(|error| {
                eprintln!("Could not use the page for Spicy Lyrics: {error}");
                "frame_blocked".into()
            })
        }

        pub async fn set_visible(&self, app: &AppHandle, is_visible: bool) {
            if let Err(error) = call(app, move |android| android.show_lyrics_page(is_visible)).await {
                eprintln!("Could not show or hide the check of Spicy Lyrics: {error}");
            }
        }

        pub async fn close(&self, app: &AppHandle) {
            let _ = call(app, |android| android.close_lyrics_page()).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn songs_cannot_run_scripts_in_the_page() {
        let argument = json!({ "title": "\"}); alert(1) //\n" });
        let request = Request { id: 1, method: Method::Search, argument: &argument, check_message: "Click" };
        assert_eq!(
            create_script(&request).unwrap(),
            r#"JSON.stringify(window.spicyLyrics?.request({"id":1,"method":"search","argument":{"title":"\"}); alert(1) //\n"},"checkMessage":"Click"}) ?? null)"#
        );
    }

    #[test]
    fn reads_what_the_page_reports() {
        let encode = |value: Value| serde_json::to_string(&value.to_string()).unwrap();
        for not_ready in ["", "null", r#""null""#, "nonsense"] {
            assert_eq!(read_progress(not_ready), None, "{not_ready:?}");
        }
        assert_eq!(
            read_progress(&encode(json!({ "isCheckVisible": true }))),
            Some(Progress { is_check_visible: true, answer: None })
        );
        let answered = read_progress(&encode(json!({ "isCheckVisible": false, "answer": { "error": "timeout" } })));
        assert_eq!(answered.unwrap().answer, Some(Answer { value: None, error: Some("timeout".into()) }));
    }

    #[test]
    fn shows_the_check_once_and_hides_it_with_the_last_request() {
        let mut check = Check { pending: 2, is_shown: false };
        assert_eq!(check.update(false), None);
        assert_eq!(check.update(true), Some(true));
        assert_eq!(check.update(true), None);
        assert_eq!(check.finish(), None);
        assert_eq!(check.finish(), Some(false));
    }
}
