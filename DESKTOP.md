# Adi Music desktop

The web app remains a local music library. Online discovery is available in the installed apps, this one and the one for [Android](ANDROID.md).
Discover searches songs, artists, albums, and YouTube Music playlists. Artists, albums and playlists have their own pages. Public playlists of any size can be added to Playlists without downloading audio.
On macOS, closing the main window with Cmd+W minimizes it instead of stopping playback; use Cmd+Q to quit the app.

## Development

Install the repository dependencies and Rust toolchain, then run:

```sh
pnpm tauri:dev
```

On Linux, install the [libraries below](#linux) first. Build an installer for macOS, Windows or Linux with:

```sh
pnpm tauri:build
```

Desktop app icons are committed. After changing the artwork in `ios icons/music.icon`, regenerate them with `pnpm icons:generate`.

The desktop app uses Tauri 2 and a native Rust InnerTube client. It reads the current YouTube Music web client configuration at runtime instead of relying on a hard-coded API key or client version.

The macOS DMG uses `static/icons/dmg.png` as its Finder window background and includes an Applications shortcut for drag-and-drop installation.

## Linux

The build produces a `.deb` package and an AppImage in `src-tauri/target/release/bundle`. `src-tauri/tauri.linux.conf.json` holds what differs from the other systems, Tauri merges it on Linux only.

| Architecture | Status |
|---|---|
| x86_64 | Built and started by GitHub Actions on Ubuntu 24.04 |
| Others, such as arm64 | Neither built nor tested |

Both need glibc 2.39 or newer, as in Ubuntu 24.04, Debian 13 and Fedora 40. The `.deb` uses the WebKitGTK 4.1 and GStreamer of the system, the AppImage brings its own and is much larger for that reason.

On Ubuntu and Debian, install these libraries to build it:

```sh
sudo apt-get install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libdbus-1-dev gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav file patchelf xdg-utils desktop-file-utils
```

`node scripts/check-linux-packages.mjs` then starts both packages on a virtual display, which also needs `xvfb` and `dbus-x11`. GitHub Actions runs it before it uploads them.

- WebKitGTK cannot select folders by itself, `folder_import.rs` does that for it.
- Media keys and the media controls of the desktop use MPRIS.
- Like on macOS, imported songs are copied into the storage of the app, because WebKit has no lasting access to folders.

## Discord Rich Presence

The desktop app can show Spotify-style listening activity in Discord, including the track title, artist, album, and playback progress. It updates while playing, shows a paused state when playback is paused, and clears when there is no active track. The web app never connects to Discord.

Discord requires an application Client ID. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications), copy its Application ID, then add it to the repository's GitHub Actions secrets as `DISCORD_CLIENT_ID`. Local builds can set the same environment variable before running `pnpm tauri:build`. The presence uses available HTTPS track artwork when possible and falls back to the app icon. Without this variable the app uses the built-in Application ID of Adi Music.

Users can disable Rich Presence in Adi Music Settings. Discord desktop must be running for activity to appear.

## Releases

The release version lives in the root `release-metadata.json` file. Increase its patch version by one for a normal release, for example `0.1.0` to `0.1.1`, and push that change to `main`.

GitHub Actions detects the version increase, builds the macOS, Windows and Linux installers, creates the matching `vX.Y.Z` GitHub Release, and attaches the installers. Changes to app code alone do not publish a release. Versions must use `MAJOR.MINOR.PATCH` and cannot move backwards.

Checks and Rust tests must pass before anything is published. The macOS build is universal, so it runs on Apple silicon and Intel Macs. Set `MACOS_UNIVERSAL=1` to build the same bundle locally, which needs both Apple Rust targets.

The app looks for a newer release when it starts and asks before installing it. `scripts/create-updater-manifest.mjs` writes the `latest.json` file it reads. On Linux the AppImage replaces itself, and the `.deb` package asks for the administrator password.

## Backend

`src-tauri/src` contains:

- `desktop.rs`: the app on macOS, Windows and Linux. `android.rs` is its counterpart, see [ANDROID.md](ANDROID.md)
- `discovery.rs`: commands behind the Discover page
- `online_audio.rs`: streaming and downloads
- `innertube/`: YouTube Music client (`client` for requests, `page` for what all pages have in common, `parse` for search results, `player` for audio, `playlist`, `artist` for artists and albums)
- `music_folder.rs`: copies of downloads in `Music/Adi Music`
- `folder_import.rs`: folder selection on Linux
- `lyrics_service.rs`: requests to lyrics services
- `spicy_lyrics_page.rs`: the window that runs the Spicy Lyrics SDK
- `spicy_lyrics_key.rs`, `secret_store.rs`: the API key for Spicy Lyrics, in the credential store of the system
- `itunes.rs`: fills gaps in song metadata
- `ytdlp/`: optional use of an installed yt-dlp
- `audio_response.rs`, `framing.rs`: format in which audio is handed to the web view, decoded by `src/lib/discovery/audio-download.ts`
- `youtube_embed.rs`, `native_media.rs`, `discord.rs`, `updater.rs`: playback page, system media controls, Rich Presence, updates

## Lyrics

`src/lib/discovery/lyrics` looks lyrics up, for all platforms. The installed apps send the requests from Rust, the website with `fetch`.

1. `cache.ts` answers first. Lyrics by word count as fresh for 14 days, by line for 3, and text for one. Outdated ones are shown and renewed for the next time. Offline, all of them are shown.
2. `find-lyrics.ts` asks Spicy Lyrics, Unison and Adi Lyrics at the same time. The others follow after 1.5 seconds, or earlier if these have no lyrics by word. What is still loading is cancelled once perfect lyrics are found.
3. `match.ts` compares title, version, artists, length and ISRC. Below a confidence of 0.7, lyrics are refused.
4. `health.ts` leaves a service alone for five minutes after three failures, for as long as it asks for, or for an hour when it refuses access.

| Service | Lyrics | Access |
|---|---|---|
| Spicy Lyrics | By word, with credits | SDK, in the apps also with the key of the listener |
| Unison | By word, with credits | Open. Free for people and open-source projects, [not for companies](https://github.com/better-lyrics/unison/blob/master/LICENSE-DATA.md) |
| Adi Lyrics | Also searches NetEase Cloud Music, QQ Music, Musixmatch and others | Open |
| LRC.red | By word | Open |
| Better Lyrics | By word | Only songs it has stored, others need a key that is not given out. Apps only |
| LRCLIB | By word or line | Open |
| lrcmux | Deezer, KuGou and YouTube Music | Open |
| YouTube Music | Transcript of the video | Apps only |

NetEase Cloud Music, QQ Music, Musixmatch, Deezer, KuGou and Genius have no lyrics interface for other apps, so they are only used through the services above. To add a service, write an adapter in `providers/` and add it to `index.ts`, `HOSTS` in `lyrics_service.rs` and `LYRICS_HOSTS` in `vite.config.ts`.

### Spicy Lyrics

It answers with lyrics from its community, or else with those of Apple Music. `source` in each answer says which, and with it the credits change.

`spicy-lyrics-sdk.ts` uses the [client SDK](https://developers.spicylyrics.org/docs/sdk):

- Its client key (`sl_pk_…`) is public. Spicy Lyrics only accepts it from approved apps and the sites in the list of the app, so lyrics from it are missing on other addresses, such as those of a development server.
- The SDK loads from `cdn.spicylyrics.org` and checks the visitor with Cloudflare Turnstile. When that needs a click, its box appears over the lyrics.
- The terms require a privacy notice, which is in the settings.

In the installed apps, the SDK cannot run in the page of the app: its frame only accepts the website as the page around it, and remote scripts must not reach the native commands. `scripts/build-app.mjs` therefore leaves its hosts out of the content security policy. Instead:

- `spicy_lyrics_page.rs` opens `https://music.adi.rest/spicy-lyrics.html` in a hidden window when lyrics are first looked up. On Android, `LyricsPage.kt` has a web view for it.
- That page has no permission for native commands. The app evaluates `window.spicyLyrics.request(…)` in it until the answer is there, the page cannot call the app.
- The window only appears when the check needs a click. Once it was closed, it does not appear again until the next start.
- The page comes from `static/spicy-lyrics.html` and `static/spicy-lyrics.js` of the deployed website. A new client key therefore needs no update of the apps, but changes have to work with every released version.

Listeners with a key of their own (`sl_sk_…`) can enter it in the settings of the installed apps. Spicy Lyrics is then asked directly, without the SDK and its check:

- Spicy Lyrics gives keys to invited developers. When it refuses the key, the SDK is used again.
- The key is checked with one request when it is saved. The result is stored with it, so nothing checks it again until the service refuses it. It is not sent anymore then.
- It is kept in the Keychain on macOS, the Credential Manager on Windows, the Secret Service on Linux and encrypted with the Keystore on Android. Where there is none, it is forgotten when the app is closed, and the settings say so.

Everywhere:

- The terms require the credits next to the lyrics, allow to store them for 30 days at most (`maxStorageDays`), and forbid to export them.

`cargo test --lib secret_store -- --ignored` tries the credential store of the computer.

## Playlists

- YouTube Music returns a playlist in pages of about 100 tracks. The import follows the continuation of every page and then saves the playlist in one transaction.
- When a later page cannot be loaded, the tracks read so far are kept and the playlist is marked as incomplete. Importing it again adds the rest.
- An imported track is only a reference. It is streamed, and it appears in the Library once its audio was downloaded. Downloading a playlist fetches the missing tracks only.

## Recommendations

"For you" in Discover is built on the device by `src/lib/discovery/recommendations`:

1. `signals.ts` counts per song how often it was played, finished, skipped, shown and dismissed.
2. `taste-profile.ts` turns this, the favorites and the playlists into an affinity per artist and genre. Older listening counts less.
3. `home.ts` asks YouTube Music for these artists and for songs similar to the liked ones.
4. `ranking.ts` orders the candidates, leaves out dismissed and repeatedly skipped songs, and limits how many come from one artist.

The history never leaves the device. YouTube Music sees which artists and songs are looked up, the same as when their pages are opened. Clearing the play history also erases the signals and the cached responses.

## Online playback and downloads

- Songs stream through YouTube's embedded player.
- That player runs in a frame of another origin, whose audio the app cannot reach. On Windows and Linux `youtube-equalizer.js` therefore applies the equalizer from within the frame. The WebKit of macOS does not support this for the media YouTube uses, so there the app fetches the audio of the song (`stream_track_bytes`) once the equalizer is on, and continues with it in its own audio graph. Nothing is saved. If YouTube refuses the audio, the song keeps streaming without the equalizer and the app says so.
- Downloads use yt-dlp when it is installed, and otherwise an audio URL that InnerTube exposes directly. An installed ffmpeg adds tags and artwork to both. yt-dlp also needs a JavaScript runtime: Deno, Node.js 20 or newer, or Bun. Cipher-only and SABR streams are not bypassed; such a track shows an error.
- YouTube regularly stops serving audio to individual clients, which shows as HTTP 403. yt-dlp follows these changes faster than the app, so keep it up to date. The clients used without it are listed in `STREAM_CLIENTS` in `innertube/mod.rs`.
- YouTube sometimes asks a connection to prove that it is not a bot. Downloads then fail until YouTube lifts the block; the app does not circumvent it. Search, song details and lyrics keep working.
- Downloaded songs are stored in the library and copied to `Music/Adi Music`.

InnerTube is an undocumented interface and can change without notice. Availability depends on region, video restrictions and YouTube's current client requirements.

Only download content you have permission to save, and follow YouTube's terms and applicable copyright law.
