import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
import { adiLyrics } from './adi-lyrics.ts'
import { betterLyrics } from './better-lyrics.ts'
import { lrcRed } from './lrc-red.ts'
import { lrclib } from './lrclib.ts'
import { lrcmux } from './lrcmux.ts'
import { getProviderName } from './names.ts'
import type { LyricsProvider } from './provider.ts'
import { spicyLyrics } from './spicy-lyrics.ts'
import { unison } from './unison.ts'
import { youtubeMusic } from './youtube-music.ts'

/** Most trusted first, which decides between equally good lyrics. */
export const LYRICS_PROVIDERS: readonly LyricsProvider[] = [
	spicyLyrics,
	unison,
	adiLyrics,
	lrcRed,
	betterLyrics,
	lrclib,
	lrcmux,
	youtubeMusic,
]

/** They need a key, the online catalog, or requests that web pages are not allowed to make. */
const APP_ONLY_PROVIDERS: readonly LyricsProvider[] = [spicyLyrics, betterLyrics, youtubeMusic]

/** Services that learn which song is played when its lyrics are opened. */
export const getLyricsServiceNames = (): string[] =>
	LYRICS_PROVIDERS.filter(
		(provider) => hasOnlineCatalog() || !APP_ONLY_PROVIDERS.includes(provider),
	).map(({ id }) => getProviderName(id))
