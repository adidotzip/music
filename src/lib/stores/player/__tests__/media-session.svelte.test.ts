import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usesWebKitNowPlaying } from '#lib/audio/youtube-now-playing.ts'
import { isDesktopApp } from '#lib/platform/desktop.ts'
import {
	clearNativeMediaSession,
	updateNativeMediaSession,
} from '#lib/platform/native-media-session.ts'
import { MediaSessionController } from '../media-session.svelte.ts'
import { getNowPlaying } from '../now-playing.ts'

vi.mock('#lib/platform/desktop.ts', () => ({ isDesktopApp: vi.fn() }))
vi.mock('#lib/platform/native-media-session.ts', () => ({
	clearNativeMediaSession: vi.fn(async () => {}),
	listenNativeMediaControls: vi.fn(async () => () => {}),
	updateNativeMediaSession: vi.fn(async () => {}),
}))
vi.mock('#lib/audio/youtube-now-playing.ts', () => ({
	hasYouTubeFrame: () => false,
	publishYouTubeMetadata: vi.fn(),
	usesWebKitNowPlaying: vi.fn(),
}))

type Player = ConstructorParameters<typeof MediaSessionController>[0]
type Track = NonNullable<Player['activeTrack']>

const localTrack = {
	id: 1,
	uuid: 'local',
	name: 'Offline song',
	fileName: 'offline.mp3',
	artists: ['Artist'],
	album: 'Album',
	artworkUrl: undefined,
	file: new File([], 'offline.mp3'),
} as unknown as Track

const createPlayer = () => {
	let activeTrack = $state.raw<Track | undefined>(localTrack)
	let hasActiveEntry = $state(true)
	let currentTime = $state(0)
	let playing = $state(true)
	let artworkSrc = $state<string | undefined>('blob:cover')
	let isArtworkCurrent = $state(true)
	let output = $state<Player['output']>('element')

	return {
		get activeTrack() {
			return activeTrack
		},
		set activeTrack(value) {
			activeTrack = value
		},
		get nowPlaying() {
			return activeTrack && getNowPlaying(activeTrack as never)
		},
		get hasActiveEntry() {
			return hasActiveEntry
		},
		set hasActiveEntry(value) {
			hasActiveEntry = value
		},
		get currentTime() {
			return currentTime
		},
		set currentTime(value) {
			currentTime = value
		},
		get playing() {
			return playing
		},
		set playing(value) {
			playing = value
		},
		get artworkSrc() {
			return artworkSrc
		},
		set artworkSrc(value) {
			artworkSrc = value
		},
		get isArtworkCurrent() {
			return isArtworkCurrent
		},
		set isArtworkCurrent(value) {
			isArtworkCurrent = value
		},
		get output() {
			return output
		},
		set output(value) {
			output = value
		},
		loading: false,
		duration: 200,
		playbackRate: 1,
		play: vi.fn(),
		pause: vi.fn(),
		seek: vi.fn(),
		playNext: vi.fn(),
		playPrev: vi.fn(),
	}
}

describe('system Now Playing', () => {
	let webSession: { metadata: MediaMetadataInit | null; playbackState: string }
	let handlers: Map<string, unknown>
	let cleanup: (() => void) | undefined

	const start = (isDesktop: boolean, isWebKit = false) => {
		vi.mocked(isDesktopApp).mockReturnValue(isDesktop)
		vi.mocked(usesWebKitNowPlaying).mockReturnValue(isWebKit)
		const player = createPlayer()
		cleanup = $effect.root(() => {
			new MediaSessionController(player)
		})
		flushSync()

		return player
	}

	beforeEach(() => {
		handlers = new Map()
		webSession = {
			metadata: null,
			playbackState: 'none',
			setActionHandler: (action: string, handler: unknown) => handlers.set(action, handler),
			setPositionState: vi.fn(),
		} as never
		Object.defineProperty(navigator, 'mediaSession', { value: webSession, configurable: true })
		vi.stubGlobal(
			'MediaMetadata',
			class {
				constructor(init: MediaMetadataInit) {
					Object.assign(this, init)
				}
			},
		)
		document.title = 'Discover • Adi Music'
	})

	afterEach(() => {
		cleanup?.()
		vi.unstubAllGlobals()
		vi.clearAllMocks()
		Reflect.deleteProperty(navigator, 'mediaSession')
	})

	it.each([false, true])('names an offline song, not the page (desktop: %s)', (isDesktop) => {
		start(isDesktop)

		expect(webSession.metadata).toMatchObject({
			title: 'Offline song',
			artist: 'Artist',
			album: 'Album',
		})
		expect(webSession.playbackState).toBe('playing')
		expect(handlers.get('nexttrack')).toBeTypeOf('function')
	})

	it('leaves streamed songs to the session of their frame', () => {
		const player = start(true)
		player.output = 'stream'
		player.activeTrack = { ...localTrack, id: 2, youtubeVideoId: 'dQw4w9WgXcQ' }
		flushSync()

		expect(webSession.metadata).toBeNull()
		expect(handlers.get('play')).toBeNull()
		expect(updateNativeMediaSession).toHaveBeenLastCalledWith(
			expect.objectContaining({ title: 'Offline song' }),
			'blob:cover',
			'2',
		)

		// The equalizer moved the song into the page.
		player.output = 'element'
		flushSync()
		expect(webSession.metadata).toMatchObject({ title: 'Offline song' })
	})

	it('keeps the last song while the next one is read, and clears an empty player', () => {
		const player = start(true)
		player.activeTrack = undefined
		flushSync()

		expect(webSession.metadata).toMatchObject({ title: 'Offline song' })
		expect(clearNativeMediaSession).not.toHaveBeenCalled()

		player.hasActiveEntry = false
		flushSync()
		expect(webSession.metadata).toBeNull()
		expect(clearNativeMediaSession).toHaveBeenCalled()
	})

	it('does not show the cover of the previous song', () => {
		const player = start(true)
		player.isArtworkCurrent = false
		player.activeTrack = { ...localTrack, id: 3, name: 'Next' }
		flushSync()

		expect(updateNativeMediaSession).toHaveBeenLastCalledWith(
			expect.objectContaining({ title: 'Next' }),
			undefined,
			'3',
		)
	})

	it('does not tell the system about every time tick', () => {
		const player = start(true)
		vi.mocked(updateNativeMediaSession).mockClear()
		for (let tick = 1; tick <= 40; tick += 1) {
			player.currentTime = tick / 4
			flushSync()
		}

		expect(updateNativeMediaSession).toHaveBeenCalledTimes(2)
	})

	it('shows a single card on macOS', () => {
		const player = start(true, true)
		expect(updateNativeMediaSession).not.toHaveBeenCalled()

		player.output = 'graph'
		flushSync()
		expect(updateNativeMediaSession).toHaveBeenCalledWith(
			expect.objectContaining({ title: 'Offline song' }),
			'blob:cover',
			'1',
		)
	})
})
