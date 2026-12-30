import { redirect } from '@sveltejs/kit'
import { resolve } from '$app/paths'
import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
import type { LayoutLoad } from './$types.d.ts'

/** Online music is a feature of the installed apps, the website only knows local files. */
export const load: LayoutLoad = () => {
	if (!hasOnlineCatalog()) {
		redirect(307, resolve('/(app)/library/[[slug=libraryEntities]]', { slug: 'tracks' }))
	}
}
