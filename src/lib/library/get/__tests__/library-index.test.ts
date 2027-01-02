import 'fake-indexeddb/auto'
import fc from 'fast-check'
import { beforeEach, describe, expect, it } from 'vitest'
import { getDatabase } from '#lib/db/database.ts'
import { LEGACY_NO_NATIVE_DIRECTORY, type UnknownTrack } from '#lib/db/entities.ts'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import { discoveryTrackUuid } from '#lib/library/discovery-tracks.ts'
import { getLibraryItemIds, getVisibleTracksCount } from '#lib/library/get/ids.ts'
import {
	clearLibraryIndexMemory,
	getLibraryIndex,
	getSortedLibraryIndex,
} from '#lib/library/get/library-index.ts'
import { resetLibraryLinksState } from '#lib/library/links.ts'
import { dbRemoveTracks } from '#lib/library/remove.ts'
import { dbImportTrack } from '#lib/library/scan-actions/scanner/steps/import-track.ts'

const createTrack = (overrides: Partial<UnknownTrack> = {}): UnknownTrack => ({
	uuid: crypto.randomUUID(),
	name: 'Song',
	album: 'Album',
	artists: ['Artist'],
	year: '2001',
	duration: 100,
	genre: [],
	trackNo: 1,
	trackOf: 1,
	discNo: 1,
	discOf: 1,
	fileName: 'song.mp3',
	directory: LEGACY_NO_NATIVE_DIRECTORY,
	scannedAt: 0,
	file: new File(['audio'], 'song.mp3'),
	...overrides,
})

/** Forgets what is in memory, like opening the app again. */
const restart = clearLibraryIndexMemory

const readNames = async () => (await getSortedLibraryIndex('tracks', 'name')).map((t) => t.name)

beforeEach(async () => {
	await clearDatabaseStores()
	clearLibraryIndexMemory()
	resetLibraryLinksState()
})

describe('library index', () => {
	it('orders songs exactly like the indexes of the database', async () => {
		const names = ['b', 'B', 'ä', 'a', '10', '9', '', '~\0unknown', 'a']
		for (const [index, name] of names.entries()) {
			await dbImportTrack(
				createTrack({
					name,
					album: names[(index * 4) % names.length] ?? '',
					artists: [names[(index * 2) % names.length] ?? '', name],
					year: String(2000 + (index % 3)),
					duration: (index * 7) % 5,
					discNo: index % 2,
					trackNo: (index * 5) % 3,
				}),
				undefined,
			)
		}

		const db = await getDatabase()
		for (const sort of ['name', 'artists', 'byAlbumSorted', 'duration', 'year'] as const) {
			const expected = [...new Set(await db.getAllKeysFromIndex('tracks', sort))]
			expect(await getLibraryItemIds('tracks', { sort }), sort).toEqual(expected)
			expect(await getLibraryItemIds('tracks', { sort, order: 'desc' }), sort).toEqual(
				expected.toReversed(),
			)
		}
	})

	it('follows changes while the app is open', async () => {
		expect(await readNames()).toEqual([])

		const id = await dbImportTrack(createTrack({ name: 'First' }), undefined)
		expect(await readNames()).toEqual(['First'])

		await dbImportTrack(createTrack({ name: 'Renamed', album: 'Other' }), id)
		expect(await readNames()).toEqual(['Renamed'])
		expect([...(await getLibraryIndex('albums')).values()].map((a) => a.name)).toEqual([
			'Other',
		])

		await dbRemoveTracks([id])
		expect(await readNames()).toEqual([])
		expect((await getLibraryIndex('artists')).size).toBe(0)
	})

	it('gives everyone who asks at the same time the current state', async () => {
		expect(await getVisibleTracksCount()).toBe(0)
		await dbImportTrack(createTrack(), undefined)

		const [ids, count] = await Promise.all([
			getLibraryItemIds('tracks', { sort: 'name' }),
			getVisibleTracksCount(),
		])
		expect(ids).toHaveLength(1)
		expect(count).toBe(1)
	})

	it('covers changes made after the snapshot was saved', async () => {
		const kept = await dbImportTrack(createTrack({ name: 'Kept' }), undefined)
		const removed = await dbImportTrack(createTrack({ name: 'Removed' }), undefined)
		await readNames()
		const db = await getDatabase()
		expect(await db.count('libraryIndex')).toBeGreaterThan(0)
		restart()

		// Another context, such as the scanner, writes while nothing here listens.
		await dbImportTrack(createTrack({ name: 'Added' }), undefined)
		await dbImportTrack(createTrack({ name: 'Edited' }), kept)
		await dbRemoveTracks([removed])
		restart()

		expect(await readNames()).toEqual(['Added', 'Edited'])
	})

	it('always matches the database, whatever happens in which order', async () => {
		const operation = fc.record({
			type: fc.constantFrom('add', 'edit', 'remove', 'read', 'restart'),
			target: fc.nat(20),
			name: fc.string({ maxLength: 3 }),
			artists: fc.array(fc.constantFrom('A', 'B', 'C'), { minLength: 1, maxLength: 3 }),
		})
		await fc.assert(
			fc.asyncProperty(fc.array(operation, { maxLength: 25 }), async (operations) => {
				await clearDatabaseStores()
				restart()
				const db = await getDatabase()
				for (const { type, target, name, artists } of operations) {
					const ids = await db.getAllKeys('tracks')
					const id = ids[target % Math.max(ids.length, 1)]
					if (type === 'restart') {
						restart()
					} else if (type === 'read') {
						await readNames()
					} else if (type === 'remove' && id !== undefined) {
						await dbRemoveTracks([id])
					} else {
						const track = createTrack({ name, artists, album: name })
						await dbImportTrack(track, type === 'edit' ? id : undefined)
					}
				}

				for (const store of ['tracks', 'albums', 'artists'] as const) {
					expect(await getLibraryItemIds(store, { sort: 'name' })).toEqual(
						await db.getAllKeysFromIndex(store, 'name'),
					)
				}
			}),
			{ numRuns: 60 },
		)
	})

	it('is rebuilt when it does not match the stored songs', async () => {
		await dbImportTrack(createTrack({ name: 'One' }), undefined)
		await readNames()
		const db = await getDatabase()
		const { id: _, ...unnoted } = { ...createTrack({ name: 'Two' }), id: 0 }
		await db.add('tracks', unnoted as never)
		restart()

		expect(await readNames()).toEqual(['One', 'Two'])
	})

	it('hides songs without audio that no playlist contains, with their albums and artists', async () => {
		await dbImportTrack(createTrack({ name: 'Stored' }), undefined)
		await dbImportTrack(
			createTrack({
				name: 'Online',
				album: 'Online album',
				uuid: discoveryTrackUuid({ id: 'abc', source: 'youtube' }),
				file: new File([], 'empty.m4a'),
			}),
			undefined,
		)
		const db = await getDatabase()
		await db.add('albums', { uuid: 'legacy', name: 'Online album', artists: [] } as never)

		expect(await getLibraryItemIds('tracks', { sort: 'name' })).toHaveLength(1)
		expect(await getLibraryItemIds('albums', { sort: 'name' })).toHaveLength(1)
		expect(await getVisibleTracksCount()).toBe(1)
	})

	it('searches without changing the order', async () => {
		for (const name of ['Beta one', 'Alpha one', 'Gamma']) {
			await dbImportTrack(createTrack({ name }), undefined)
		}
		const ids = await getLibraryItemIds('tracks', {
			sort: 'name',
			searchTerm: 'one',
			searchFn: (track, term) => track.name.includes(term),
		})
		const tracks = await getLibraryIndex('tracks')

		expect(ids.map((id) => tracks.get(id)?.name)).toEqual(['Alpha one', 'Beta one'])
	})
})
