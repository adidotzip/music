# Custom CSS

Adi Music can be restyled completely with your own CSS: colors, font, shapes, spacing, and every part of the interface. Open **Settings > Custom CSS**, type, and watch it change. Nothing leaves your device.

- [If something breaks](#if-something-breaks)
- [Variables](#variables): change the whole app at once
- [Parts](#parts): change one part of it
- [Pages and states](#pages-and-states): change a part only sometimes
- [Lyrics](#lyrics)
- [Examples](#examples)
- [When a rule does nothing](#when-a-rule-does-nothing)
- [Fonts and pictures](#fonts-and-pictures)

## If something breaks

CSS can hide anything, also the settings. To turn it off without losing what you wrote:

- Press <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>C</kbd>, on a Mac <kbd>⌘</kbd> + <kbd>⌥</kbd> + <kbd>C</kbd>
- On the website, add `?safe-css` to the address, for example `/settings?safe-css`

The Android app has neither a keyboard nor an address bar. Avoid hiding `settings-section` and `bottom-navigation` there, and try bigger changes on a computer first.

CSS from other people can hide or disguise parts of the app, so read it before you use it.

## Variables

Set them on `:root`.

### Colors

| Variable | Used for |
| --- | --- |
| `--color-primary`, `--color-onPrimary` | Main buttons, the selected tab, and what is on them |
| `--color-primaryContainer`, `--color-onPrimaryContainer` | Selected categories |
| `--color-secondaryContainer`, `--color-onSecondaryContainer` | Mini player, bottom navigation, quieter buttons |
| `--color-tertiary`, `--color-tertiaryContainer` | Accents |
| `--color-surface`, `--color-onSurface` | Page background, text |
| `--color-onSurfaceVariant` | Less important text |
| `--color-surfaceContainerLowest`, `…Low`, `--color-surfaceContainer`, `…High`, `…Highest` | Cards, menus and dialogs, from the darkest to the lightest |
| `--color-outline`, `--color-outlineVariant` | Lines |
| `--color-error`, `--color-errorContainer`, `--color-onErrorContainer` | Errors |
| `--color-scrim`, `--color-shadow` | Shade behind dialogs and on covers, shadows |

Each color has an `on…` partner for the text on top of it. Change both, so that it stays readable.

Colors you set here win over the color picked in the settings and over the one taken from the cover.

### Shape, size and font

| Variable | Used for | Default |
| --- | --- | --- |
| `--radius-xs` … `--radius-4xl` | Rounded corners | `0.375rem` … `2.125rem` |
| `--spacing` | The unit of every distance and most sizes, including text | `0.25rem` |
| `--font-sans` | The font everywhere, including lyrics | `'Allo'` |
| `--app-max-content-width` | Widest a page gets | 400 × `--spacing` |
| `--ease-standard` | Curve of most animations | `cubic-bezier(0.2, 0, 0, 1)` |

## Parts

Each part has a name that stays the same when the app changes. Use it as `[data-part='name']`.

| Part | What it is |
| --- | --- |
| `welcome` | Screen of the first start |
| `navigation` | Rail at the side on wide windows |
| `bottom-navigation` | Navigation at the bottom on phones |
| `page-header` | Bar with the back button |
| `mini-player` | Player at the bottom of every page |
| `player` | Full player, without the queue |
| `player-artwork` | Cover in the full player, with the title on wide windows |
| `timeline` | Position in the song |
| `lyrics` | Lyrics, see [below](#lyrics) |
| `chips` | Views and genres at the top of Discover |
| `speed-dial`, `speed-dial-tile` | Speed dial on Home, one of its songs |
| `shelf` | Row that scrolls sideways, with its title |
| `card` | Cover with a caption on a shelf or in a grid |
| `song` | Song in any list |
| `artwork` | Cover of something in the library |
| `artist-header` | Top of an artist page |
| `latest-release` | Newest release of an artist |
| `collection-header` | Top of an album or a playlist |
| `menu` | Menu |
| `dialog` | Dialog |
| `snackbar` | Short message at the bottom |
| `settings-section` | Card in the settings |
| `slider` | Any slider |
| `button` | Any button. `data-kind` is `filled`, `toned`, `toned-low`, `outlined`, `flat` or `blank` |

Classes and elements inside of these parts can be used too, your browser's developer tools show them. They may change with any update, the names above will not.

## Pages and states

These attributes are on the `html` element:

| Attribute | Value |
| --- | --- |
| `data-page` | `home`, `discovery`, `discovery-artist`, `discovery-album`, `discovery-playlist`, `discovery-mix`, `library`, `player`, `player-queue`, `player-history`, `settings`, `about` |
| `data-collection` | In the library: `tracks`, `albums`, `artists` or `playlists` |
| `data-details` | Present while an album, artist or playlist of the library is open |
| `data-playing` | Present while music plays |
| `data-platform` | `web`, `desktop` or `android` |

```css
html[data-page='home'] [data-part='mini-player'] {
  opacity: 0.9;
}
```

## Lyrics

Lyrics are drawn by a separate component. Its size and spacing are variables of `am-lyrics`:

```css
[data-part='lyrics'] am-lyrics {
  --lyplus-font-size-base: 40px !important;
  --am-lyrics-line-height: 1.5 !important;
  --highlight-color: gold !important;
}
```

Your CSS also applies inside of it, for example to `.lyrics-line`.

## Examples

Copy one, or combine them.

### Black background

```css
:root {
  --color-surface: #000;
  --color-surfaceContainerLow: #0a0a0a;
  --color-surfaceContainer: #101010;
  --color-surfaceContainerHigh: #181818;
  --color-surfaceContainerHighest: #222;
}
```

### Square corners

```css
* {
  border-radius: 0 !important;
}
```

### Another font

Any font that is installed on your device works.

```css
:root {
  --font-sans: 'Comic Sans MS', sans-serif;
}
```

### More compact

```css
:root {
  --spacing: 0.22rem;
}
```

### Glass mini player

```css
[data-part='mini-player'] {
  background: rgb(255 255 255 / 12%);
  backdrop-filter: blur(24px);
}
```

### Round covers in lists, spinning while music plays

```css
[data-part='song'] [data-part='artwork'] {
  border-radius: 50%;
}

@keyframes spin-cover {
  to {
    rotate: 360deg;
  }
}

html[data-playing] [data-part='mini-player'] [data-part='artwork'] {
  border-radius: 50%;
  animation: spin-cover 8s linear infinite;
}
```

### A gradient behind everything

```css
html {
  background: linear-gradient(160deg, #1b1035, #050510) fixed;
}
```

### Hide what you do not use

```css
[data-part='chips'],
[data-part='speed-dial'] {
  display: none;
}
```

### Move the navigation rail to the right

```css
[data-part='navigation'] {
  left: auto !important;
  right: 0;
}

@media (width >= 40rem) {
  main {
    padding-left: 2rem !important;
    padding-right: 7rem !important;
  }
}
```

## When a rule does nothing

- Add `!important`. Some parts have styles of their own that are more specific than yours.
- Check the spelling. Names of colors are in camel case: `--color-onSurface`, not `--color-on-surface`.
- One missing `}` disables everything after it.
- Animations stop when your device, or **Visual effects** in the settings, asks for less motion or fewer effects.

## Fonts and pictures

Custom CSS cannot load anything from the internet, so `@import` and `url(https://…)` do nothing. Otherwise a style from someone else could report what you listen to.

Embed a file instead. Convert it to a data URL, for example with `base64`, and use it like this:

```css
@font-face {
  font-family: 'My font';
  src: url('data:font/woff2;base64,…') format('woff2');
}

:root {
  --font-sans: 'My font', sans-serif;
}
```

Pictures work the same way, with `url('data:image/webp;base64,…')`. Keep them small: browsers allow about 5 MB for everything the app remembers this way.
