import { describe, expect, it } from 'vitest'
import { getMobileDestination } from '../mobile-destination.ts'

const LIBRARY = '/(app)/library/[[slug=libraryEntities]]'

describe('getMobileDestination', () => {
	it.each([
		['home', '/(app)/home', undefined, ''],
		['library', LIBRARY, 'tracks', ''],
		['search', LIBRARY, 'tracks', '#search'],
		['library', LIBRARY, 'albums', ''],
		['library', `${LIBRARY}/[uuid]`, 'playlists', ''],
		['discovery', '/(app)/discovery', undefined, ''],
		['discovery', '/(app)/discovery/album/[id]', undefined, ''],
		['home', '/(app)/discovery/mix/[number]', undefined, ''],
		['settings', '/(app)/settings', undefined, ''],
		['settings', '/(app)/about', undefined, ''],
		[undefined, '/(app)/player', undefined, ''],
		[undefined, '/(app)/player/queue', undefined, ''],
		[undefined, null, undefined, ''],
	])('is %s for %s %s%s', (destination, routeId, slug, hash) => {
		expect(getMobileDestination({ routeId, slug, hash })).toBe(destination)
	})
})
