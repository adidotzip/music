use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};
use tokio::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YtdlpStatus {
    pub available: bool,
    pub version: Option<String>,
    pub ffmpeg_available: bool,
    pub ffmpeg_version: Option<String>,
}

/// Prepares a child process without input or a console window that ends with its owner.
pub fn command(program: &Path) -> Command {
    let mut command = Command::new(program);
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);
    command
}

/// First yt-dlp release that knows `--js-runtimes`.
const JS_RUNTIMES_VERSION: [u32; 3] = [2025, 11, 12];

fn supports_js_runtimes(version: &str) -> bool {
    let parts: Vec<u32> = version.split('.').map_while(|part| part.parse().ok()).collect();
    parts.as_slice() >= JS_RUNTIMES_VERSION.as_slice()
}

struct KnownVersion {
    path: PathBuf,
    modified: SystemTime,
    version: String,
}

static KNOWN_VERSION: Mutex<Option<KnownVersion>> = Mutex::new(None);

/// Starting yt-dlp only to ask for its version takes seconds of processor time, which a
/// playlist would repeat for every song. An update of the file is noticed.
async fn ytdlp_version(bin: &Path) -> Option<String> {
    let modified = tokio::fs::metadata(bin).await.and_then(|metadata| metadata.modified()).ok();
    if let Ok(known) = KNOWN_VERSION.lock() {
        if let Some(known) = known.as_ref().filter(|known| known.path == bin && Some(known.modified) == modified) {
            return Some(known.version.clone());
        }
    }

    let version = probe_version(bin, "--version").await?;
    if let (Some(modified), Ok(mut known)) = (modified, KNOWN_VERSION.lock()) {
        *known = Some(KnownVersion { path: bin.to_path_buf(), modified, version: version.clone() });
    }
    Some(version)
}

/// yt-dlp needs a JavaScript runtime to read YouTube's audio formats, but by itself only
/// looks for Deno, and only on a `PATH` that desktop apps often do not receive.
pub async fn js_runtime_args(ytdlp: &Path) -> Vec<String> {
    if !ytdlp_version(ytdlp).await.is_some_and(|version| supports_js_runtimes(&version)) {
        return Vec::new();
    }
    ["deno", "node", "bun"]
        .into_iter()
        .filter_map(|runtime| Some((runtime, find_binary(runtime)?)))
        .flat_map(|(runtime, path)| ["--js-runtimes".to_string(), format!("{runtime}:{}", path.display())])
        .collect()
}

/// The `bin` folder of every Python version, newest first.
fn python_script_dirs(versions_dir: &Path) -> Vec<PathBuf> {
    let version = |path: &PathBuf| -> Vec<u32> {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        name.split('.').map_while(|part| part.parse().ok()).collect()
    };
    let mut versions: Vec<PathBuf> = std::fs::read_dir(versions_dir)
        .into_iter()
        .flatten()
        .filter_map(|entry| Some(entry.ok()?.path()))
        .collect();
    versions.sort_by_key(|path| std::cmp::Reverse(version(path)));
    versions.into_iter().map(|path| path.join("bin")).collect()
}

pub fn find_binary(name: &str) -> Option<PathBuf> {
    let exe_name = if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    };

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(&exe_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    let mut extra_dirs: Vec<PathBuf> = Vec::new();
    if cfg!(target_os = "macos") {
        extra_dirs.push(PathBuf::from("/opt/homebrew/bin"));
        extra_dirs.push(PathBuf::from("/usr/local/bin"));
        extra_dirs.push(PathBuf::from("/opt/local/bin"));
        extra_dirs.extend(python_script_dirs(Path::new("/Library/Frameworks/Python.framework/Versions")));
    } else if cfg!(target_os = "linux") {
        extra_dirs.push(PathBuf::from("/usr/local/bin"));
        extra_dirs.push(PathBuf::from("/usr/bin"));
    }
    if let Ok(home) = std::env::var("HOME") {
        let home_path = PathBuf::from(home);
        extra_dirs.push(home_path.join(".local/bin"));
        extra_dirs.push(home_path.join("bin"));
        extra_dirs.push(home_path.join(".deno/bin"));
        extra_dirs.push(home_path.join(".bun/bin"));
        extra_dirs.push(home_path.join(".volta/bin"));
        // `pip install --user` with the Python of macOS or python.org.
        extra_dirs.extend(python_script_dirs(&home_path.join("Library/Python")));
    }
    #[cfg(windows)]
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let base = PathBuf::from(local_app_data);
        extra_dirs.push(base.join("Microsoft/WinGet/Links"));
        extra_dirs.push(base.join("Programs/yt-dlp"));
    }

    for dir in extra_dirs {
        let candidate = dir.join(&exe_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

/// The first start of a yt-dlp binary unpacks it and lets the system scan it, which takes
/// far longer than the later ones.
const PROBE_TIMEOUT: Duration = Duration::from_secs(30);

async fn probe_version(bin: &Path, arg: &str) -> Option<String> {
    let mut cmd = command(bin);
    cmd.arg(arg);
    let output = tokio::time::timeout(PROBE_TIMEOUT, cmd.output())
        .await
        .ok()?
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let line = String::from_utf8_lossy(&output.stdout)
        .lines()
        .next()?
        .trim()
        .to_string();
    if line.is_empty() {
        None
    } else {
        Some(line)
    }
}

pub async fn status() -> YtdlpStatus {
    let ytdlp_bin = find_binary("yt-dlp");
    let ffmpeg_bin = find_binary("ffmpeg");

    let (version, ffmpeg_version) = tokio::join!(
        async { ytdlp_version(ytdlp_bin.as_deref()?).await },
        async { probe_version(ffmpeg_bin.as_deref()?, "-version").await },
    );

    YtdlpStatus {
        available: ytdlp_bin.is_some() && version.is_some(),
        version,
        ffmpeg_available: ffmpeg_bin.is_some() && ffmpeg_version.is_some(),
        ffmpeg_version,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_support_for_js_runtimes() {
        assert!(supports_js_runtimes("2025.11.12"));
        assert!(supports_js_runtimes("2026.12.06"));
        assert!(supports_js_runtimes("2026.12.06.232512"));
        assert!(!supports_js_runtimes("2025.10.22"));
        assert!(!supports_js_runtimes("unknown"));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn asks_for_the_version_only_once_per_file() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("adi-music-version-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let bin = dir.join("yt-dlp");
        let install = |version: &str| {
            std::fs::write(&bin, format!("#!/bin/sh\necho run >> '{}/runs'\necho {version}\n", dir.display())).unwrap();
            std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        };
        install("2026.01.01");
        for _ in 0..3 {
            assert_eq!(ytdlp_version(&bin).await.as_deref(), Some("2026.01.01"));
        }
        assert_eq!(std::fs::read_to_string(dir.join("runs")).unwrap().lines().count(), 1);

        install("2026.02.02");
        let updated = SystemTime::now() + Duration::from_secs(5);
        std::fs::File::options().write(true).open(&bin).unwrap().set_modified(updated).unwrap();
        assert_eq!(ytdlp_version(&bin).await.as_deref(), Some("2026.02.02"));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
