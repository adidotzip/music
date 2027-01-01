const PROVIDER_KEY_SEPARATORS = /[\s._-]+/g

/** Keyed by the name without case and punctuation, which providers are not consistent about. */
const PROVIDER_NAMES: Record<string, string> = {
	adilyrics: 'Adi Lyrics',
	amllttmldb: 'AMLL TTML DB',
	applemusic: 'Apple Music',
	betterlyrics: 'Better Lyrics',
	community: 'Community Lyrics',
	communitylyrics: 'Community Lyrics',
	deezer: 'Deezer',
	genius: 'Genius',
	kugou: 'KuGou',
	kuwo: 'Kuwo',
	lrc: 'LRC',

	lrclib: 'LRCLIB',
	lrcmux: 'lrcmux',
	lrcred: 'LRC.red',
	lyricsovh: 'Lyrics.ovh',
	megalobiz: 'Megalobiz',
	migu: 'Migu',
	musixmatch: 'Musixmatch',
	netease: 'NetEase Cloud Music',
	qqmusic: 'QQ Music',
	spicylyrics: 'Spicy Lyrics',
	spotify: 'Spotify',
	unison: 'Unison',
	ytmusic: 'YouTube Music',
	youtubemusic: 'YouTube Music',
}

export const getProviderKey = (name: string): string =>
	name.toLowerCase().replace(PROVIDER_KEY_SEPARATORS, '')

/** The name of a service as it writes it itself. */
export const getProviderName = (name: string): string =>
	PROVIDER_NAMES[getProviderKey(name)] ?? name
