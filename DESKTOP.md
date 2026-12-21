# Adi Music desktop

The web app remains a local music library. Online discovery is available only in the Tauri desktop app.

## Development

Install the repository dependencies and Rust toolchain, then run:

```sh
pnpm tauri:dev
```

Build a macOS or Windows installer with:

```sh
pnpm tauri:build
```

The desktop app uses Tauri 2 and a native Rust InnerTube client. It reads the current YouTube Music web client configuration at runtime instead of relying on a hard-coded API key or client version.

## InnerTube support

- Search uses YouTube Music's `/youtubei/v1/search` endpoint and parses song result renderers.
- Track details and playback availability use `/player`.
- Browse, next, queue and synchronized transcript requests are exposed through native commands.
- Downloads use a native save dialog and only accept directly exposed audio URLs. Cipher-only and SABR streams are not bypassed. A track that cannot be downloaded directly will show an explanatory error.

InnerTube is an undocumented interface and can change without notice. Playback resolves audio with InnerTube's `/player` endpoint and feeds a directly accessible audio URL into Adi Music's existing audio engine. Cipher-only and SABR streams are reported as unsupported instead of being worked around. Availability depends on region, account, video restrictions and YouTube's current client requirements.

Only download content you have permission to save, and follow YouTube's terms and applicable copyright law.
