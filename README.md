<p align="center">
<img width="851" height="315" alt="adi (1)" src="https://github.com/user-attachments/assets/cf0cee6b-623d-4b5a-aaed-4e95569c22da" />
  </p>

<p align="center">
  <strong>Your music. Your library. Your rules.</strong>
  <br />
  A privacy-first music player built for the way you listen.
  <br /><br />
  <a href="https://github.com/adidotzip/music">GitHub</a> ·
  <a href="https://music.adi.rest">Web App (BETA DOMAIN IS TO CHANGE)</a> ·
  <a href="https://github.com/adidotzip/music/releases">Downloads</a>
</p>

---

## 🎧 About

**Adi Music** is a modern, privacy-first music player designed to bring your music library, online discovery, and listening experience together.

Built with a focus on performance, simplicity, and ownership, Adi Music lets you enjoy your own music without handing over control of your library to a streaming service.

Listen to your local collection, discover new music, explore artists and albums, import playlists, and enjoy synchronized lyrics, all through one cohesive experience.

Whether you're using a browser, desktop computer, or Android device, your music belongs to you.

## ✨ Features

### 🎵 Your music library
- Import and organize your local music collection.
- Automatically scan music files and extract metadata.
- Browse tracks, albums, artists, and playlists.
- Manage your favourites and listening history.
- Store your library metadata locally using IndexedDB.
- Keep your music available without an internet connection.

### 🌍 Music discovery

Available in the installed desktop and Android apps.

- Discover songs, artists, albums, and playlists.
- Explore dedicated artist, album, and playlist pages.
- Stream music directly through YouTube Music.
- Import public YouTube Music playlists.
- Get personalized recommendations based on your listening activity.
- Add discovered music to playlists.
- Download music for offline listening where supported.

### 🎤 Lyrics
- Synchronized lyrics with word-by-word highlighting where available.
- Community-contributed lyrics and attribution.
- Multiple lyrics providers with automatic fallback.
- Lyrics caching for faster loading and offline access.
- Support for Spicy Lyrics, Unison, Adi Lyrics, LRCLIB, LRC.red, and more.
- Optional lyrics translation and romanization.

### 🎨 Personalization
- Dynamic theming and customizable appearance.
- Material 3-inspired interface.
- Custom CSS support for extensive UI customization.
- Custom fonts, colors, shapes, spacing, and component styling.
- Responsive layouts for different screen sizes.
- Motion settings that respect reduced-motion preferences.

### 🔊 Playback
- Queue management and listening history.
- Playback speed controls.
- Audio equalizer.
- Background playback on Android.
- Native media controls and lock-screen integration.
- Discord Rich Presence on desktop.
- Album artwork and music metadata.

### 🔒 Privacy first
- Your local music files stay on your device.
- Your library and listening history are stored locally.
- No Google login required.
- No account required for your local music library.
- No unnecessary cloud synchronization of your personal library.
- Custom CSS is stored locally and never uploaded.

Online features communicate with their respective providers when you use them. See [Privacy](#privacy) for details.

## 📱 Platforms

| Platform | Experience | Local music | Online discovery |
|---|---|---|---|
| Web / PWA | Browser-based player | Yes | No |
| macOS | Native desktop app | Yes | Yes |
| Windows | Native desktop app | Yes | Yes |
| Linux | Native desktop app | Yes | Yes |
| Android | Native playback experience | Yes | Yes |

**Note:** The web version is intentionally local-first. Online music discovery and downloading are features of the installed applications.

## 🚀 Getting Started

### Web

Visit:

**https://music.adi.rest**

You can also install Adi Music as a Progressive Web App (PWA) through your browser.

### Desktop

Download the latest version for your platform from:

**[GitHub Releases](https://github.com/adidotzip/music/releases)**

Available desktop builds include:

- macOS (Apple Silicon and Intel)
- Windows
- Linux (AppImage and Debian package)

### Android

Android builds and release information are available through the [GitHub Releases](https://github.com/adidotzip/music/releases) page.

Requires Android 8.0 (API 26) or newer and a compatible Android System WebView.

## 🛠️ Tech Stack

Adi Music is built using modern web technologies alongside native platform integrations.

| Technology | Purpose |
|---|---|
| Svelte 5 | Reactive user interface |
| SvelteKit | Application framework |
| TypeScript | Type safety |
| Tauri 2 | Desktop and Android application shell |
| Rust | Native backend and music services |
| Kotlin | Android-native playback and integrations |
| IndexedDB | Local music library and metadata |
| Web Audio API | Browser audio processing |
| Media3 / ExoPlayer | Native Android playback |
| Material 3 | Design system |
| pnpm | Package management |
| Vitest | Testing |

## 💻 Development

Want to contribute or run Adi Music locally?

### Requirements

- Node.js 24 or newer (within the supported project version range).
- pnpm 12.
- Rust toolchain.
- Platform-specific dependencies for Tauri development.

### Installation

Clone the repository:

```bash
git clone https://github.com/adidotzip/music.git
cd music
```

Install dependencies:

```bash
pnpm install
```

Start the development server:

```bash
pnpm dev
```

### Desktop development

Run the Tauri desktop application:

```bash
pnpm tauri:dev
```

Build the desktop application:

```bash
pnpm tauri:build
```

### Production web build

```bash
pnpm build
```

Preview the production build:

```bash
pnpm preview
```

### Quality checks

Run the project's checks before submitting changes:

```bash
pnpm type-check
pnpm biome-check
pnpm i18n-check
pnpm architecture-check
pnpm test
```

For additional platform-specific instructions, see:

- [Desktop development](DESKTOP.md)
- [Android development](ANDROID.md)
- [Project architecture](AGENTS.md)

## 🎨 Customization

Make Adi Music yours.

Adi Music supports custom CSS, allowing you to change almost every aspect of the interface.

You can customize:

- Application colors and themes.
- Fonts and typography.
- Component shapes and borders.
- Navigation and player appearance.
- Lyrics styling.
- Animations and spacing.

Open **Settings → Custom CSS** to get started.

Read the [Custom CSS documentation](CUSTOM_CSS.md) for available variables, selectors, and examples.

## 🔐 Privacy

Privacy is a fundamental part of Adi Music, not an optional feature.

Your local library, music files, favourites, and listening history are primarily managed and stored on your device.

Some features require external services:

| Feature | External service |
|---|---|
| Music discovery | YouTube Music |
| Online streaming | YouTube |
| Music metadata | YouTube Music and iTunes |
| Lyrics | Configured lyrics providers |
| Lyrics translation | Google Translate, when requested |
| Animated artwork | Optional artwork provider |
| Discord Rich Presence | Discord, on desktop |

Adi Music does not upload your local music collection to a central music library.

For implementation details, see [AGENTS.md](AGENTS.md) and [DESKTOP.md](DESKTOP.md).

## 🤝 Contributing

Contributions, bug reports, and ideas are welcome!

If you'd like to help improve Adi Music:

1. Fork the repository.
2. Create a new branch.
3. Make your changes.
4. Run the relevant checks and tests.
5. Open a pull request with a clear description.

Please keep changes consistent with the existing architecture, design system, and privacy principles.

Before contributing, read [AGENTS.md](AGENTS.md) for project conventions.

### Reporting bugs

When reporting an issue, please include:

- A clear description of the problem.
- Steps to reproduce it.
- Your operating system and device.
- Your Adi Music version.
- Screenshots or logs, when relevant.

## 📜 License

See the repository's [LICENSE](LICENSE) file for licensing information.

---

<p align="center">
  Made with ❤️ by <a href="https://github.com/adidotzip">adi</a>.
  <br />
  With NationDex


  <strong>Listen freely. Own your music.</strong>
</p>
