//! Keeps secrets in the credential store of the system: the Keychain on macOS, the Credential
//! Manager on Windows, the Secret Service on Linux, and the Keystore on Android.
//!
//! The calls can wait for the listener to unlock the store, so they must not run on the main
//! thread or on one that serves other requests.

#[cfg(desktop)]
mod system {
    use keyring::{Entry, Error};

    const SERVICE: &str = "me.adidotzip.music";

    fn entry(name: &str) -> Result<Entry, String> {
        Entry::new(SERVICE, name).map_err(|error| error.to_string())
    }

    pub fn read(_app: &tauri::AppHandle, name: &str) -> Result<Option<String>, String> {
        match entry(name)?.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(Error::NoEntry) => Ok(None),
            // The details of this error can contain the secret.
            Err(Error::BadEncoding(_)) => Err("The stored secret is damaged.".into()),
            Err(error) => Err(error.to_string()),
        }
    }

    pub fn write(_app: &tauri::AppHandle, name: &str, secret: &str) -> Result<(), String> {
        entry(name)?.set_password(secret).map_err(|error| error.to_string())
    }

    pub fn delete(_app: &tauri::AppHandle, name: &str) -> Result<(), String> {
        match entry(name)?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

#[cfg(target_os = "android")]
mod system {
    use tauri::{AppHandle, Manager, Wry};
    use tauri_plugin_adi_android::AdiAndroid;

    pub fn read(app: &AppHandle, name: &str) -> Result<Option<String>, String> {
        app.state::<AdiAndroid<Wry>>().read_secret(name)
    }

    pub fn write(app: &AppHandle, name: &str, secret: &str) -> Result<(), String> {
        app.state::<AdiAndroid<Wry>>().write_secret(name, Some(secret))
    }

    pub fn delete(app: &AppHandle, name: &str) -> Result<(), String> {
        app.state::<AdiAndroid<Wry>>().write_secret(name, None)
    }
}

pub use system::{delete, read, write};

/// Needs a credential store, which build servers often lack:
/// `cargo test --lib secret_store -- --ignored`
#[cfg(all(test, desktop))]
mod tests {
    #[test]
    #[ignore = "writes to the credential store of this computer"]
    fn keeps_replaces_and_deletes_a_secret() {
        let entry = || keyring::Entry::new("me.adidotzip.music.test", "secret").unwrap();
        entry().set_password("first").unwrap();
        entry().set_password("second").unwrap();
        assert_eq!(entry().get_password().unwrap(), "second");
        entry().delete_credential().unwrap();
        assert!(matches!(entry().get_password(), Err(keyring::Error::NoEntry)));
    }
}
