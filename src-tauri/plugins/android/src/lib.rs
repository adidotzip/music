//! Rust side of the Kotlin code in `android/`.
#![cfg(target_os = "android")]

use std::fs::File;
use std::os::fd::{FromRawFd, OwnedFd};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{Manager, Runtime};

pub struct AdiAndroid<R: Runtime>(PluginHandle<R>);

#[derive(Serialize)]
struct FileArgs<'a> {
    uri: &'a str,
}

#[derive(Deserialize)]
struct OpenedFile {
    fd: i32,
}

#[derive(Serialize)]
struct SecretArgs<'a> {
    name: &'a str,
    /// Missing to delete it.
    value: Option<&'a str>,
}

#[derive(Deserialize)]
struct Secret {
    value: Option<String>,
}

#[derive(Serialize)]
struct LyricsPageArgs<'a> {
    url: &'a str,
    script: &'a str,
}

#[derive(Deserialize)]
struct ScriptResult {
    result: String,
}

#[derive(Serialize)]
struct ShowLyricsPageArgs {
    visible: bool,
}

impl<R: Runtime> AdiAndroid<R> {
    /// Opens the page if needed and returns the result of the script as JSON. Like the others, it
    /// must not be called on the main thread.
    pub fn run_in_lyrics_page(&self, url: &str, script: &str) -> Result<String, String> {
        let ScriptResult { result } = self
            .0
            .run_mobile_plugin("runInLyricsPage", LyricsPageArgs { url, script })
            .map_err(|error| error.to_string())?;

        Ok(result)
    }

    pub fn show_lyrics_page(&self, visible: bool) -> Result<(), String> {
        self.0
            .run_mobile_plugin::<serde::de::IgnoredAny>("showLyricsPage", ShowLyricsPageArgs { visible })
            .map(|_| ())
            .map_err(|error| error.to_string())
    }

    pub fn close_lyrics_page(&self) -> Result<(), String> {
        self.0
            .run_mobile_plugin::<serde::de::IgnoredAny>("closeLyricsPage", ())
            .map(|_| ())
            .map_err(|error| error.to_string())
    }

    /// Reads what was encrypted with a key of the Android Keystore. Like writing, it must not be
    /// called on the main thread.
    pub fn read_secret(&self, name: &str) -> Result<Option<String>, String> {
        let args = SecretArgs { name, value: None };
        let Secret { value } =
            self.0.run_mobile_plugin("readSecret", args).map_err(|error| error.to_string())?;

        Ok(value)
    }

    /// Without a value, the secret is deleted.
    pub fn write_secret(&self, name: &str, value: Option<&str>) -> Result<(), String> {
        self.0
            .run_mobile_plugin::<serde::de::IgnoredAny>("writeSecret", SecretArgs { name, value })
            .map(|_| ())
            .map_err(|error| error.to_string())
    }

    /// Opens a file the listener gave the app access to. Must not be called on the main thread,
    /// which answers the request.
    pub fn open_file(&self, uri: &str) -> Result<File, String> {
        let OpenedFile { fd } = self
            .0
            .run_mobile_plugin("openFile", FileArgs { uri })
            .map_err(|error| error.to_string())?;

        // SAFETY: Kotlin detached the descriptor, so nothing else owns or closes it.
        Ok(File::from(unsafe { OwnedFd::from_raw_fd(fd) }))
    }

    /// Title, album, artists and duration of a file as Android understands it.
    pub fn read_basic_tags<T: DeserializeOwned>(&self, uri: &str) -> Result<T, String> {
        self.0.run_mobile_plugin("readBasicTags", FileArgs { uri }).map_err(|error| error.to_string())
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("adi-android")
        .setup(|app, api| {
            let handle = api.register_android_plugin("me.adidotzip.music.android", "AdiAndroidPlugin")?;
            app.manage(AdiAndroid(handle));
            Ok(())
        })
        .build()
}
