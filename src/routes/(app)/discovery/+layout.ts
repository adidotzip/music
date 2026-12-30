import { redirect } from '@sveltejs/kit'
import { resolve } from '$app/paths'
import { isDesktopApp } from '#lib/platform/desktop.ts'
import type { LayoutLoad } from './$types.d.ts'

/** Online music is a feature of the desktop app, the website only plays local files. */
export const load: LayoutLoad = () => {
	if (!isDesktopApp()) {
		redirect(307, resolve('/(app)/library/[[slug=libraryEntities]]', { slug: 'tracks' }))
	}
}
