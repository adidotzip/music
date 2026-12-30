//! Lets the web view import a folder. WebKitGTK ignores the `webkitdirectory` attribute and
//! would only offer to open a single file, so the app answers its file requests itself.
//! Folders are all the app ever asks for, see `src/lib/platform/file-system.ts`.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;
use webkit2gtk::{glib, FileChooserRequest, FileChooserRequestExt, WebViewExt};

/// All files below a folder, without hidden ones. The web view picks those it can play.
fn files_below(folder: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    let mut pending = vec![folder.to_path_buf()];
    // Links can lead back to a folder that contains them.
    let mut visited = HashSet::new();
    while let Some(folder) = pending.pop() {
        let is_new = folder.canonicalize().is_ok_and(|path| visited.insert(path));
        let Some(entries) = is_new.then(|| std::fs::read_dir(&folder).ok()).flatten() else {
            continue;
        };
        for entry in entries.flatten() {
            if entry.file_name().as_encoded_bytes().starts_with(b".") {
                continue;
            }
            let path = entry.path();
            match std::fs::metadata(&path) {
                Ok(metadata) if metadata.is_dir() => pending.push(path),
                Ok(metadata) if metadata.is_file() => files.push(path),
                _ => {}
            }
        }
    }
    files.sort();
    files
}

fn answer(window: &WebviewWindow, request: FileChooserRequest) {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    window.dialog().file().set_parent(window).pick_folder(move |folder| {
        // Not on the main thread, large folders on slow disks would freeze the window.
        std::thread::spawn(move || {
            let folder = folder.and_then(|folder| folder.into_path().ok());
            let _ = sender.send(folder.map(|folder| files_below(&folder)).unwrap_or_default());
        });
    });
    glib::MainContext::default().spawn_local(async move {
        let files = receiver.await.unwrap_or_default();
        let files: Vec<&str> = files.iter().filter_map(|file| file.to_str()).collect();
        if files.is_empty() {
            request.cancel();
        } else {
            request.select_files(&files);
        }
    });
}

pub fn handle_requests(window: &WebviewWindow) -> tauri::Result<()> {
    let dialog_window = window.clone();
    window.with_webview(move |webview| {
        webview.inner().connect_run_file_chooser(move |_, request| {
            answer(&dialog_window, request.clone());
            true
        });
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_files_of_nested_folders_once() {
        let root = std::env::temp_dir().join(format!("adi-music-import-test-{}", std::process::id()));
        std::fs::create_dir_all(root.join("album")).unwrap();
        std::fs::create_dir_all(root.join(".hidden")).unwrap();
        for file in ["a.flac", "album/b.mp3", ".hidden/c.mp3", "album/.d.mp3"] {
            std::fs::write(root.join(file), "").unwrap();
        }
        std::os::unix::fs::symlink(&root, root.join("album/loop")).unwrap();

        assert_eq!(files_below(&root), [root.join("a.flac"), root.join("album/b.mp3")]);
        assert!(files_below(&root.join("missing")).is_empty());

        std::fs::remove_dir_all(&root).unwrap();
    }
}
