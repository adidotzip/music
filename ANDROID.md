# Adi Music for Android

The same SvelteKit interface and Rust backend as the [desktop app](DESKTOP.md), with playback, storage access and system integration written in Kotlin. It needs Android 8 (API 26) or newer with an up-to-date Android System WebView, version 130 or newer.

It plays the music on the device, and streams and downloads songs from Discover.

## Architecture

```
Page (SvelteKit)                              Kotlin (src-tauri/plugins/android)
  PlayerStore                                   AdiAndroidPlugin   commands, listed in build.rs
   ├─ QueueStore: the whole queue                ├─ PlayerBridge ── same process
   └─ NativePlaybackController  ── commands ──►  │                       │
                                ◄─ states ─────  │                 PlaybackService
  scan-actions/directories.ts   ── commands ──►  ├─ LibraryAccess   MediaSession + ExoPlayer
  native-interface.ts           ◄─ insets, back  └─ SystemInterface       └─ EqualizerProcessor

  Scanner (web worker) ── http://library.localhost ──► src/android.rs ── track_tags.rs (Rust)
```

| Part | Technology | Why |
|---|---|---|
| Playback | Media3 ExoPlayer in a `MediaSessionService` | The web view is frozen or closed in the background, and has neither a foreground service nor audio focus of its own |
| Notification, lock screen, Bluetooth | Media3 `MediaSession` | One session for all of them |
| Equalizer | `AudioProcessor` in Kotlin | See [below](#equalizer) |
| Files | Storage Access Framework | No storage permission, works with SD cards and other providers |
| Downloads | Kotlin, in a foreground service | The audio never passes through the web view, and Android does not freeze the app meanwhile |
| Spicy Lyrics SDK | A second web view, `LyricsPage.kt` | Remote code stays away from the commands of the app. Outside of the screen unless its check needs a tap, see [DESKTOP.md](DESKTOP.md#spicy-lyrics) |
| Spicy Lyrics key | Android Keystore | Encrypted in the storage of the app, only Rust can read it, see [DESKTOP.md](DESKTOP.md#spicy-lyrics) |
| Tags | Rust (`lofty`) | Reads the few kilobytes with tags instead of whole files |

### Playback

- `PlaybackService` owns the only player. `PlayerBridge` uses it directly, as both are in the same process. On Android, no audio engine of the page is ever created.
- The page owns the queue. It sends the current song first, so that it starts right away, and then up to 20 songs before and 200 after it. The service continues with these without the page.
- The service sends a state when something changes. The page calculates the position in between, nothing polls. In the background it does not even do that.
- Every command has a number and every state names the last one it includes. States from before a command are ignored, so buttons do not jump back.
- When the service moved on by itself, `PlayerStore` moves its queue to the same row, addressed by `entryId`.
- The queue is stored twice: by the page (`queue-persistence.svelte.ts`), and by the service (`PlaybackStore`) with the position, equalizer and speed. The latter lets a media button continue the music while the app is closed.
- A song that cannot be played is reported and skipped, up to three in a row.

### Streaming

- The desktop app streams through the embedded player of YouTube, which needs a visible page. The Android app plays the audio itself instead, so that it goes on in the background and with the equalizer.
- A streamed song is queued as `adi-stream://youtube/<id>`. `StreamDataSource` asks the Rust InnerTube client for its location only when it is played, because locations expire after a few hours. It calls Rust through JNI (`android_streams.rs`) and needs no page.
- It asks as the clients in `STREAM_CLIENTS` one after the other until the audio is served, and loads it in parts of 1 MB. The client that got the last song is asked first.
- `Streams.kt` keeps up to 256 MB of what was streamed in the cache of the app. Repeating a song, seeking back or downloading it then needs no network. Songs that were not loaded completely are dropped at the next start, because the rest could come from another client.
- YouTube regularly stops serving individual clients. Unlike on desktop there is no yt-dlp or embedded player to fall back to, so songs are skipped with a message until the clients are updated.

### Downloads

- `SongDownloads` reads a song like the player does and writes it straight into `files/songs` of the app. The page gets the address of the file and saves it as the file of the track, so the song plays, sorts and is searched like any other.
- A file only gets its final name when it is complete. What is not audio, such as an error page, is refused.
- Other apps do not see the files. Removing a song from the library deletes its file, and so does uninstalling the app.
- `DownloadService` keeps the app alive while something is downloaded. The page still chooses the next song of a playlist. Android may stop such work after some hours a day, the download can then be started again.
- Title, artist and cover are kept in the library, the files have no tags.

### Equalizer

`EqualizerFilter` uses the bands, preamp and formulas of the Web Audio equalizer, and a unit test compares its response with them. It processes the samples within the player, so it does not depend on `android.media.audiofx.Equalizer`, whose bands differ between devices and which is missing on some. It stays in place when the song or the audio device changes, and nothing is processed twice. While it is off, samples are only copied.

### Library

- The listener picks folders or single files in the system picker. The app keeps the permission for these (`takePersistableUriPermission`) and stores their address. Nothing is copied.
- When Android takes a permission away, rescanning asks to select the folder again. Tracks and playlists stay.
- Android limits an app to 512 permissions, 128 before Android 11. A folder needs one, single files need one each.
- A web worker cannot call commands, so the scanner loads tags from `http://library.localhost`, which only answers pages of the app.

### Permissions

| Permission | Reason |
|---|---|
| `INTERNET` | Discover, streaming, lyrics, covers |
| `ACCESS_NETWORK_STATE` | Otherwise the web view always believes to be online |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `WAKE_LOCK` | Playback in the background |
| `FOREGROUND_SERVICE_DATA_SYNC` | Downloads in the background |

None of them is asked for. Media notifications need no permission, and Bluetooth devices are controlled by the system. Backups are turned off, because they would send the library and the listening history to Google.

## Development

Install the Android SDK with platform 37, build tools and NDK 28, a JDK 17 or newer, and the Rust targets:

```sh
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
```

Set `ANDROID_HOME` and `NDK_HOME`, then run the app on a connected device or emulator:

```sh
pnpm tauri android dev
```

Build an APK, or a bundle for Google Play:

```sh
pnpm tauri android build --apk --target aarch64 --target armv7 --target x86_64
```

```sh
pnpm tauri android build --aab --target aarch64 --target armv7 --target x86_64
```

They end up in `src-tauri/gen/android/app/build/outputs`. Without `--target`, all four architectures are built. ### Tests

Run the Kotlin tests after the first build, which creates the files Gradle needs:

```sh
cd src-tauri/gen/android && ./gradlew :tauri-plugin-adi-android:testDebugUnitTest
```

They run the real player and media session on the computer. GitHub Actions also starts an emulator, where `scripts/check-android-app.mjs` uses the app like a listener would.

### Project files

`src-tauri/tauri.android.conf.json` holds what differs from the desktop app. `src-tauri/gen/android` was created by `tauri android init` and is adapted by hand: the manifest, `MainActivity`, theme, icons and signing. The icons come from `pnpm icons:generate`.

### Signing

Create `src-tauri/gen/android/keystore.properties`, which Git ignores:

```properties
storeFile=/path/to/upload.jks
keyAlias=upload
password=…
```

Without it, builds are signed with the debug key of the computer. They can be installed, but not published, and an app signed with another key cannot update them.

GitHub Actions (`.github/workflows/android.yml`) uses the secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS` and `ANDROID_KEYSTORE_PASSWORD` if they exist. It uploads the packages as artifacts and does not attach them to releases.
