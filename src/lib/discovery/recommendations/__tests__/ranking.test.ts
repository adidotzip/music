import { describe, expect, it } from 'vitest'
import type { SongSignal } from '#lib/db/entities.ts'
import {
	interleave,
	type RankingOptions,
	rankSongs,
} from '#lib/discovery/recommendations/ranking.ts'
import {
	createTasteProfile,
	getArtistAffinity,
	type LibrarySong,
} from '#lib/discovery/recommendations/taste-profile.ts'
import { type DiscoverySong, getSongKey } from '#lib/discovery/song.ts'

const NOW = Date.UTC(2026, 5, 1)
const DAY = 24 * 60 * 60 * 1000

const createSong = (title: string, artist: string): DiscoverySong => ({
	trackId: `${artist}-${title}`,
	videoId: `${artist}-${title}`,
	title,
	artist,
	artists: [artist],
	album: '',
	artwork: '',
	duration: 180_000,
	isExplicit: false,
})

const createSignal = (
	title: string,
	artist: string,
	overrides: Partial<SongSignal> = {},
): SongSignal => ({
	key: getSongKey(title, artist),
	title,
	artist,
	artists: [artist],
	album: '',
	artworkUrl: '',
	duration: 180_000,
	youtubeVideoId: `${artist}-${title}`,
	plays: 0,
	completions: 0,
	skips: 0,
	impressions: 0,
	updatedAt: NOW,
	...overrides,
})

const createLibrarySong = (
	title: string,
	artist: string,
	overrides: Partial<LibrarySong> = {},
): LibrarySong => ({
	title,
	artist,
	artists: [artist],
	song: createSong(title, artist),
	isFavorite: false,
	playlistCount: 0,
	isImported: false,
	isStored: false,
	...overrides,
})

const rank = (
	songs: DiscoverySong[],
	signals: SongSignal[],
	options: Partial<RankingOptions> = {},
) =>
	rankSongs([{ songs, relevance: 1 }], {
		profile: createTasteProfile([], signals, NOW),
		now: NOW,
		seed: 'day',
		limit: 20,
		...options,
	}).map(({ title }) => title)

describe('taste profile', () => {
	it('is empty without any history', () => {
		const profile = createTasteProfile([], [], NOW)

		expect(profile.artists.size).toBe(0)
		expect(profile.likedSongs).toEqual([])
	})

	it('prefers what is played, finished and liked', () => {
		const profile = createTasteProfile(
			[createLibrarySong('Loved', 'Favorite', { isFavorite: true })],
			[
				createSignal('A', 'Often', { plays: 12, completions: 12, lastPlayedAt: NOW }),
				createSignal('B', 'Once', { plays: 1, completions: 0, lastPlayedAt: NOW }),
			],
			NOW,
		)
		const affinity = (artist: string) => getArtistAffinity(profile, { artist })

		expect(affinity('Often')).toBeGreaterThan(affinity('Once'))
		expect(affinity('Favorite')).toBeGreaterThan(affinity('Once'))
		expect(affinity('Stranger')).toBe(0)
	})

	it('follows a changing taste', () => {
		const profile = createTasteProfile(
			[],
			[
				createSignal('Old', 'Past', { plays: 6, lastPlayedAt: NOW - 200 * DAY }),
				createSignal('New', 'Present', { plays: 6, lastPlayedAt: NOW }),
			],
			NOW,
		)

		expect([...profile.artists.values()][0]?.name).toBe('Present')
	})

	it('learns nothing good from skipped songs', () => {
		const profile = createTasteProfile(
			[],
			[createSignal('A', 'Skipped', { skips: 5, lastSkippedAt: NOW })],
			NOW,
		)

		expect(getArtistAffinity(profile, { artist: 'Skipped' })).toBe(0)
	})
})

describe('song ranking', () => {
	it('differs between listeners', () => {
		const songs = [createSong('Rock', 'Rocker'), createSong('Jazz', 'Jazzer')]
		const listensTo = (artist: string) => [
			createSignal('Other', artist, { plays: 10, completions: 10, lastPlayedAt: NOW }),
		]

		expect(rank(songs, listensTo('Rocker'))[0]).toBe('Rock')
		expect(rank(songs, listensTo('Jazzer'))[0]).toBe('Jazz')
	})

	it('never returns rejected, repeatedly skipped or unavailable songs', () => {
		const songs = [
			createSong('Fine', 'A'),
			createSong('Dismissed', 'B'),
			createSong('Skipped', 'C'),
			{ ...createSong('Gone', 'D'), isUnavailable: true },
		]
		const signals = [
			createSignal('Dismissed', 'B', { dismissedAt: NOW }),
			createSignal('Skipped', 'C', { skips: 4, plays: 1 }),
		]

		expect(rank(songs, signals)).toEqual(['Fine'])
	})

	it('moves songs back that were just played or shown without effect', () => {
		const songs = [createSong('Heard', 'A'), createSong('Ignored', 'B'), createSong('New', 'C')]
		const signals = [
			createSignal('Heard', 'A', { plays: 1, lastPlayedAt: NOW - DAY }),
			createSignal('Ignored', 'B', { impressions: 9 }),
		]

		expect(rank(songs, signals)[0]).toBe('New')
	})

	it('shows every song once and limits how many come from one artist', () => {
		const songs = [
			createSong('One', 'A'),
			createSong('One', 'A'),
			createSong('Two', 'A'),
			createSong('Three', 'A'),
			createSong('Four', 'B'),
		]

		const titles = rank(songs, [], { maxPerArtist: 2 })

		expect(titles).toHaveLength(3)
		expect(new Set(titles).size).toBe(3)
		expect(titles).toContain('Four')
	})

	it('can be limited to artists the listener does not know', () => {
		const songs = [createSong('Known', 'A'), createSong('Unknown', 'B')]
		const signals = [createSignal('Other', 'A', { plays: 3, lastPlayedAt: NOW })]

		expect(rank(songs, signals, { onlyNewArtists: true })).toEqual(['Unknown'])
	})

	it('is stable for a seed and varies between seeds', () => {
		const songs = Array.from({ length: 15 }, (_, i) => createSong(`Song ${i}`, `Artist ${i}`))

		expect(rank(songs, [], { seed: 'a' })).toEqual(rank(songs, [], { seed: 'a' }))
		expect(rank(songs, [], { seed: 'a' })).not.toEqual(rank(songs, [], { seed: 'b' }))
	})

	it('alternates familiar and new songs in a mix', () => {
		const mix = interleave(
			[createSong('A', 'x'), createSong('B', 'x')],
			[createSong('C', 'y'), createSong('A', 'x'), createSong('D', 'y')],
			4,
		)

		expect(mix.map(({ title }) => title)).toEqual(['A', 'C', 'B', 'D'])
	})
})
