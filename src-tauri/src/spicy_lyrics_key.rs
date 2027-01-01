//! The API key for Spicy Lyrics, which every listener brings along. It is checked once when it
//! is saved. The result is stored with it, so that neither a start nor a lookup checks it again.
//! It never returns to the page and is only sent to Spicy Lyrics.

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tokio::sync::Mutex;

use crate::{lyrics_service, secret_store};

const SECRET_NAME: &str = "spicy-lyrics-api-key";
const MAX_KEY_LENGTH: usize = 256;

/// Has no `Debug` on purpose, the key must not end up in a log.
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredKey {
    key: String,
    /// False once the service refused it. It is not sent again then.
    is_valid: bool,
}

#[derive(Default)]
struct VaultState {
    /// Whether the credential store was read, it is asked only once.
    is_loaded: bool,
    stored: Option<StoredKey>,
    /// Without a credential store the key is only kept until the app is closed.
    is_persistent: bool,
}

#[derive(Default)]
pub struct KeyVault(Mutex<VaultState>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyStatus {
    state: &'static str,
    is_persistent: bool,
}

impl VaultState {
    fn status(&self) -> KeyStatus {
        let state = match &self.stored {
            None => "missing",
            Some(StoredKey { is_valid: true, .. }) => "valid",
            Some(_) => "invalid",
        };
        KeyStatus { state, is_persistent: self.is_persistent }
    }
}

async fn use_store<T: Send + 'static>(
    app: &AppHandle,
    action: impl FnOnce(&AppHandle) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || action(&app)).await.map_err(|error| error.to_string())?
}

async fn store(app: &AppHandle, stored: &StoredKey) -> bool {
    let Ok(secret) = serde_json::to_string(stored) else { return false };
    match use_store(app, move |app| secret_store::write(app, SECRET_NAME, &secret)).await {
        Ok(()) => true,
        Err(error) => {
            eprintln!("The Spicy Lyrics key is only kept until the app is closed: {error}");
            false
        }
    }
}

async fn load(app: &AppHandle, state: &mut VaultState) {
    if state.is_loaded {
        return;
    }
    match use_store(app, |app| secret_store::read(app, SECRET_NAME)).await {
        Ok(secret) => {
            state.stored = secret.and_then(|secret| serde_json::from_str(&secret).ok());
            state.is_persistent = true;
            state.is_loaded = true;
        }
        // Not remembered as loaded, the store may only be locked at the moment.
        Err(error) => eprintln!("The credential store could not be read: {error}"),
    }
}

/// The key if it may be used.
pub async fn usable_key(app: &AppHandle, vault: &KeyVault) -> Option<String> {
    let mut state = vault.0.lock().await;
    load(app, &mut state).await;
    state.stored.as_ref().filter(|stored| stored.is_valid).map(|stored| stored.key.clone())
}

/// Remembers that the service refused `key`, unless it was replaced meanwhile.
pub async fn mark_invalid(app: &AppHandle, vault: &KeyVault, key: &str) {
    let mut state = vault.0.lock().await;
    let Some(stored) = state.stored.as_mut().filter(|stored| stored.key == key && stored.is_valid) else { return };
    stored.is_valid = false;
    let stored = stored.clone();
    if state.is_persistent {
        store(app, &stored).await;
    }
}

/// Only what can be part of a header is accepted, before anything is sent.
fn clean_key(key: &str) -> Option<&str> {
    let key = key.trim();
    let is_plausible = !key.is_empty()
        && key.len() <= MAX_KEY_LENGTH
        && key.bytes().all(|byte| byte.is_ascii_graphic());
    is_plausible.then_some(key)
}

#[tauri::command]
pub async fn spicy_lyrics_key_status(app: AppHandle, vault: State<'_, KeyVault>) -> Result<KeyStatus, String> {
    let mut state = vault.0.lock().await;
    load(&app, &mut state).await;
    Ok(state.status())
}

/// Checks the key and replaces the previous one. Fails with a code the page knows, and keeps
/// the previous key then.
#[tauri::command]
pub async fn spicy_lyrics_key_save(
    app: AppHandle,
    vault: State<'_, KeyVault>,
    key: String,
) -> Result<KeyStatus, String> {
    let key = clean_key(&key).ok_or("invalid_format")?;
    lyrics_service::check_spicy_lyrics_key(key).await?;

    let stored = StoredKey { key: key.to_string(), is_valid: true };
    let mut state = vault.0.lock().await;
    state.is_persistent = store(&app, &stored).await;
    state.stored = Some(stored);
    state.is_loaded = true;
    Ok(state.status())
}

#[tauri::command]
pub async fn spicy_lyrics_key_remove(app: AppHandle, vault: State<'_, KeyVault>) -> Result<(), String> {
    let mut state = vault.0.lock().await;
    let was_persistent = state.is_persistent;
    state.stored = None;
    state.is_loaded = true;
    match use_store(&app, |app| secret_store::delete(app, SECRET_NAME)).await {
        // Nothing was stored where there is no store.
        Err(_) if !was_persistent => Ok(()),
        result => result,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_keys_that_fit_into_a_header() {
        assert_eq!(clean_key("  sl_sk_abc-123 \n"), Some("sl_sk_abc-123"));
        for key in ["", "  ", "two words", "line\nbreak", "ключ", &"x".repeat(MAX_KEY_LENGTH + 1)] {
            assert!(clean_key(key).is_none(), "{key:?}");
        }
    }

    #[test]
    fn describes_the_key_without_revealing_it() {
        let mut state = VaultState { is_loaded: true, is_persistent: true, stored: None };
        assert_eq!(state.status().state, "missing");
        state.stored = Some(StoredKey { key: "secret".into(), is_valid: true });
        let status = serde_json::to_string(&state.status()).unwrap();
        assert_eq!(status, r#"{"state":"valid","isPersistent":true}"#);
        state.stored.as_mut().unwrap().is_valid = false;
        assert_eq!(state.status().state, "invalid");
    }

    #[test]
    fn remembers_the_result_of_the_check_across_restarts() {
        let secret = serde_json::to_string(&StoredKey { key: "secret".into(), is_valid: false }).unwrap();
        let stored: StoredKey = serde_json::from_str(&secret).unwrap();
        assert!(!stored.is_valid);
        assert_eq!(stored.key, "secret");
    }
}
