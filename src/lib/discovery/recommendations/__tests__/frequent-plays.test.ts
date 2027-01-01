import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PlayHistorySnapshot } from '#lib/db/entities.ts'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import { dbAddToPlayHistory } from '#lib/library/play-history-actions.ts'
import { getListeningOverview } from '../frequent-plays.ts'
import { recordListening } from '../signals.ts'

const song = (name: string, youtubeVideoId = name): PlayHistorySnapshot => ({
	name,
	artist: 'Artist',
	album: 'Album',
	artworkUrl: '',
	duration: 180_000,
	source: 'youtube',
	youtubeVideoId,
})

const play = async (snapshot: PlayHistorySnapshot, plays: number, playedAt: number) => {
	vi.spyOn(Date, 'now').mockReturnValue(playedAt)
	await dbAddToPlayHistory(-playedAt, snapshot)
	for (let i = 0; i < plays; i += 1) {
		await recordListening(snapshot, 'played')
	}
}

const names = (plays: readonly { entry: { snapshot?: PlayHistorySnapshot } }[]) =>
	plays.map(({ entry }) => entry.snapshot?.name)

describe('getListeningOverview', () => {
	afterEach(async () => {
		vi.restoreAllMocks()
		await clearDatabaseStores()
	})

	it('sorts by time and by the number of plays', async () => {
		await play(song('Favorite'), 3, 1)
		await play(song('Older'), 1, 2)
		await play(song('Newer'), 1, 3)
		await play(song('Skipped'), 0, 4)

		const { recent, frequent } = await getListeningOverview({ recent: 2, frequent: 3 })

		expect(names(recent)).toEqual(['Skipped', 'Newer'])
		expect(names(frequent)).toEqual(['Favorite', 'Newer', 'Older'])
	})

	it('shows other recordings of a song only once among the frequent ones', async () => {
		await play(song('Song', 'first'), 1, 1)
		await play(song('Song', 'second'), 1, 2)

		const { recent, frequent } = await getListeningOverview({ recent: 5, frequent: 5 })

		expect(recent).toHaveLength(2)
		expect(frequent.map(({ entry }) => entry.snapshot?.youtubeVideoId)).toEqual(['second'])
	})
})
