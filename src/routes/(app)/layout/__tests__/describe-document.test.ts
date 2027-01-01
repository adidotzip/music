import { expect, it } from 'vitest'
import { getPageName } from '../describe-document.svelte.ts'

it.each([
	['/(app)/home', 'home'],
	['/(app)/discovery/artist/[id]', 'discovery-artist'],
	['/(app)/library/[[slug=libraryEntities]]/[uuid]', 'library'],
	['/(app)/player/queue', 'player-queue'],
	[null, ''],
])('names %s %s', (routeId, name) => {
	expect(getPageName(routeId)).toBe(name)
})
