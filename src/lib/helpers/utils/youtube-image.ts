const YOUTUBE_IMAGE_HOSTS = [
	'ytimg.com',
	'youtube.com',
	'googlevideo.com',
	'googleusercontent.com',
	'ggpht.com',
]

const YOUTUBE_ALBUM_ARTWORK_HOSTS = ['googleusercontent.com', 'ggpht.com']
const YOUTUBE_AVATAR_PATH = /^\/(?:a(?:-|\/)|ytc\/)/
const YOUTUBE_AVATAR_SIZE = /(?:^|[=])s\d+-c(?:-|$)/

const GOOGLE_IMAGE_SIZE = /=w\d+-h\d+(?=-|$)/
const APPLE_IMAGE_SIZE = /\/\d+x\d+(?=bb\.\w+$)/
/** Banners ask for the part of a picture that matters, `-p` is what makes the host look for it. */
const GOOGLE_BANNER_SIZE = /=w\d+-h\d+(?=-p(?:-|$))/
/** As wide as a phone at three times the density. */
const PHONE_BANNER_SIZE = 1080
/** Rows show covers in up to 56 pixels, at twice the density. */
const ROW_COVER_SIZE = 120

const isHostedBy = (url: string, hosts: readonly string[]): boolean => {
	let hostname: string
	try {
		hostname = new URL(url).hostname.toLowerCase()
	} catch {
		return false
	}

	return hosts.some((host) => hostname === host || hostname.endsWith(`.${host}`))
}

/** True for image URLs from YouTube's video and music image domains. */
export const isYouTubeImageUrl = (url: string): boolean => isHostedBy(url, YOUTUBE_IMAGE_HOSTS)

/** A frame of the video or its thumbnail, never an album cover. */
export const isVideoFrameUrl = (url: string): boolean => isHostedBy(url, ['ytimg.com'])

/** Google-hosted profile images can share a host with YouTube Music album art. */
export const isYouTubeAvatarUrl = (url: string): boolean => {
	let parsed: URL
	try {
		parsed = new URL(url)
	} catch {
		return false
	}

	if (!isHostedBy(url, YOUTUBE_ALBUM_ARTWORK_HOSTS)) {
		return false
	}

	const path = parsed.pathname.toLowerCase()
	const query = `${parsed.search}${parsed.hash}`.toLowerCase()

	return YOUTUBE_AVATAR_PATH.test(path) || YOUTUBE_AVATAR_SIZE.test(`${path}${query}`)
}

/** Only Google-hosted YouTube Music images that are not profile pictures are covers. */
export const isYouTubeAlbumArtworkUrl = (url: string): boolean => {
	try {
		return (
			new URL(url).protocol === 'https:' &&
			isHostedBy(url, YOUTUBE_ALBUM_ARTWORK_HOSTS) &&
			!isYouTubeAvatarUrl(url)
		)
	} catch {
		return false
	}
}

/** YouTube video frames, avatars, and other non-cover image endpoints are not album art. */
export const isRejectedYouTubeArtworkUrl = (url: string): boolean =>
	isYouTubeImageUrl(url) && !isYouTubeAlbumArtworkUrl(url)

/** The hosts of online covers scale them on request, a row needs a fraction of the original. */
export const getRowCoverUrl = <Url extends string | undefined>(url: Url): Url =>
	url
		?.replace(GOOGLE_IMAGE_SIZE, `=w${ROW_COVER_SIZE}-h${ROW_COVER_SIZE}`)
		.replace(APPLE_IMAGE_SIZE, `/${ROW_COVER_SIZE}x${ROW_COVER_SIZE}`) as Url

/** The square version of a banner, undefined when its host cannot crop it. */
export const getSquareBannerUrl = (url: string): string | undefined =>
	GOOGLE_BANNER_SIZE.test(url)
		? url.replace(GOOGLE_BANNER_SIZE, `=w${PHONE_BANNER_SIZE}-h${PHONE_BANNER_SIZE}`)
		: undefined
