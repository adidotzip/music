export type LyricsSync = 'word' | 'line' | 'plain'

export interface LyricsQuery {
	title: string
	/** Credit as displayed, empty when unknown. */
	artist: string
	/** Individual artists, the first one is the primary artist. */
	artists?: readonly string[]
	album?: string
	/** Zero when unknown. */
	durationSeconds: number
	youtubeVideoId?: string
	isrc?: string
}

export interface LyricsWord {
	text: string
	startMs: number
	endMs: number
	/** The next entry continues the same word, so there is no space between them. */
	isPartOfWord?: boolean
	pronunciation?: string
}

export interface LyricsLine {
	text: string
	startMs: number
	endMs: number
	/** Missing when only the line is timed. */
	words?: LyricsWord[]
	/** Vocals sung over this line, with times of their own. */
	background?: LyricsWord[]
	/** Identifies who sings, the second voice is shown on the other side. */
	speaker?: 'v1' | 'v2'
	translation?: string
	pronunciation?: string
}

export interface LyricsContributor {
	id?: string
	name: string
	avatarUrl?: string
	profileUrl?: string
	hasProfileBanner?: boolean
}

/** Who made the lyrics, as opposed to the service they were loaded from. */
export interface LyricsAttribution {
	uploader?: LyricsContributor
	maker?: LyricsContributor
}

export interface LyricsSource {
	name: string
	/** Page of these lyrics, where the service asks for a link to it. */
	url?: string
}

/** What the service says about the song its lyrics belong to. */
export interface LyricsSongMetadata {
	title?: string
	artists?: readonly string[]
	album?: string
	durationSeconds?: number
	isrc?: string
	isExplicit?: boolean
}

/** Answer of a provider. TTML is the common format, it carries everything the player shows. */
export interface ProviderLyrics {
	ttml: string
	sync: LyricsSync
	/**
	 * `estimated` marks times that no provider supplied. They only make untimed lyrics scroll
	 * and must never be taken for synchronized ones.
	 */
	timing: 'provider' | 'estimated'
	source: LyricsSource | undefined
	attribution?: LyricsAttribution
	/** Missing when the service does not tell which song it found. */
	metadata?: LyricsSongMetadata
	/** How long the service allows to keep them, unlimited if missing. */
	maxStorageDays?: number
	/** The song was looked up by an id that belongs to exactly this recording. */
	isMatchedById?: boolean
}

export interface Lyrics extends ProviderLyrics {
	providerId: string
	/** From 0 to 1, how certain it is that these are the lyrics of the song. */
	confidence: number
}
