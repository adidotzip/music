# Agent instructions

## Project Overview

**Adi Music** is a privacy-first local music PWA that runs in the browser, plus a Tauri desktop app that adds online discovery and a Tauri Android app with native playback. Music files never leave the device. These features do send data elsewhere, keep the list and the wording in the app truthful:

- Lyrics (the services in `src/lib/discovery/lyrics/providers`): title, artist, album, duration, ISRC and YouTube id of the song whose lyrics are opened
- The Spicy Lyrics SDK (`src/lib/discovery/lyrics/spicy-lyrics-sdk.ts`, in the installed apps `static/spicy-lyrics.js`) loads a frame that receives the IP address and technical details of the browser, and passes them to Cloudflare Turnstile. Its terms require the notice in the settings
- Pictures of the people who made community lyrics: loaded from the service that hosts them, currently Discord
- Lyrics translation and romanization (Google Translate): the lyrics text, only when the listener asks for it
- Animated artwork (`artwork.m8tec.top`): artist, album and title, **off by default**
- Desktop and Android: YouTube Music (searches, names of artists in the library, ids of liked and played songs for similar ones), iTunes (search and metadata)
- Desktop and Android: streaming from YouTube. Desktop only: downloads, Discord Rich Presence

- **Client-only SPA** — `adapter-static` with `ssr = false` and `prerender = false` (`src/routes/+layout.ts`); nothing renders on a server
- Local playback via File System Access API (Files API fallback), metadata in IndexedDB, scanning in a Web Worker
- `.generated/` is build output (i18n runtime, auto-import types) — never hand-edit it
- Custom i18n Vite plugin (`lib/vite-i18n/`); messages live in `messages/*.json`
- See `package.json` for dependencies and their versions

## File Organization

```
src/
├── routes/              # (app) main app, (marketing) landing page, (assets) dynamic assets
└── lib/                 # Listed from the lowest layer to the highest
    ├── helpers/         # Utilities that know nothing about the app
    ├── platform/        # Browser, service worker, desktop and Android (Tauri) APIs
    ├── notifications/   # Snackbar
    ├── attachments/     # Svelte element attachments (ripple, tooltip)
    ├── server/          # Code for the prerendered assets
    ├── db/              # IndexedDB setup, entities, change events, reactive queries
    ├── library/         # Library operations (scanning, playlists, artwork, queries)
    ├── audio/           # Playback engines (Web Audio, HTML audio, YouTube)
    ├── discovery/       # Online songs: search, catalog, metadata, lyrics, downloads, playlist import, recommendations
    ├── stores/          # MainStore (settings, theme) and PlayerStore (playback)
    └── components/      # UI, including dialogs and menus
src-tauri/src/           # Backend of the installed apps, see DESKTOP.md
src-tauri/plugins/android/ # Kotlin code of the Android app, see ANDROID.md
src-tauri/gen/android/   # Gradle project of the Android app
```

### Layers

A module may import its own folder and lower layers only. `scripts/check-architecture.ts` holds the exact layers and fails CI on a violation; type imports and auto-imported utilities count too. When a lower layer needs something from a higher one, move the shared part down or pass it in as an argument.

- Durations are **milliseconds** in `DiscoverySong` and **seconds** everywhere else (tracks, player, lyrics). Convert only in `#lib/discovery/song.ts` and where a song is saved.
- `invokeNative` is called from `platform/`, `discovery/innertube.ts` and the YouTube engine only.
- The Spicy Lyrics key never returns to the page. Only `src-tauri/src/spicy_lyrics_key.rs` reads it, and only `lyrics_service.rs` sends it.
- The Spicy Lyrics SDK is remote code, so it never runs where native commands are available. The installed apps open `static/spicy-lyrics.html` from the website in a web view of its own (`src-tauri/src/spicy_lyrics_page.rs`), which must not get any permission. Released apps load that page, so keep it compatible with them.
- Lyrics whose times were estimated carry `timing: 'estimated'` and never count as synchronized.
- What the scanner imports runs in a web worker, where neither i18n messages nor native commands are available.

### Platforms

Ask `#lib/platform/desktop.ts` for what a feature needs: `isDesktopApp()` for downloads, `hasOnlineCatalog()` for looking things up online and streaming (desktop and Android), `isAndroidApp()` for native playback and files. **The website and PWA stay local-only.**

Tests live in `__tests__/` next to the code. They use Vitest with fake-indexeddb; `clearDatabaseStores` is in `#lib/db/test-helpers.ts`.

## Design System & Styling

Use design tokens from `src/app.css` and `src/theme-colors.css` — **never arbitrary values**.

> **Critical**: Color token names use **camelCase**: `var(--color-onSurface)`, NOT `--color-on-surface`.

- Spacing via the Tailwind scale: `--spacing(4)`; typography via utility classes (`text-body-md`, `text-title-lg`, … — full scale in `src/app.css`), not `font-size`
- Prefer theme breakpoints in media queries: `@media (width >= --theme(--breakpoint-sm))`; in component `<style>` blocks add the appropriate `@reference` when using theme tokens
- All clickable elements need the `.interactable` class; use `{@attach ripple()}` for touch feedback and `{@attach tooltip('…')}` for tooltips (`#lib/attachments/`)

## Auto-Imported Utilities

Globally available without imports (configured in `vite.config.ts`). **Never import them manually.**

- `m.*()` — i18n messages (from the `i18n:messages` virtual module)
- `usePlayer()`, `useMainStore()`, `useDialogsStore()`, `useMenu()` — context stores, call inside the component tree
- `snackbar(...)` / `snackbar.unexpectedError(error)` / `snackbar.dismiss(id)` — toasts
- `invariant(condition, 'message')` — runtime assertions (tiny-invariant)
- `untrack(() => value)` — Svelte untrack

Note: `Snippet<T>` and `ClassValue` are Svelte/TypeScript built-in types, not auto-imports.

## Components

Browse `src/lib/components/` — names are self-describing. Non-obvious conventions:

- Render long lists with `VirtualContainer.svelte` or the entity `*ListContainer.svelte` wrappers — never a plain `{#each}` over the whole library.
- `TracksListContainer` takes a `source` prop (`TrackListSource`), resolved on demand so nothing materializes the list. Use `createTrackRowsSource` with `trackIdRows` / `playlistEntryRows` (`components/tracks/track-rows.svelte.ts`) for flat lists; only a sectioned list hand-builds a source — see `routes/(app)/player/queue-rows.svelte.ts`. The contracts (row identity, `size`/`keyAt` hot-path constraints, `hasEntry`) are documented on the types in `TracksListContainer.svelte` — read them before writing a source.
- Mark the current song with `PlayingOverlay.svelte` on its cover or `PlayPauseIcon.svelte` in place of its number. Tapping it calls `togglePlay`.
- Use `ListDetailsLayout.svelte` for master-detail views (library + player).

### Motion

- Animations started by scripts go through `animate`, `appear` and `linger` in `#lib/helpers/animations.ts`, which follow the reduced motion setting. Do not use `element.animate` or `svelte/transition` directly.
- Use the easings of the theme (`--ease-spatial*` for what moves, `--ease-effects` for color and opacity), and animate `transform`, `translate`, `scale` and `opacity` only.
- Menus show what is used often and put the rest into a `MenuMoreItem`. Rarely changed settings belong to `AdvancedSection.svelte`.

## State Management

Context-based stores built on runes: `MainStore` (settings, theme) and `PlayerStore` (playback) in `src/lib/stores/`, `DialogsStore` in `src/lib/components/global-dialogs/`. Read the store classes for their APIs.

The player/queue split worth knowing before touching playback:

- Everything that can **start audio** lives on `PlayerStore` (`play`, `playFrom`, `playQueueEntry`, …). `player.queue` is a `QueueView`: reads plus mutations that never start audio.
- The queue is **two-layer** (`src/lib/stores/player/`): a `manual` layer (explicit "play next" / "add to queue") always precedes a `source` layer (the album/playlist playback started from). Rows are addressed by session-scoped `entryId`, never by position — the same track can sit on several rows.

Stores self-persist via the `persist()` helper inside their constructors (localStorage, `snaeplayer-{store}.{key}`) — do not call it for new ad-hoc values.

## Database Layer

IndexedDB via `idb`, with change events (`#lib/db/events.ts`) driving reactive queries (`#lib/db/query/`). Entity interfaces and special constants (`FAVORITE_PLAYLIST_ID`, `UNKNOWN_ITEM` sentinel for unknown artist/album/year, `LEGACY_NO_NATIVE_DIRECTORY`) live in `#lib/db/entities.ts` — read them there.

- **Every DB write must dispatch `dispatchDatabaseChangedEvent`** (`#lib/db/events.ts`) — it is what updates reactive queries, other tabs, and the player queue. Writing to `idb` without it silently leaves the UI stale.
- **Every transaction that writes `tracks`, `albums` or `artists` must call `recordLibraryChanges`** (`#lib/library/get/library-index.ts`) before it ends. Lists are sorted and searched in that index, because WebKit needs seconds to walk a large store. Read the ids of a list with `getLibraryItemIds`, never with a cursor.
- **Every transaction that writes `tracks` or `playlistEntries` must call `dbUpdateTrackLinksWithTx`** (`#lib/library/links.ts`) at its end. It is the only place that creates and removes albums and artists. Songs that only exist online have links for as long as a playlist contains them. Find the album or artist of a track through `trackLinks` or the `key` index, never by comparing names, which are written differently by every source (`#lib/db/identity.ts`).
- Do not replace records whose blobs may be in use, such as `images`: WebKit deletes the files behind blobs that were already read. Add to a store of its own instead (`scaledImages`).
- Route data: queries are created in `+page.ts` / `+layout.ts` loaders and the component must call `initPageQueries(() => data)` before reading their `.value`.

## Development Workflow

### Commands

```bash
pnpm run dev          # Start dev server
pnpm run build        # Production build
pnpm run i18n-check   # Validate translations in messages/*.json
pnpm run type-check   # Type checking
pnpm run biome-check  # Linting (biome-fix to auto-fix)
pnpm run knip         # Find unused files/exports/deps
pnpm run architecture-check # Imports respect the layers
pnpm run test         # Run tests
```

### Comments

Prefer self-documenting code — good names and structure over explanatory comments. When a comment is warranted:

- Only for non-obvious behavior: invariants, constraints, or "why", never restating what the code does
- Describe what the code _is_, not what changed — never narrate or justify a diff
- Keep it concise; longer doc blocks are fine at boundaries (public contracts, module seams, subtle protocols)

### Code Quality Rules

#### Always Do ✅

- **Ignore IDE/editor Biome diagnostics** — they are frequently stale due to the Biome language server caching. Always verify by running `pnpm run biome-check` in the terminal instead.
- Use pnpm when running commands
- Use design system tokens, never arbitrary values
- Use Svelte 5 runes for reactive state
- Type everything explicitly - avoid `any` types
- Handle loading and error states
- Include accessibility attributes
- Use `invariant()` for runtime checks
- Clear test mocks in `afterEach`
- Run `pnpm run i18n-check` after adding/changing i18n keys
- Keep i18n placeholders exactly aligned with English keys (`{count}`, `{name}`, etc.)

#### Never Do ❌

- Use arbitrary Tailwind classes for colors/spacing
- Import auto-imported utilities (m, usePlayer, useMainStore, etc.)
- Skip TypeScript strict mode checks
- Ignore accessibility requirements
- Add server-side dependencies except in `+server.ts` files
- Use `any` types except for complex generics
- Skip error handling
- Hardcode strings (use i18n messages)
- Remove console.info, console.warn, console.error. console.log is handled by biome lint rule.

### File Naming Conventions

- **Components**: `PascalCase.svelte`
- **Types**: `kebab-case.ts`
- **Stores**: `kebab-case.svelte.ts`

## Marketing Copy

For landing-page edits under `src/routes/(marketing)/`, follow the colocated guidance in `src/routes/(marketing)/AGENTS.md` and `src/routes/(marketing)/TONE_OF_VOICE.md`.
