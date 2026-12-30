import type { PageLoad } from './$types.d.ts'

export const load: PageLoad = ({ params }): { number: number } => ({
	number: Number(params.number),
})
