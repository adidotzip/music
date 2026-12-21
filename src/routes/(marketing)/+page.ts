import { redirect } from '@sveltejs/kit'

export const ssr = true
export const prerender = false

export const load = () => {
	throw redirect(307, '/library/tracks')
}
